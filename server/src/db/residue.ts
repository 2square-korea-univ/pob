import type Database from 'better-sqlite3';

import { errorKind } from '../ops/safeLog.js';
import { BUSY_TIMEOUT_MS } from './index.js';

/**
 * 지운 자료의 글자를 DB 파일에서 비운다 (docs/PRIVACY_AND_SAFETY.md 6.5).
 *
 * SQLite는 줄을 지워도 글자를 파일의 빈 자리와 WAL에 남기고, 그 뒤에 뜬 백업에도 따라간다. secure_delete(db/index.ts)가
 * 지운 자리를 0으로 덮지만, 쪽을 나누고 합치며 옮긴 줄의 옛 사본은 덮지 않는다 — 지우기 서른 번에 한 번쯤 계정 번호나
 * 원문이 남았다. VACUUM은 살아 있는 줄만으로 파일을 다시 쓰므로 하나도 남지 않는다.
 * VACUUM은 트랜잭션 하나다: 도중에 죽거나 디스크가 차면 원래 내용 그대로다.
 */

/** 이보다 자주 비우지 않는다 — 여러 번 지우면 묶어서 한 번 */
export const CLEAN_GAP_MS = 60_000;
/**
 * 이보다 큰 DB는 새벽에만 VACUUM한다. 도는 동안 다른 요청이 기다린다(1MB에 5ms쯤, 지금 운영은 0.4MB) — 낮에 이만큼 멈추지 않게.
 * 낮에는 덮은 자리를 DB 파일로 옮기고 WAL만 비운다
 */
export const CLEAN_NOW_BYTES = 32 * 2 ** 20;
/** 매일 비우는 때 (한국 시간 4시대) — 다른 프로세스가 지운 것, 고쳐 쓴 옛 글자, 앞 버전으로 되돌린 동안 지운 것까지 */
const NIGHT_HOUR_KST = 4;
const HOUR_MS = 60 * 60 * 1000;
/** 새벽에 한 번 비웠어야 하는 시간 — 넘으면 운영 상태가 `residue`로 알린다 */
const OVERDUE_MS = 26 * HOUR_MS;
/** 다른 프로세스(백업·마이그레이션)를 기다리는 시간 — 기다리는 동안 앱이 멈추므로 짧게 두고 나중에 다시 한다 */
const WAIT_MS = 200;

/** WAL의 것을 DB 파일로 옮기고 WAL을 0바이트로 줄인다 */
const emptyWal = (sqlite: Database.Database) => (sqlite.pragma('wal_checkpoint(TRUNCATE)') as { busy: number }[])[0]?.busy === 0;

/** 지금 한 번 비운다. 다른 프로세스가 DB를 쓰거나 읽는 중이라 다 비우지 못했으면 false. vacuum을 끄면 WAL까지만 */
export function cleanResidue(sqlite: Database.Database, vacuum = true): boolean {
  sqlite.pragma(`busy_timeout = ${WAIT_MS}`);
  try {
    // 다른 프로세스가 붙잡고 있으면 VACUUM이 쓴 것은 WAL에 쌓이기만 한다 (다시 할 때마다 DB 크기만큼) — 시작하지 않는다
    if (!emptyWal(sqlite)) return false;
    if (!vacuum) return true;
    // 깨진 DB를 VACUUM하면 줄이 빠진 채 말끔해져서 백업의 검사에도 안 보일 수 있다 — 손대지 않고 알린다
    if (sqlite.pragma('integrity_check(1)', { simple: true }) !== 'ok') {
      throw Object.assign(new Error('integrity_check'), { code: 'SQLITE_CORRUPT' });
    }
    let done = false;
    try {
      sqlite.exec('VACUUM');
    } finally {
      // VACUUM이 쓴 것은 아직 WAL에 있고 옛 글자는 DB 파일에 있다. 디스크가 차서 실패했을 때도 커진 WAL을 줄여 자리를 돌려준다
      done = emptyWal(sqlite);
    }
    return done;
  } catch (error) {
    if ((error as { code?: string }).code?.startsWith('SQLITE_BUSY')) return false;
    throw error;
  } finally {
    sqlite.pragma(`busy_timeout = ${BUSY_TIMEOUT_MS}`);
  }
}

export interface ResidueCleanerOptions {
  /** 이보다 큰 DB의 VACUUM은 새벽에만 (기본 CLEAN_NOW_BYTES) */
  nowBytes?: number;
  clock?: () => number;
  log?: (line: string) => void;
}

/** 언제 비울지 — 무엇인가 지운 바로 뒤, 서버가 켜질 때, 매일 새벽 */
export class ResidueCleaner {
  private sqlite: Database.Database;
  private nowBytes: number;
  private clock: () => number;
  private log: (line: string) => void;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private lastTry = -Infinity;
  private lastDone: number;
  private pending = false;
  private failed = false;
  /** 새벽 차례 — 다른 프로세스 때문에 미뤄져도 큰 DB까지 VACUUM한다 */
  private night = false;

  constructor(sqlite: Database.Database, options: ResidueCleanerOptions = {}) {
    this.sqlite = sqlite;
    this.nowBytes = options.nowBytes ?? CLEAN_NOW_BYTES;
    this.clock = options.clock ?? Date.now;
    this.log = options.log ?? console.log;
    this.lastDone = this.clock();
  }

  /** 켜질 때 한 번 — 앞 버전이 남긴 글자, 지우자마자 죽어서 못 비운 것. 그 뒤 매일 새벽, 오류로 못 했으면 한 시간마다. 타이머는 프로세스를 붙잡지 않는다 */
  start(): void {
    this.clean();
    setInterval(() => {
      if (new Date(this.clock() + 9 * HOUR_MS).getUTCHours() === NIGHT_HOUR_KST) this.night = true;
      if (this.night || this.failed) this.clean();
    }, HOUR_MS).unref();
  }

  /** 무엇인가 지웠다. 기다리게 하지 않는다 — 응답이 나간 다음에 비운다 */
  request(): void {
    this.pending = true;
    this.schedule();
  }

  /** 서버가 꺼지기 직전 — 기다리던 것이 있으면 지금 */
  flush(): void {
    clearTimeout(this.timer);
    this.night = false; // 꺼질 때는 10초 안에 끝나야 한다 — 큰 DB는 WAL까지만
    if (this.pending) this.clean();
  }

  /** 비우지 못하고 있다 (운영 상태, ops/operations.ts) — 마지막이 오류였거나(디스크가 참), 새벽을 넘기도록 못 했다 */
  stuck(): boolean {
    return this.failed || this.clock() - this.lastDone > OVERDUE_MS;
  }

  private bytes(): number {
    const pragma = (name: string) => this.sqlite.pragma(name, { simple: true }) as number;
    return pragma('page_count') * pragma('page_size');
  }

  private schedule(): void {
    if (this.timer) return;
    const wait = Math.max(0, this.lastTry + CLEAN_GAP_MS - this.clock());
    this.timer = setTimeout(() => this.clean(), wait);
    this.timer.unref();
  }

  private clean(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.lastTry = this.clock();
    this.pending = true;
    try {
      const before = this.bytes();
      const vacuum = this.night || before <= this.nowBytes;
      const started = performance.now();
      if (!cleanResidue(this.sqlite, vacuum)) return this.schedule();
      this.pending = false;
      if (!vacuum) return;
      this.night = false;
      this.failed = false;
      this.lastDone = this.clock();
      const kb = (bytes: number) => `${Math.round(bytes / 1024)}KB`;
      this.log(`[db] 지운 글자 비움 — ${kb(before)} → ${kb(this.bytes())}, ${Math.round(performance.now() - started)}ms`);
    } catch (error) {
      this.night = false;
      this.failed = true;
      this.log(`[db] 지운 글자를 비우지 못함: ${errorKind(error)}`);
    }
  }
}

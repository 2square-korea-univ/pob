import { sql } from 'drizzle-orm';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

import type { DB } from '../db/index.js';
import { adventures } from '../db/schema.js';
import type { OpenAiBudget } from '../llm/budget.js';
import type { StatDecisionRecord } from '../llm/jev/decider.js';
import type { AdventureGeneration } from '../llm/provider.js';
import { plazaWaiting } from '../plaza/moderation.js';
import { stuckPhotoFiles } from '../plaza/sweep.js';
import { usageSince } from '../usage.js';
import { errorKind } from './safeLog.js';

/**
 * 운영 상태 (docs/OPERATIONS.md "상태 점검"). 1분마다, 그리고 물어볼 때 살피고, 한도를 넘으면 issues에 이름이 들어가며
 * ok가 false가 된다. 바뀐 순간은 로그 `[ops]` 한 줄과 사건 파일(incidentFile)에 남는다 — 컨테이너 로그는 배포마다 사라진다.
 *
 * 여기 담는 것은 개수·시각·종류뿐이다. 기록 원문·닉네임·토큰·사용자 id는 받지도 않는다.
 * 5xx와 AI 호출은 프로세스 메모리에 센다: 서버를 다시 켜면 0부터다.
 */

export const OPS_LIMITS = {
  /** 5xx를 세는 창 (분). 이 안에 minErrors건 이상이면서 errorRate 이상이면 실패 */
  windowMin: 10,
  minErrors: 3,
  errorRate: 0.05,
  /** AI 호출: 내리 aiStreak번 실패, 또는 한 시간에 aiHourFailures건 이상이면서 aiHourRate 이상 실패 */
  aiStreak: 3,
  aiHourFailures: 5,
  aiHourRate: 0.25,
  /** 이미지 빌드 한 번과 배포 전 백업이 들어갈 자리 */
  minFreeBytes: 5 * 2 ** 30,
  /** 매일 도는 백업이 한 번 빠지면 걸린다 */
  backupMaxAgeMs: 30 * 60 * 60_000,
  /** 배포 확인은 3분마다, 빌드 중에는 10분쯤 멈춘다 */
  deployCheckMaxAgeMs: 60 * 60_000,
  /** 광장 신고·확인 전 사진이 운영자를 기다린 시간 */
  plazaMaxWaitMs: 24 * 60 * 60_000,
} as const;

/** 한 번만 나도 그 뒤 호출이 계속 실패하는 종류 — 키 거절, 잔액 소진, 그 뒤 쉬는 중 */
const HARD_FAILURES = new Set(['auth', 'quota', 'blocked']);
/** 쓴 사람의 글·사진 때문인 실패 (모델의 거절, 번역에 이름이 새서 우리가 버림) — 개수만 세고 AI가 안 되는 것으로 보지 않는다 */
const INPUT_FAILURES = new Set(['refused', 'rejected']);
const CALLS_KEPT = 200;
const INCIDENTS_KEPT = 200;
const HOUR_MS = 60 * 60_000;
/** 드물게 부르는 길(셀카)의 지난 실패가 며칠씩 남지 않게 — 이보다 오래된 호출로는 판단하지 않는다 */
const AI_MEMORY_MS = 24 * HOUR_MS;

/** 배포 스크립트가 쓰는 상태 파일 (scripts/deploy/lib.sh write_status의 public) */
const hostStatusSchema = z.object({
  live: z.object({ commit: z.string().nullable() }),
  lastAttempt: z
    .object({ at: z.string(), commit: z.string(), result: z.string(), failedStep: z.string().nullable() })
    .nullable(),
  lastBackup: z.object({ at: z.string() }).nullable(),
  lastCheck: z.object({ at: z.string().nullable(), ok: z.boolean() }),
});
type HostStatus = z.infer<typeof hostStatusSchema>;

interface AiCall {
  at: number;
  /** 실패 종류, 성공이면 null */
  failure: string | null;
}

export interface Incident {
  at: string;
  ok: boolean;
  issues: string[];
}

export interface OperationsOptions {
  db: DB;
  /** OpenAI 하루 상한 (키가 있을 때만) */
  budget?: OpenAiBudget;
  /** 여유 공간을 잴 폴더 (DB가 있는 곳). 생략하면 재지 않는다 */
  dataDir?: string;
  /** 배포 상태 파일. 생략하면 배포·백업을 보지 않는다 (개발 서버) */
  deployStatusFile?: string;
  /** 사건을 한 줄씩 남기는 파일. 생략하면 로그에만 */
  incidentFile?: string;
  /** 지운 글자를 비우지 못하고 있는지 (db/residue.ts) */
  residueStuck?: () => boolean;
  /** 광장 사진 폴더 — 지웠어야 하는데 남은 파일을 센다. 생략하면 보지 않는다 */
  plazaPhotoDir?: string;
  clock?: () => number;
  freeBytes?: (dir: string) => number;
  log?: (line: string) => void;
}

const freeBytesOf = (dir: string) => {
  const { bavail, bsize } = fs.statfsSync(dir);
  return bavail * bsize;
};

function aiFailing(all: AiCall[], now: number): boolean {
  const calls = all.filter((c) => c.at > now - AI_MEMORY_MS && !INPUT_FAILURES.has(c.failure ?? ''));
  if (HARD_FAILURES.has(calls.at(-1)?.failure ?? '')) return true;
  if (calls.length >= OPS_LIMITS.aiStreak && calls.slice(-OPS_LIMITS.aiStreak).every((c) => c.failure)) return true;
  const hour = calls.filter((c) => c.at > now - HOUR_MS);
  const failed = hour.filter((c) => c.failure).length;
  return failed >= OPS_LIMITS.aiHourFailures && failed / hour.length >= OPS_LIMITS.aiHourRate;
}

export class Operations {
  private db: DB;
  private budget?: OpenAiBudget;
  private dataDir?: string;
  private deployStatusFile?: string;
  private incidentFile?: string;
  private residueStuck: () => boolean;
  private plazaPhotoDir?: string;
  private clock: () => number;
  private freeBytes: (dir: string) => number;
  private log: (line: string) => void;
  private minutes = new Map<number, { requests: number; errors: number }>();
  private aiCalls = new Map<string, AiCall[]>();
  private lastIssues = '';
  private late = new Set<Promise<unknown>>();

  constructor(options: OperationsOptions) {
    this.db = options.db;
    this.budget = options.budget;
    this.dataDir = options.dataDir;
    this.deployStatusFile = options.deployStatusFile;
    this.incidentFile = options.incidentFile;
    this.residueStuck = options.residueStuck ?? (() => false);
    this.plazaPhotoDir = options.plazaPhotoDir;
    this.clock = options.clock ?? Date.now;
    this.freeBytes = options.freeBytes ?? freeBytesOf;
    this.log = options.log ?? ((line) => console.warn(line));
    try {
      // 다시 켜기 전부터 이어지는 문제를 새 사건으로 적지 않고, 꺼진 사이 풀린 것은 회복으로 적는다
      this.lastIssues = this.readIncidents().at(-1)?.issues.join(',') ?? '';
    } catch {
      // 못 읽으면 처음부터 적는다
    }
  }

  // ── 세기 ──

  /** 503은 일부러 닫아 둔 것(셀카 마감)이라 오류로 세지 않는다. 뜻밖의 오류는 모두 500이다 (app.onError) */
  request(status: number): void {
    const minute = Math.floor(this.clock() / 60_000);
    for (const key of this.minutes.keys()) if (key <= minute - OPS_LIMITS.windowMin) this.minutes.delete(key);
    const bucket = this.minutes.get(minute) ?? { requests: 0, errors: 0 };
    bucket.requests += 1;
    if (status >= 500 && status !== 503) bucket.errors += 1;
    this.minutes.set(minute, bucket);
  }

  /** 응답을 보낸 뒤 이어서 하는 일(능력치·이야기 채우기)의 실패 — 사용자가 500을 못 봐도 서버 오류로 센다 */
  fault(): void {
    this.request(500);
  }

  /** 서버가 죽는다 — 다시 켜지면 센 것이 사라져 멀쩡해 보이므로 사건 파일에 남긴다 */
  crashed(): void {
    this.remember({ at: new Date(this.clock()).toISOString(), ok: false, issues: ['crash'] });
  }

  /** 응답 뒤에 이어서 하는 일 — 서버가 꺼질 때 기다릴 것 */
  track(work: Promise<unknown>): void {
    const done = () => void this.late.delete(work);
    this.late.add(work);
    work.then(done, done);
  }

  /** 이어서 하던 일이 모두 끝나기를 maxMs까지 기다린다. 기다리는 동안 새로 들어온 일도 */
  async drain(maxMs: number): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;
    const limit = new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        timedOut = true;
        resolve();
      }, maxMs);
    });
    while (this.late.size > 0 && !timedOut) await Promise.race([Promise.allSettled(this.late), limit]);
    clearTimeout(timer);
  }

  /** AI 호출 하나의 결과. route는 `openai_story`·`jev_stats`처럼 부른 곳과 쓰임 */
  aiCall(route: string, failure: string | null): void {
    const calls = this.aiCalls.get(route) ?? [];
    calls.push({ at: this.clock(), failure });
    if (calls.length > CALLS_KEPT) calls.shift();
    this.aiCalls.set(route, calls);
  }

  /** 이야기 한 편 — 넘긴 프로바이더와 실제로 쓴 프로바이더. 묶음·문장표는 AI를 부르지 않으므로 세지 않는다 */
  storyMade({ generatedBy, failures = [] }: AdventureGeneration): void {
    for (const f of failures) this.aiCall(`${f.provider}_story`, f.kind);
    if (generatedBy !== 'library' && generatedBy !== 'mock') this.aiCall(`${generatedBy}_story`, null);
  }

  /** 능력치 결정 하나 — 부른 결정기마다 한 번. 확신이 낮아 넘긴 것은 답을 받은 것이라 성공이다 */
  statsDecided(record: StatDecisionRecord): void {
    for (const r of [...(record.previous ?? []), record]) {
      if (r.route) this.aiCall(`${r.route === 'openai' ? 'openai' : 'jev'}_stats`, r.failureKind ?? null);
    }
  }

  // ── 살피기 ──

  check() {
    const now = this.clock();
    const issues: string[] = [];

    const oldest = Math.floor(now / 60_000) - OPS_LIMITS.windowMin;
    const recent = [...this.minutes].filter(([minute]) => minute > oldest).map(([, bucket]) => bucket);
    const requests = recent.reduce((sum, b) => sum + b.requests, 0);
    const errors = recent.reduce((sum, b) => sum + b.errors, 0);
    const errorRate = requests ? errors / requests : 0;
    if (errors >= OPS_LIMITS.minErrors && errorRate >= OPS_LIMITS.errorRate) issues.push('server_errors');

    const ai: Record<string, { hour: { calls: number; failures: Record<string, number> }; last: { at: string; failure: string | null } }> = {};
    for (const [route, calls] of this.aiCalls) {
      const hour = calls.filter((c) => c.at > now - HOUR_MS);
      const failures: Record<string, number> = {};
      for (const { failure } of hour) if (failure) failures[failure] = (failures[failure] ?? 0) + 1;
      const last = calls.at(-1)!;
      ai[route] = { hour: { calls: hour.length, failures }, last: { at: new Date(last.at).toISOString(), failure: last.failure } };
      if (aiFailing(calls, now)) issues.push(`ai_${route}`);
    }

    if (this.residueStuck()) issues.push('residue');

    return this.settle(now, issues, { http: { windowMin: OPS_LIMITS.windowMin, requests, errors, errorRate }, ai, cost: this.checkCost(issues), disk: this.checkDisk(issues), host: this.checkHost(now, issues), plaza: this.checkPlaza(now, issues) });
  }

  /** 운영자를 기다리는 광장 신고와 사진(따로 알림이 없어, 하루 넘게 못 보면 여기서 걸린다)과 못 지운 사진 파일 */
  private checkPlaza(now: number, issues: string[]) {
    try {
      const waiting = plazaWaiting(this.db);
      if (waiting.oldestAt && now - Date.parse(waiting.oldestAt) > OPS_LIMITS.plazaMaxWaitMs) issues.push('plaza_waiting');
      // 폴더를 읽지 못해 셀 수 없으면 null — 남았는지 모르는 것도 알린다
      const filesLeft = this.plazaPhotoDir ? (stuckPhotoFiles(this.db, this.plazaPhotoDir, now)?.length ?? null) : 0;
      if (filesLeft !== 0) issues.push('plaza_files');
      return { ...waiting, filesLeft };
    } catch {
      return null; // DB가 안 되는 것은 checkCost가 issues에 적는다
    }
  }

  private checkCost(issues: string[]) {
    try {
      this.db.get(sql`select 1`);
      if (!this.budget) return null;
      const today = this.budget.today();
      const spent = this.budget.spentToday();
      const limit = this.budget.limits.dailyMicroUsd;
      if (limit > 0 && spent >= limit) issues.push('budget'); // 0은 일부러 OpenAI를 쓰지 않는 설정
      return {
        day: today,
        todayUsd: spent / 1e6,
        limitUsd: limit / 1e6,
        monthUsd: usageSince(this.db, `${today.slice(0, 7)}-01`, 'openai_micro_usd') / 1e6,
      };
    } catch {
      issues.push('database');
      return null;
    }
  }

  private checkDisk(issues: string[]) {
    if (!this.dataDir) return null;
    try {
      const freeBytes = this.freeBytes(this.dataDir);
      if (freeBytes < OPS_LIMITS.minFreeBytes) issues.push('disk');
      return { freeBytes, minFreeBytes: OPS_LIMITS.minFreeBytes };
    } catch {
      issues.push('disk');
      return null;
    }
  }

  private checkHost(now: number, issues: string[]): HostStatus | null {
    if (!this.deployStatusFile) return null;
    let host: HostStatus;
    try {
      host = hostStatusSchema.parse(JSON.parse(fs.readFileSync(this.deployStatusFile, 'utf8')));
    } catch {
      issues.push('deploy_status');
      return null;
    }
    const older = (at: string | null | undefined, ms: number) => !at || !(now - Date.parse(at) <= ms);
    if (older(host.lastBackup?.at, OPS_LIMITS.backupMaxAgeMs)) issues.push('backup');
    if (host.lastAttempt && host.lastAttempt.result !== 'succeeded') issues.push('deploy');
    if (!host.lastCheck.ok || older(host.lastCheck.at, OPS_LIMITS.deployCheckMaxAgeMs)) issues.push('deploy_check');
    return host;
  }

  private settle<T extends object>(now: number, issues: string[], detail: T) {
    const at = new Date(now).toISOString();
    const key = issues.join(',');
    if (key !== this.lastIssues) {
      this.lastIssues = key;
      this.log(issues.length ? `[ops] 상태 실패: ${issues.join(', ')}` : '[ops] 상태 회복');
      this.remember({ at, ok: issues.length === 0, issues });
    }
    return { ok: issues.length === 0, issues, checkedAt: at, ...detail };
  }

  // ── 사건 기록 ──

  private remember(incident: Incident): void {
    if (!this.incidentFile) return;
    try {
      const kept = this.readIncidents().slice(-(INCIDENTS_KEPT - 1));
      const lines = [...kept, incident].map((i) => JSON.stringify(i)).join('\n');
      fs.writeFileSync(`${this.incidentFile}.tmp`, `${lines}\n`);
      fs.renameSync(`${this.incidentFile}.tmp`, this.incidentFile);
    } catch (error) {
      // 디스크가 찬 것이 사건일 수 있다 — 남기지 못해도 상태 점검은 계속한다
      this.log(`[ops] 사건 파일을 쓰지 못함: ${errorKind(error)}`);
    }
  }

  private readIncidents(): Incident[] {
    if (!this.incidentFile || !fs.existsSync(this.incidentFile)) return [];
    return fs
      .readFileSync(this.incidentFile, 'utf8')
      .split('\n')
      .flatMap((line) => {
        try {
          return line ? [JSON.parse(line) as Incident] : [];
        } catch {
          return [];
        }
      });
  }

  /** 운영자만 보는 것까지: 지금 상태, 지난 24시간 기록이 어느 길로 만들어졌는지(개수), 최근 사건 */
  detail() {
    const state = this.check(); // 먼저 살펴서, 지금 바뀐 것도 아래 사건 목록에 들어가게
    const since = new Date(this.clock() - 24 * HOUR_MS).toISOString();
    const countBy = (column: ReturnType<typeof sql<string | null>>) =>
      Object.fromEntries(
        this.db
          .select({ key: column, count: sql<number>`count(*)` })
          .from(adventures)
          .where(sql`${adventures.createdAt} >= ${since} and ${adventures.storyPending} = 0 and ${adventures.statsPending} = 0`)
          .groupBy(column)
          .all()
          .map((r) => [r.key ?? 'none', r.count]),
      );
    let records24h = null;
    try {
      records24h = {
        story: countBy(sql<string | null>`${adventures.generatedBy}`),
        stats: countBy(sql<string | null>`json_extract(${adventures.statDecisionJson}, '$.decidedBy')`),
      };
    } catch {
      // DB가 안 되는 것은 check()가 issues에 적는다
    }
    let incidents: Incident[] = [];
    try {
      incidents = this.readIncidents().slice(-20).reverse();
    } catch {
      // 사건 파일을 못 읽어도 지금 상태는 보여 준다
    }
    return { ...state, records24h, incidents };
  }

  /** 1분마다 살핀다 — 아무도 묻지 않아도 한도를 넘은 때가 남게. 타이머는 프로세스를 붙잡지 않는다 */
  start(): void {
    this.check();
    setInterval(() => this.check(), 60_000).unref();
  }
}

import { sql } from 'drizzle-orm';
import fs from 'node:fs';
import path from 'node:path';

import { errorKind } from '../ops/safeLog.js';
import { kstDay, SERVICE } from '../usage.js';
import { avatars } from './avatarSchema.js';
import type { DB } from './index.js';

/**
 * 주인 없는 것 치우기 (docs/PRIVACY_AND_SAFETY.md 6.5). 서버가 켜질 때 한 번, 그 뒤 한 시간마다 돈다.
 *
 * - 캐릭터 그림 폴더: 계정을 지우면 바로 지우지만, 그리는 중에 지웠거나 그 사이 서버가 꺼졌거나 파일 지우기가 실패하면
 *   줄 없는 폴더가 남는다. 폴더는 줄보다 먼저 생기므로 STRAY_AVATAR_MS가 지난 것만 지운다.
 * - 하루 사용량: 외래 키가 없어 지운 사람의 줄이 남을 수 있다. 사람 줄은 30일을 넘기지 않게 오늘까지 30일치만 둔다
 *   (서비스 줄 '*'은 이번 달 합계에 쓰므로 plaza/sweep.ts가 하루 더 둔다).
 */

const HOUR_MS = 60 * 60 * 1000;
/** 줄 없는 그림 폴더는 한 시간 넘은 것만 지운다 */
export const STRAY_AVATAR_MS = HOUR_MS;
/** 사람마다의 하루 사용량은 오늘까지 30일치 */
const USER_USAGE_DAYS = 30;

export interface OwnerlessResult {
  avatarDirs: number;
  usageRows: number;
}

export function sweepOwnerless(db: DB, avatarDir: string, nowMs: number = Date.now()): OwnerlessResult {
  const oldest = kstDay(nowMs - (USER_USAGE_DAYS - 1) * 24 * HOUR_MS);
  const usageRows = db.run(
    sql`delete from daily_usage where subject <> ${SERVICE} and (day < ${oldest} or subject not in (select id from users))`,
  ).changes;

  let avatarDirs = 0;
  if (fs.existsSync(avatarDir)) {
    const names = fs.readdirSync(avatarDir).filter((name) => /^[0-9a-f]{32}$/.test(name));
    const live = new Set(
      db.select({ image: avatars.imageKey, coat: avatars.coatKey }).from(avatars).all().flatMap((r) => [r.image, r.coat]),
    );
    for (const name of names) {
      if (live.has(name)) continue;
      const folder = path.join(avatarDir, name);
      const stat = fs.statSync(folder, { throwIfNoEntry: false });
      if (!stat?.isDirectory() || nowMs - stat.mtimeMs < STRAY_AVATAR_MS) continue;
      fs.rmSync(folder, { recursive: true, force: true });
      avatarDirs += 1;
    }
  }
  return { avatarDirs, usageRows };
}

/** 켜질 때 한 번, 그 뒤 한 시간마다. 타이머는 프로세스를 붙잡지 않는다 */
export function startOwnerlessSweep(db: DB, avatarDir: string, log: (message: string) => void = console.log): void {
  const run = () => {
    try {
      const r = sweepOwnerless(db, avatarDir);
      if (r.avatarDirs + r.usageRows > 0) log(`[sweep] 주인 없는 캐릭터 그림 ${r.avatarDirs}, 사용량 ${r.usageRows}줄 지움`);
    } catch (error) {
      log(`[sweep] 주인 없는 것 치우기 실패: ${errorKind(error)}`);
    }
  };
  run();
  setInterval(run, HOUR_MS).unref();
}

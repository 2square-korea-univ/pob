import { and, eq, ne, sql } from 'drizzle-orm';
import fs from 'node:fs';
import path from 'node:path';

import { errorKind } from '../ops/safeLog.js';
import { kstDay, SERVICE } from '../usage.js';
import { avatars } from './avatarSchema.js';
import { dropOldMarks } from './goneMarks.js';
import type { DB } from './index.js';
import { plazaPosts } from './schema.js';

/**
 * 주인 없는 것 치우기 (docs/PRIVACY_AND_SAFETY.md 6.5). 서버가 켜질 때 한 번, 그 뒤 한 시간마다 돈다.
 *
 * - 캐릭터 그림 폴더: 계정을 지우면 바로 지우지만, 그리는 중에 지웠거나 그 사이 서버가 꺼졌거나 파일 지우기가 실패하면
 *   줄 없는 폴더가 남는다. 폴더는 줄보다 먼저 생기므로 STRAY_AVATAR_MS가 지난 것만 본다. 바로 지우지 않고 이름을 바꿔
 *   (주소로 열리지 않는다) ASIDE_MS 동안 둔다 — 그림은 백업이 없어서, 옛 DB로 잘못 복원했다가 돌아왔을 때 되돌려야 한다.
 * - 하루 사용량: 외래 키가 없어 지운 사람의 줄이 남을 수 있다. 사람 줄은 30일을 넘기지 않게 오늘까지 30일치만 둔다
 *   (서비스 줄 '*'은 이번 달 합계에 쓰므로 plaza/sweep.ts가 하루 더 둔다).
 * - 지운 것의 표식(goneMarks.ts): 기한이 지난 것.
 * - 운영자가 지운 광장 글: 2026-12-25 이전 버전은 제목·글·연락처를 남겼다. 그 버전으로 되돌린 동안 지운 것도 여기서 비운다.
 */

const HOUR_MS = 60 * 60 * 1000;
/** 줄 없는 그림 폴더는 한 시간 넘은 것만 옆에 치운다 */
export const STRAY_AVATAR_MS = HOUR_MS;
/** 옆에 치운 폴더는 하루 뒤 지운다 */
export const ASIDE_MS = 24 * HOUR_MS;
const ASIDE = '.gone';
/** 사람마다의 하루 사용량은 오늘까지 30일치 */
const USER_USAGE_DAYS = 30;

/** 운영자가 지운 광장 글에서 비우는 칸. 줄은 신고 기록이 딸려 있어 남긴다 */
export const CLEARED_POST = {
  title: '',
  body: '',
  contact: '',
  region: null,
  startsAt: null,
  detailJson: sql`json_object('kind', ${plazaPosts.kind})`,
};

export interface OwnerlessResult {
  avatarDirs: number;
  usageRows: number;
  marks: number;
  removedPosts: number;
}

export function sweepOwnerless(db: DB, avatarDir: string, nowMs: number = Date.now()): OwnerlessResult {
  const marks = dropOldMarks(db, nowMs);
  const oldest = kstDay(nowMs - (USER_USAGE_DAYS - 1) * 24 * HOUR_MS);
  const usageRows = db.run(
    sql`delete from daily_usage where subject <> ${SERVICE} and (day < ${oldest} or subject not in (select id from users))`,
  ).changes;
  const removedPosts = db
    .update(plazaPosts)
    .set(CLEARED_POST)
    .where(and(eq(plazaPosts.moderation, 'removed'), ne(plazaPosts.title, '')))
    .run().changes;

  let avatarDirs = 0;
  if (fs.existsSync(avatarDir)) {
    const names = fs.readdirSync(avatarDir).filter((name) => /^[0-9a-f]{32}(\.gone)?$/.test(name));
    const live = new Set(
      db.select({ image: avatars.imageKey, coat: avatars.coatKey }).from(avatars).all().flatMap((r) => [r.image, r.coat]),
    );
    for (const name of names) {
      const folder = path.join(avatarDir, name);
      const aside = name.endsWith(ASIDE);
      if (live.has(name.replace(ASIDE, ''))) {
        if (aside) fs.renameSync(folder, folder.slice(0, -ASIDE.length));
        continue;
      }
      const stat = fs.statSync(folder, { throwIfNoEntry: false });
      if (!stat?.isDirectory() || nowMs - stat.mtimeMs < (aside ? ASIDE_MS : STRAY_AVATAR_MS)) continue;
      if (aside) {
        fs.rmSync(folder, { recursive: true, force: true });
        avatarDirs += 1;
      } else {
        fs.utimesSync(folder, nowMs / 1000, nowMs / 1000);
        fs.renameSync(folder, folder + ASIDE);
      }
    }
  }
  return { avatarDirs, usageRows, marks, removedPosts };
}

/** 켜질 때 한 번, 그 뒤 한 시간마다. 타이머는 프로세스를 붙잡지 않는다 */
export function startOwnerlessSweep(db: DB, avatarDir: string, log: (message: string) => void = console.log): void {
  const run = () => {
    try {
      const r = sweepOwnerless(db, avatarDir);
      if (r.avatarDirs + r.usageRows + r.marks + r.removedPosts > 0) {
        log(`[sweep] 주인 없는 캐릭터 그림 ${r.avatarDirs}, 사용량 ${r.usageRows}줄, 기한이 지난 지운 표식 ${r.marks}, 지운 광장 글의 내용 ${r.removedPosts}건 비움`);
      }
    } catch (error) {
      log(`[sweep] 주인 없는 것 치우기 실패: ${errorKind(error)}`);
    }
  };
  run();
  setInterval(run, HOUR_MS).unref();
}

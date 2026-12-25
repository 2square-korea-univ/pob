import { eq } from 'drizzle-orm';
import fs from 'node:fs';
import path from 'node:path';

import { STARTER_RECORD_TAG } from '../../../packages/shared/src/index.js';
import { avatars } from '../db/avatarSchema.js';
import type { DB } from '../db/index.js';
import { authIdentities, entries, plazaPosts, users } from '../db/schema.js';
import { deleteAccount } from '../game/accountDelete.js';
import { removePhotoFiles } from '../plaza/sweep.js';
import { kstDay } from '../usage.js';

/**
 * 메일로 온 계정 삭제 요청 (/delete-account, docs/NATIVE_RELEASE.md). 앱을 지웠고 로그인도 잇지 않은 사람은 토큰이 없어
 * DELETE /me를 부를 수 없다. 처음 쓴 날과 그 사람만 아는 기록 속 낱말로 계정을 찾는다. 운영자에게 기록 원문은 보여 주지 않는다.
 */

/** 날짜는 하루쯤 틀리게 기억한다 */
const DAY_SLACK_MS = 24 * 60 * 60 * 1000;

export interface AccountMatch {
  id: string;
  firstDay: string;
  lastRecordDay: string | null;
  /** 예시 기록은 빼고 센다 */
  records: number;
  plazaPosts: number;
  logins: string[];
}

function describe(db: DB, user: { id: string; createdAt: string }): AccountMatch & { texts: string[] } {
  const own = db
    .select({ date: entries.date, text: entries.rawText, tags: entries.activityTagsJson })
    .from(entries)
    .where(eq(entries.userId, user.id))
    .all()
    .filter((e) => !(JSON.parse(e.tags) as string[]).includes(STARTER_RECORD_TAG));
  return {
    id: user.id,
    firstDay: kstDay(Date.parse(user.createdAt)),
    lastRecordDay: own.map((e) => e.date).sort().at(-1) ?? null,
    records: own.length,
    plazaPosts: db.select({ id: plazaPosts.id }).from(plazaPosts).where(eq(plazaPosts.userId, user.id)).all().length,
    logins: db
      .select({ provider: authIdentities.provider })
      .from(authIdentities)
      .where(eq(authIdentities.userId, user.id))
      .all()
      .map((r) => r.provider),
    texts: own.map((e) => e.text),
  };
}

/** 처음 쓴 날(앞뒤 하루)과 낱말이 모두 맞는 계정. 낱말 없이는 찾지 않는다 — 날짜만으로는 본인인지 알 수 없다 */
export function findAccounts(db: DB, firstDay: string, words: string[]): AccountMatch[] {
  const day = Date.parse(`${firstDay}T00:00:00+09:00`);
  const wanted = words.map((w) => w.trim()).filter(Boolean);
  if (Number.isNaN(day) || wanted.length === 0) return [];
  return db
    .select({ id: users.id, createdAt: users.createdAt })
    .from(users)
    .all()
    .filter((u) => {
      const at = Date.parse(u.createdAt);
      return at >= day - DAY_SLACK_MS && at < day + 2 * DAY_SLACK_MS;
    })
    .map((u) => describe(db, u))
    .filter(({ texts }) => wanted.every((w) => texts.some((t) => t.includes(w))))
    .map(({ texts: _texts, ...match }) => match);
}

/** DELETE /me와 같은 것을 지운다: 모든 줄, 광장 사진 파일, 내 캐릭터 그림 폴더. 그런 계정이 없으면 false */
export function deleteAccountById(db: DB, userId: string, dirs: { photos: string; avatars: string }): boolean {
  if (!db.select({ id: users.id }).from(users).where(eq(users.id, userId)).get()) return false;
  const drawn = db
    .select({ imageKey: avatars.imageKey, coatKey: avatars.coatKey })
    .from(avatars)
    .where(eq(avatars.userId, userId))
    .get();
  const { photos } = deleteAccount(db, userId);
  removePhotoFiles(dirs.photos, photos);
  for (const key of [drawn?.imageKey, drawn?.coatKey]) {
    if (key && /^[0-9a-f]{32}$/.test(key)) fs.rmSync(path.join(dirs.avatars, key), { recursive: true, force: true });
  }
  return true;
}

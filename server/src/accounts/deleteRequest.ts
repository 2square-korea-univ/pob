import { eq } from 'drizzle-orm';
import fs from 'node:fs';
import path from 'node:path';

import { STARTER_RECORD_TAG } from '../../../packages/shared/src/index.js';
import { avatars } from '../db/avatarSchema.js';
import type { DB } from '../db/index.js';
import { authIdentities, entries, plans, plazaPosts, users } from '../db/schema.js';
import { deleteAccount } from '../game/accountDelete.js';
import { removePhotoFiles } from '../plaza/sweep.js';
import type { ErasedHold } from '../social/nicknames.js';
import { kstDay } from '../usage.js';

/**
 * 메일로 온 계정 삭제 요청 (/delete-account, docs/NATIVE_RELEASE.md). 앱을 지웠고 로그인도 잇지 않은 사람은 토큰이 없어
 * DELETE /me를 부를 수 없다. 처음·마지막으로 쓴 날과 그 사람만 아는 낱말로 계정을 찾는다. 운영자에게 원문은 보여 주지 않는다.
 *
 * 되돌릴 수 없는 일이라 못 찾는 쪽으로 기운다. "퇴근", "운동" 같은 흔한 낱말은 남의 계정 하나만 맞을 수 있어서,
 * 하나만 나와도 지우기 전에 기록 수를 메일로 되묻는다 (account-admin이 알린다).
 */

/** 날짜는 하루쯤 틀리게 기억한다 */
const DAY_MS = 24 * 60 * 60 * 1000;
/** 낱말은 두 글자 이상으로 둘 이상 */
export const MIN_WORDS = 2;
const MIN_WORD_LENGTH = 2;

export interface AccountMatch {
  id: string;
  firstDay: string;
  lastDay: string;
  /** 예시 기록은 빼고 센다 */
  records: number;
  plazaPosts: number;
  logins: string[];
}

/** 맥에서 온 메일은 한글 자모가 풀려 있을 수 있고(NFD), 영어는 대소문자를 다르게 적는다 */
const plain = (text: string) => text.normalize('NFC').toLowerCase();

const nearDay = (iso: string, day: number) => {
  const at = Date.parse(iso);
  return at >= day - DAY_MS && at < day + 2 * DAY_MS;
};

function describe(db: DB, user: { id: string; createdAt: string }) {
  const own = db
    .select({ at: entries.createdAt, text: entries.rawText, tags: entries.activityTagsJson })
    .from(entries)
    .where(eq(entries.userId, user.id))
    .all()
    .filter((e) => !(JSON.parse(e.tags) as string[]).includes(STARTER_RECORD_TAG));
  // 퀘스트에서 온 계획의 제목은 여러 사람이 같다
  const planned = db
    .select({ at: plans.createdAt, text: plans.title, questId: plans.questId })
    .from(plans)
    .where(eq(plans.userId, user.id))
    .all()
    .filter((p) => !p.questId);
  const written = [...own, ...planned];
  return {
    lastAt: written.map((w) => w.at).sort().at(-1) ?? user.createdAt,
    records: own.length,
    texts: written.map((w) => plain(w.text)),
  };
}

/** 처음·마지막으로 쓴 날(앞뒤 하루)과 낱말이 모두 맞는 계정. 날짜만으로는 본인인지 알 수 없어 낱말이 모자라면 찾지 않는다 */
export function findAccounts(db: DB, firstDay: string, lastDay: string, words: string[]): AccountMatch[] {
  const first = Date.parse(`${firstDay}T00:00:00+09:00`);
  const last = Date.parse(`${lastDay}T00:00:00+09:00`);
  const wanted = [...new Set(words.map((w) => plain(w.trim())).filter((w) => w.length >= MIN_WORD_LENGTH))];
  if (Number.isNaN(first) || Number.isNaN(last) || wanted.length < MIN_WORDS) return [];
  return db
    .select({ id: users.id, createdAt: users.createdAt })
    .from(users)
    .all()
    .filter((u) => nearDay(u.createdAt, first))
    .map((u) => ({ ...u, ...describe(db, u) }))
    .filter((u) => nearDay(u.lastAt, last) && wanted.every((w) => u.texts.some((t) => t.includes(w))))
    .map((u) => ({
      id: u.id,
      firstDay: kstDay(Date.parse(u.createdAt)),
      lastDay: kstDay(Date.parse(u.lastAt)),
      records: u.records,
      plazaPosts: db.select({ id: plazaPosts.id }).from(plazaPosts).where(eq(plazaPosts.userId, u.id)).all().length,
      logins: db
        .select({ provider: authIdentities.provider })
        .from(authIdentities)
        .where(eq(authIdentities.userId, u.id))
        .all()
        .map((r) => r.provider),
    }));
}

/** DELETE /me와 같은 것을 지운다: 모든 줄, 광장 사진 파일, 내 캐릭터 그림 폴더. 닉네임도 똑같이 묶는다. 그런 계정이 없으면 false */
export function deleteAccountById(
  db: DB,
  userId: string,
  dirs: { photos: string; avatars: string },
  hold: ErasedHold | null,
): boolean {
  if (!db.select({ id: users.id }).from(users).where(eq(users.id, userId)).get()) return false;
  const drawn = db
    .select({ imageKey: avatars.imageKey, coatKey: avatars.coatKey })
    .from(avatars)
    .where(eq(avatars.userId, userId))
    .get();
  const { photos } = deleteAccount(db, userId, hold);
  removePhotoFiles(dirs.photos, photos);
  for (const key of [drawn?.imageKey, drawn?.coatKey]) {
    if (key && /^[0-9a-f]{32}$/.test(key)) fs.rmSync(path.join(dirs.avatars, key), { recursive: true, force: true });
  }
  return true;
}

import { and, asc, eq, isNull } from 'drizzle-orm';

import type { EntryKind, Skill, SkillGain, SkillRecord } from '../../../packages/shared/src/index.js';
import { isHobbyId, skillBook, skillGainsFor, todayIso } from '../../../packages/shared/src/index.js';
import type { DB } from '../db/index.js';
import { adventures, entries } from '../db/schema.js';

/**
 * 숙련도의 서버 쪽 (packages/shared/src/skills.ts, docs/GAME_SYSTEM.md 21절).
 * 기록 한 건의 숙련 경험치는 adventures.skill_gains_json에 남기고, 사용자의 숙련도는 저장한 기록에서 센다 — 표가 따로 없다.
 */

type Tx = Parameters<Parameters<DB['transaction']>[0]>[0];
type Reader = DB | Tx;

/** skill_gains_json → SkillGain[] (모르는 취미 id·깨진 값은 건너뛴다). null(아직 세지 않은 옛 기록)은 빈 배열 */
export function skillGainsFromJson(json: string | null): SkillGain[] {
  if (!json) return [];
  const raw = JSON.parse(json) as unknown;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((g: Partial<SkillGain>) =>
    isHobbyId(g?.hobbyId) && Number.isFinite(g.xp) && Number.isFinite(g.totalXp)
      ? [{ hobbyId: g.hobbyId, xp: g.xp!, totalXp: g.totalXp! }]
      : [],
  );
}

/** 숙련도를 세는 기록 — 이 사용자가 저장한 기록 (만든 차례) */
export function loadSkillRecords(db: Reader, userId: string): SkillRecord[] {
  return db
    .select({ date: adventures.date, json: adventures.skillGainsJson })
    .from(adventures)
    .where(and(eq(adventures.userId, userId), eq(adventures.isSaved, true)))
    .orderBy(asc(adventures.createdAt))
    .all()
    .map((r) => ({ date: r.date, skillGains: skillGainsFromJson(r.json) }));
}

/** 이 사용자의 숙련도 (많이 자란 순) */
export function loadSkills(db: Reader, userId: string, today = todayIso()): Skill[] {
  return skillBook(loadSkillRecords(db, userId), today);
}

interface EntryText {
  rawText: string;
  date: string;
  moodTagsJson: string;
  activityTagsJson: string;
}

const tagsOf = (entry: EntryText) => [
  ...(JSON.parse(entry.moodTagsJson) as string[]),
  ...(JSON.parse(entry.activityTagsJson) as string[]),
];

/**
 * 새 기록이 기르는 숙련도 — 지금까지 저장한 기록에 이어서.
 * kind는 그 기록의 종류 — 한 일이 없는 종류("스쿼시 치러 갑니다")는 기르지 않는다 (docs/GAME_SYSTEM.md 23절)
 */
export function skillGainsForEntry(db: Reader, userId: string, entry: EntryText, kind?: EntryKind): SkillGain[] {
  return skillGainsFor(
    { rawText: entry.rawText, tags: tagsOf(entry), date: entry.date, kind },
    loadSkillRecords(db, userId),
  );
}

/**
 * 숙련도가 생기기 전 기록을 채운다 (skill_gains_json이 null인 기록). 서버가 시작할 때와 `npm run skills:backfill`.
 * 사용자마다 만든 차례로 다시 세어, 그 기록을 만든 때 저장돼 있던 기록 위에 쌓는다 — 지금 만드는 기록과 같은 규칙이다.
 * 이미 센 기록은 고치지 않고 합에만 넣는다. 예시 기록은 빈 배열. 여러 번 돌아도 같고, 끊겨도 남은 것만 다시 센다.
 */
export function backfillSkills(db: DB): { adventures: number; users: number } {
  return db.transaction((tx) => {
    const users = tx
      .selectDistinct({ userId: adventures.userId })
      .from(adventures)
      .where(isNull(adventures.skillGainsJson))
      .all();
    let filled = 0;
    for (const { userId } of users) {
      const rows = tx
        .select({
          id: adventures.id,
          date: adventures.date,
          isSaved: adventures.isSaved,
          json: adventures.skillGainsJson,
          rawText: entries.rawText,
          moodTagsJson: entries.moodTagsJson,
          activityTagsJson: entries.activityTagsJson,
        })
        .from(adventures)
        .innerJoin(entries, eq(entries.id, adventures.entryId))
        .where(eq(adventures.userId, userId))
        .orderBy(asc(adventures.createdAt), asc(adventures.id))
        .all();
      const saved: SkillRecord[] = [];
      for (const row of rows) {
        let gains = skillGainsFromJson(row.json);
        if (row.json === null) {
          gains = skillGainsFor({ rawText: row.rawText, tags: tagsOf(row), date: row.date }, saved);
          tx.update(adventures).set({ skillGainsJson: JSON.stringify(gains) }).where(eq(adventures.id, row.id)).run();
          filled += 1;
        }
        if (row.isSaved) saved.push({ date: row.date, skillGains: gains });
      }
    }
    return { adventures: filled, users: users.length };
  });
}

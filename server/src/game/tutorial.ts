import { and, eq, like, ne, notLike, sql } from 'drizzle-orm';
import crypto from 'node:crypto';

import type { TutorialMark, TutorialState } from '../../../packages/shared/src/index.js';
import {
  applyTutorialMark,
  DEFAULT_THEME_ID,
  EMPTY_TUTORIAL,
  isTutorialComplete,
  parseTutorial,
  STARTER_RECORD_TAG,
  THEME_IDS,
  TUTORIAL_LEVEL_XP,
  TUTORIAL_STEPS,
} from '../../../packages/shared/src/index.js';
import type { DB } from '../db/index.js';
import { adventures, entries, profiles, themeEntitlements } from '../db/schema.js';
import { applyQuestBonusInTx } from './rewards.js';

/**
 * 튜토리얼 "윤슬과 첫 하루"의 서버 쪽 (packages/shared/src/tutorial.ts, docs/GAME_SYSTEM.md 16절).
 * 진행은 profiles.tutorial_json에 둔다. 마지막 단계가 적히는 순간 무료 테마를 theme_entitlements에 넣고
 * 첫 하루 경험치(TUTORIAL_LEVEL_XP)를 더한다 — Lv 1이면 한 레벨 오른다.
 */

type Tx = Parameters<Parameters<DB['transaction']>[0]>[0];

/** 튜토리얼을 마치면 열리는 무료 테마 — 노말을 뺀 지금 테마 전부 (유료 테마가 생기면 여기서 뺀다) */
export const TUTORIAL_THEME_IDS = THEME_IDS.filter((id) => id !== DEFAULT_THEME_ID);

/** 새 계정의 tutorial_json. 열 기본값 '{}'는 "튜토리얼이 생기기 전 계정, 아직 안 봄" 표시라 일부러 다르게 쓴다 */
export const NEW_ACCOUNT_TUTORIAL_JSON = JSON.stringify(EMPTY_TUTORIAL);

/** 튜토리얼이 생기기 전 계정의 tutorial_json (열 기본값) — backfillTutorial이 채운다 */
const LEGACY_TUTORIAL_JSON = '{}';

/**
 * 이 기록이 튜토리얼 첫 기록인지 — 내 한 줄(예시 기록이 아님)이고 아직 record를 끝내지 않았다.
 * 그렇다면 전리품이 꼭 하나 떨어진다(withFirstRecordLoot). 기록 결과를 저장하며 record를 적기 전에 묻는다.
 * 채우기 전 옛 계정('{}')은 첫 기록으로 치지 않는다 — 서버가 시작할 때 backfillTutorial이 먼저 정한다.
 */
export function isFirstTutorialRecord(tutorialJson: string | undefined, activityTags: readonly string[]): boolean {
  if (!tutorialJson || tutorialJson === LEGACY_TUTORIAL_JSON || activityTags.includes(STARTER_RECORD_TAG)) return false;
  return !parseTutorial(JSON.parse(tutorialJson)).steps.record;
}

function grantTutorialThemes(tx: Tx, userId: string, at: string) {
  for (const themeId of TUTORIAL_THEME_IDS) {
    tx.insert(themeEntitlements)
      .values({ id: crypto.randomUUID(), userId, themeId, source: 'tutorial', createdAt: at })
      .onConflictDoNothing()
      .run();
  }
}

/**
 * 표시 하나를 적는다 (POST /me/tutorial, 기록 생성의 record 단계, 계획 저장의 plan 단계). 같은 표시를 여러 번 보내도 결과가 같다.
 * 이번 표시로 단계가 다 차면 무료 테마를 열고 첫 하루 경험치를 더한다 (다 찬 순간 한 번뿐). 프로필이 없으면 null.
 */
export function recordTutorialMark(db: DB, userId: string, mark: TutorialMark, at = new Date().toISOString()) {
  return db.transaction((tx): TutorialState | null => {
    const row = tx.select({ json: profiles.tutorialJson }).from(profiles).where(eq(profiles.userId, userId)).get();
    if (!row) return null;
    const before = parseTutorial(JSON.parse(row.json));
    const after = applyTutorialMark(before, mark, at);
    if (after === before) return before;
    tx.update(profiles)
      .set({ tutorialJson: JSON.stringify(after), updatedAt: at })
      .where(eq(profiles.userId, userId))
      .run();
    if (!isTutorialComplete(before) && isTutorialComplete(after)) {
      grantTutorialThemes(tx, userId, at);
      // 경험치 보너스와 같은 길이다 (넘친 만큼 이월, 별가루는 없다)
      applyQuestBonusInTx(tx, userId, { xp: TUTORIAL_LEVEL_XP, stardust: 0 }, at);
    }
    return after;
  });
}

/**
 * 튜토리얼이 생기기 전 계정을 채운다 — 서버 시작 때. 여러 번 돌아도 같다.
 * - tutorial_json이 '{}'(열 기본값)이고 내 기록(예시 기록 제외)이 하나라도 있는 계정: 이미 앱을 안다 — 단계를 지금 시각으로
 *   다 채우고 무료 테마를 연다. unlockSeenAt은 비워 두어 다음 실행 때 옷장이 열리는 연출을 한 번 본다.
 * - '{}'이고 예시 기록만 있는 계정: 새 계정과 같이 처음부터.
 * - 여섯 단계였던 때 하던 계정(caughtUp): 지금 세 단계를 이미 다 했으면 그때 끝낸 것으로 적고 무료 테마를 연다.
 *   첫 하루 경험치는 넣지 않는다 — 레벨업 연출을 보지 못한 채 레벨만 뛰지 않게.
 */
export function backfillTutorial(
  db: DB,
  at = new Date().toISOString(),
): { completed: number; fresh: number; caughtUp: number } {
  return db.transaction((tx) => {
    const result = { completed: 0, fresh: 0, caughtUp: 0 };
    const unfinished = tx
      .select({ userId: profiles.userId, json: profiles.tutorialJson })
      .from(profiles)
      .where(and(ne(profiles.tutorialJson, LEGACY_TUTORIAL_JSON), like(profiles.tutorialJson, '%"completedAt":null%')))
      .all();
    for (const { userId, json } of unfinished) {
      const state = parseTutorial(JSON.parse(json));
      if (!isTutorialComplete(state)) continue;
      tx.update(profiles).set({ tutorialJson: JSON.stringify(state) }).where(eq(profiles.userId, userId)).run();
      grantTutorialThemes(tx, userId, at);
      result.caughtUp += 1;
    }
    const legacy = tx
      .select({ userId: profiles.userId })
      .from(profiles)
      .where(eq(profiles.tutorialJson, LEGACY_TUTORIAL_JSON))
      .all();
    for (const { userId } of legacy) {
      const own = tx
        .select({ n: sql<number>`count(*)` })
        .from(adventures)
        .innerJoin(entries, eq(entries.id, adventures.entryId))
        .where(
          and(
            eq(adventures.userId, userId),
            notLike(entries.activityTagsJson, `%${JSON.stringify(STARTER_RECORD_TAG)}%`),
          ),
        )
        .get();
      let state = EMPTY_TUTORIAL;
      if ((own?.n ?? 0) > 0) {
        for (const step of TUTORIAL_STEPS) state = applyTutorialMark(state, { step }, at);
        grantTutorialThemes(tx, userId, at);
        result.completed += 1;
      } else {
        result.fresh += 1;
      }
      tx.update(profiles).set({ tutorialJson: JSON.stringify(state) }).where(eq(profiles.userId, userId)).run();
    }
    return result;
  });
}

import { and, eq } from 'drizzle-orm';
import type { Hono } from 'hono';
import crypto from 'node:crypto';
import { z } from 'zod';

import {
  isValidPlanTime,
  PLAN_ACT_KEYS,
  PLAN_CHECK_RESULTS,
  PLAN_PART_TIMES,
  PLAN_PARTS,
  PLAN_TITLE_MAX,
  planRecordLine,
  planRecordTags,
  shiftIsoDate,
  type AdventureResult,
  type Plan,
} from '../../../packages/shared/src/index.js';
import { currentUserId } from '../auth.js';
import type { DB } from '../db/index.js';
import { adventures, entries, plans, quests } from '../db/schema.js';
import { errorResponse, parseBody } from '../errors.js';
import { grantPlanBonusToEntry, planBonusFor } from '../game/planLink.js';
import { listPlans, ownedPlan, planRowToPlan, sameActivityEntry, type PlanRow } from '../game/plans.js';
import { progressPlannedQuest } from '../game/quests.js';
import { recordTutorialMark } from '../game/tutorial.js';

type EntryRow = typeof entries.$inferSelect;
type AdventureRow = typeof adventures.$inferSelect;

export interface PlanRouteDeps<G extends { adventure: AdventureResult }, S> {
  db: DB;
  /** 기록 한 줄 저장 (POST /entries와 같은 길 — 프라이버시 경고 계산 포함) */
  insertEntry: (
    userId: string,
    data: {
      rawText: string;
      moodTags: string[];
      activityTags: string[];
      attachmentMetadata: { kind: 'photo' | 'video'; label: string; id?: string }[];
      date: string;
      visibility: 'private' | 'friends' | 'public';
    },
    options: { stayHome: boolean },
  ) => Promise<{ row: EntryRow }>;
  /** 보통 기록 흐름 — 번역·능력치·전리품 (POST /adventures/generate와 같은 함수) */
  generateForEntry: (userId: string, entryRow: EntryRow, early: boolean) => Promise<G>;
  /** 나만 보기로 저장 — 처음 저장만 보상 (POST /adventures/:id/save와 같은 함수) */
  saveAdventureOnce: (row: AdventureRow) => S;
  /** 서버 날짜 (퀘스트 판의 하루) */
  today: () => string;
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const minute = z.number().int().min(0).max(24 * 60);
/** 한 번에 불러오는 날 수 (두 달) */
const MAX_RANGE_DAYS = 62;

function daysBetween(from: string, to: string): number {
  const [a, b] = [from, to].map((d) => {
    const [y, m, day] = d.split('-').map(Number);
    return Date.UTC(y, m - 1, day);
  });
  return Math.round((b - a) / 86_400_000);
}

/** 시각이 없으면 칸의 기본 시각으로 */
function withPartTimes<T extends { part?: Plan['part'] | null; startMin?: number; endMin?: number }>(body: T) {
  if (body.part && body.startMin === undefined && body.endMin === undefined) {
    return { ...body, ...PLAN_PART_TIMES[body.part] };
  }
  return body;
}

const TIME_MESSAGE = '계획 시각을 다시 골라 주세요. 끝이 시작보다 10분 이상 뒤여야 해요.';

/**
 * 계획 API (docs/API_SPEC.md "계획"). 인증은 /me/* 미들웨어가 한다.
 * 묻기 답(POST /me/plans/:id/check)은 계획 행을 planned에서 한 번만 바꾼다 — 같은 답을 다시 보내도(오프라인 대기열)
 * 기록과 보상은 한 번이다. "그대로 했어"는 같은 날 같은 활동 기록이 이미 있으면 새로 만들지 않고 그 기록에 잇는다.
 */
export function registerPlanRoutes<G extends { adventure: AdventureResult }, S>(
  app: Hono<{ Variables: { userId: string } }>,
  { db, insertEntry, generateForEntry, saveAdventureOnce, today }: PlanRouteDeps<G, S>,
) {
  /** 내 퀘스트인지 (어느 상태든 — 대기열이 늦게 보내도 받는다) */
  const ownsQuest = (userId: string, questId: string) => {
    const quest = db.select({ userId: quests.userId }).from(quests).where(eq(quests.id, questId)).get();
    return quest?.userId === userId;
  };
  const QUEST_MESSAGE = '그 퀘스트를 찾을 수 없어요.';

  const rangeSchema = z
    .object({ from: isoDate, to: isoDate })
    .refine((q) => q.from <= q.to && daysBetween(q.from, q.to) <= MAX_RANGE_DAYS, {
      message: `from부터 to까지 ${MAX_RANGE_DAYS}일 안으로 불러와요.`,
    });

  app.get('/me/plans', (c) => {
    const query = rangeSchema.safeParse(c.req.query());
    if (!query.success) return errorResponse(c, 400, 'validation_error', '불러올 날짜가 올바르지 않아요.');
    return c.json({ plans: listPlans(db, currentUserId(c), query.data.from, query.data.to) });
  });

  const createSchema = z
    .object({
      /** 앱이 정한 id — 대기열에서 다시 보내도 한 칸만 생긴다 */
      id: z.string().uuid().optional(),
      date: isoDate,
      startMin: minute.optional(),
      endMin: minute.optional(),
      part: z.enum(PLAN_PARTS).nullable().optional(),
      act: z.enum(PLAN_ACT_KEYS),
      title: z.string().trim().min(1).max(PLAN_TITLE_MAX),
      questId: z.string().max(80).nullable().optional(),
      /** 거절하고 쓴 기록에서 나온 계획을 다른 날로 옮길 때 — 표시도 함께 옮긴다 */
      stayHome: z.boolean().optional(),
    })
    .transform(withPartTimes)
    .refine((b) => b.startMin !== undefined && b.endMin !== undefined && isValidPlanTime(b.startMin, b.endMin), {
      message: TIME_MESSAGE,
    });

  /** 표시를 모르는 옛 앱의 "내일로 옮기기" — 못 했어로 남은 전날 계획과 이름, 시각이 같다 */
  const movedFromHome = (userId: string, { title, date, startMin }: { title: string; date: string; startMin?: number }) =>
    db
      .select({ id: plans.id })
      .from(plans)
      .where(
        and(
          eq(plans.userId, userId),
          eq(plans.title, title),
          eq(plans.date, shiftIsoDate(date, -1)),
          eq(plans.startMin, startMin!),
          eq(plans.status, 'skipped'),
          eq(plans.stayHome, true),
        ),
      )
      .get() !== undefined;

  app.post('/me/plans', async (c) => {
    const parsed = await parseBody(c, createSchema);
    if (!parsed.ok) return parsed.response;
    const userId = currentUserId(c);
    const body = parsed.data;
    if (body.questId && !ownsQuest(userId, body.questId)) return errorResponse(c, 400, 'quest_not_found', QUEST_MESSAGE);
    if (body.id) {
      const existing = db.select().from(plans).where(eq(plans.id, body.id)).get();
      if (existing) {
        if (existing.userId !== userId) return errorResponse(c, 409, 'plan_id_taken', '다른 계획 번호로 다시 보내 주세요.');
        return c.json({ plan: planRowToPlan(existing) });
      }
    }
    const now = new Date().toISOString();
    const row: PlanRow = {
      id: body.id ?? crypto.randomUUID(),
      userId,
      date: body.date,
      startMin: body.startMin!,
      endMin: body.endMin!,
      part: body.part ?? null,
      act: body.act,
      title: body.title,
      status: 'planned',
      entryId: null,
      questId: body.questId ?? null,
      sourceEntryId: null,
      stayHome: body.stayHome ?? movedFromHome(userId, body),
      bonusXp: 0,
      checkedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    db.insert(plans).values(row).run();
    // 튜토리얼 "계획 한 칸 채우기" — 진짜로 저장했으니 서버도 적는다 (앱도 따로 보낸다, 여러 번 적어도 같다)
    recordTutorialMark(db, userId, { step: 'plan' });
    return c.json({ plan: planRowToPlan(row) }, 201);
  });

  const patchSchema = z.object({
    date: isoDate.optional(),
    startMin: minute.optional(),
    endMin: minute.optional(),
    part: z.enum(PLAN_PARTS).nullable().optional(),
    act: z.enum(PLAN_ACT_KEYS).optional(),
    title: z.string().trim().min(1).max(PLAN_TITLE_MAX).optional(),
    questId: z.string().max(80).nullable().optional(),
    /** "못 했어"를 되돌릴 때만 — 기록으로 남긴 계획은 되돌리지 않는다 */
    status: z.literal('planned').optional(),
  });

  app.patch('/me/plans/:id', async (c) => {
    const parsed = await parseBody(c, patchSchema);
    if (!parsed.ok) return parsed.response;
    const userId = currentUserId(c);
    const row = ownedPlan(db, userId, c.req.param('id'));
    if (!row) return errorResponse(c, 404, 'not_found', '계획을 찾을 수 없어요.');
    if (parsed.data.questId && !ownsQuest(userId, parsed.data.questId)) return errorResponse(c, 400, 'quest_not_found', QUEST_MESSAGE);
    const body = withPartTimes(parsed.data);
    const startMin = body.startMin ?? row.startMin;
    const endMin = body.endMin ?? row.endMin;
    if (!isValidPlanTime(startMin, endMin)) return errorResponse(c, 400, 'validation_error', TIME_MESSAGE);
    if (body.status === 'planned' && (row.status === 'kept' || row.status === 'changed')) {
      return errorResponse(c, 409, 'plan_recorded', '이미 기록으로 남긴 계획이에요.');
    }
    const next: Partial<PlanRow> = {
      ...(body.date !== undefined && { date: body.date }),
      ...(body.part !== undefined && { part: body.part }),
      ...(body.act !== undefined && { act: body.act }),
      ...(body.title !== undefined && { title: body.title }),
      // 이름을 바꾸면 거절하고 쓴 글에서 나온 이름이 아니다 (이번 주 저녁 칸에서 활동을 바꿀 때) — 직접 넣은 계획과 같다
      ...(body.title !== undefined && body.title !== row.title && { stayHome: false }),
      ...(body.questId !== undefined && { questId: body.questId }),
      ...(body.status === 'planned' && { status: 'planned', checkedAt: null }),
      startMin,
      endMin,
      updatedAt: new Date().toISOString(),
    };
    db.update(plans).set(next).where(eq(plans.id, row.id)).run();
    return c.json({ plan: planRowToPlan({ ...row, ...next }) });
  });

  app.delete('/me/plans/:id', (c) => {
    const row = ownedPlan(db, currentUserId(c), c.req.param('id'));
    if (!row) return errorResponse(c, 404, 'not_found', '계획을 찾을 수 없어요.');
    // 계획만 지운다 — 그 계획으로 남긴 기록은 기록이라 그대로 둔다
    db.delete(plans).where(eq(plans.id, row.id)).run();
    return c.json({ ok: true });
  });

  const checkSchema = z
    .object({
      result: z.enum(PLAN_CHECK_RESULTS),
      /** 바꿔서 했어: 대신 한 일 한 줄 */
      text: z.string().trim().min(1).max(2000).optional(),
      /** 앱이 기록 결과 화면을 띄울 때 — 능력치·번역은 /adventures/:id/wait로 이어 받는다 */
      early: z.boolean().default(false),
      /** 대기열에서 다시 보낼 때 — 결과 화면 없이 바로 나만 보기로 저장한다 (떠나면 저장과 같다) */
      autoSave: z.boolean().default(false),
      /** 거절하고 남긴 답 — 이 기록은 외부 AI로 보내지 않는다 (POST /adventures/generate의 stayHome과 같다) */
      stayHome: z.boolean().default(false),
    })
    .refine((b) => b.result !== 'changed' || !!b.text, { message: '대신 한 일을 한 줄 써 주세요.' });

  const loadPlan = (id: string) => planRowToPlan(db.select().from(plans).where(eq(plans.id, id)).get()!);

  app.post('/me/plans/:id/check', async (c) => {
    const parsed = await parseBody(c, checkSchema);
    if (!parsed.ok) return parsed.response;
    const { result, text, early, autoSave, stayHome } = parsed.data;
    const userId = currentUserId(c);
    const row = ownedPlan(db, userId, c.req.param('id'));
    if (!row) return errorResponse(c, 404, 'not_found', '계획을 찾을 수 없어요.');

    // planned에서 한 번만 바뀐다 — 동시에 두 번 와도, 대기열이 다시 보내도 한 요청만 기록을 만든다
    const now = new Date().toISOString();
    const claimed = db
      .update(plans)
      .set({ status: result, checkedAt: now, updatedAt: now })
      .where(and(eq(plans.id, row.id), eq(plans.status, 'planned')))
      .run();
    if (claimed.changes === 0) return c.json({ plan: loadPlan(row.id), alreadyChecked: true });

    // 못 했어 — 기록도 보상도 깎기도 없다. 시간표에 쉰 시간으로 남는다
    if (result === 'skipped') return c.json({ plan: loadPlan(row.id) });

    if (result === 'kept') {
      const same = sameActivityEntry(db, userId, row.date, planRowToPlan(row).act);
      if (same) {
        // 계획을 세운 뒤 남긴 기록이면 완수 보너스를 그 기록에 더한다 (docs/GAME_SYSTEM.md 20절 — 30분 전에 세운 계획, 하루 두 번)
        const bonus = planBonusFor(db, userId, row, same);
        db.update(plans).set({ entryId: same.id, bonusXp: bonus.xp }).where(eq(plans.id, row.id)).run();
        if (bonus.xp > 0 && !grantPlanBonusToEntry(db, userId, row, same.id, bonus.xp)) {
          db.update(plans).set({ bonusXp: 0 }).where(eq(plans.id, row.id)).run();
        }
        // 퀘스트를 넣은 계획이면 그 퀘스트를 이은 기록으로 센다 (새 기록 없이 — 보상은 한 번)
        const questTouches = row.questId
          ? progressPlannedQuest(db, userId, { questId: row.questId, entryId: same.id, date: row.date }, today())
          : [];
        return c.json({ plan: loadPlan(row.id), linked: true, ...(questTouches.length > 0 ? { quests: questTouches } : {}) });
      }
    }

    const rawText = result === 'kept' ? planRecordLine(planRowToPlan(row)) : text!;
    let entryId: string | null = null;
    try {
      const { row: entryRow } = await insertEntry(
        userId,
        {
          rawText,
          moodTags: [],
          activityTags: planRecordTags(planRowToPlan(row).act, result, row.questId),
          attachmentMetadata: [],
          date: row.date,
          visibility: 'private',
        },
        // "그대로 했어"는 계획 이름을 원문으로 쓴다 — 거절하고 쓴 글에서 나온 이름이면 이 기록도 보내지 않는다
        { stayHome: stayHome || (result === 'kept' && row.stayHome === true) },
      );
      entryId = entryRow.id;
      db.update(plans).set({ entryId }).where(eq(plans.id, row.id)).run();
      const generated = await generateForEntry(userId, entryRow, early && !autoSave);
      if (!autoSave) return c.json({ plan: loadPlan(row.id), generated }, 201);
      const adventureRow = db.select().from(adventures).where(eq(adventures.id, generated.adventure.id)).get()!;
      return c.json({ plan: loadPlan(row.id), generated, saved: saveAdventureOnce(adventureRow) }, 201);
    } catch (error) {
      // 기록을 못 만들었으면 답하기 전으로 — 다시 답할 수 있게. 모험이 안 생긴 기록은 지운다
      db.update(plans)
        .set({ status: 'planned', entryId: null, checkedAt: null, updatedAt: new Date().toISOString() })
        .where(eq(plans.id, row.id))
        .run();
      if (entryId && !db.select().from(adventures).where(eq(adventures.entryId, entryId)).get()) {
        db.delete(entries).where(eq(entries.id, entryId)).run();
      }
      throw error;
    }
  });
}

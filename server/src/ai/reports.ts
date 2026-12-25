import { and, asc, count, eq, gte } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import crypto from 'node:crypto';
import { z } from 'zod';

import {
  AVATAR_SHEET_ORDER,
  aiReportReasonsFor,
  getThemeText,
  STARTER_RECORD_TAG,
  type AiReportKind,
} from '../../../packages/shared/src/index.js';
import { currentUserId } from '../auth.js';
import type { createAvatarRoutes } from '../avatar/routes.js';
import type { DB } from '../db/index.js';
import { adventures, aiReports, avatars, entries } from '../db/schema.js';
import { errorResponse, parseBody } from '../errors.js';
import { settleEntryKind, storedEntryKind } from '../game/entryKind.js';
import { unshareAdventure } from '../game/recordDelete.js';
import { storedThemeId } from '../game/serialize.js';
import { MockAdventureProvider } from '../llm/mockProvider.js';
import { outputToAdventureResult } from '../llm/provider.js';
import { requireAdmin } from '../ops/routes.js';
import { kstDay } from '../usage.js';

/**
 * 이상한 AI 결과 알리기와 운영자 처리 (계약 docs/API_SPEC.md "이상한 결과 알리기", 보는 법 docs/OPERATIONS.md "이상한 AI 결과 알림").
 *
 *   POST /me/ai-reports                  알리기
 *   GET  /admin/ai-reports?status=open   먼저 온 것부터
 *   GET  /admin/ai-reports/:id           알린 글과 그림 주소
 *   POST /admin/ai-reports/:id/close     봤고 그대로 둔다
 *   POST /admin/ai-reports/:id/remove    봤고 그 결과를 내린다
 *
 * 글과 그림을 베끼지 않고 어느 것인지만 적어 두었다가, 볼 때 지금 있는 것을 준다. 사용자가 기록을 지우거나 캐릭터를
 * 바꿨으면 운영자에게도 보이지 않는다 — 처리방침이 그렇게 약속했다. 기록 원문과 누가 알렸는지는 운영자에게 나가지 않는다.
 */

type ReportEnv = { Variables: { userId: string } };
type ReportRow = typeof aiReports.$inferSelect;
type AdventureRow = typeof adventures.$inferSelect;

/** 사람마다 하루(한국 시간)에 받는 알림 */
export const AI_REPORTS_PER_DAY = 20;

export interface AiReportDeps {
  db: DB;
  clock: () => number;
  /** 비우면 운영자 API가 꺼진다(404) */
  adminToken?: string;
  avatar: Pick<ReturnType<typeof createAvatarRoutes>, 'keysOf' | 'takeDown'>;
  /** 이야기를 채우던 서버가 다시 켜졌으면 키워드 엔진 값으로 끝낸 행 (app.ts) */
  loadAdventure: (id: string) => Promise<AdventureRow | undefined>;
  /** 이야기를 다른 글로 덮어썼다 — DB 파일에 남은 글자까지 비우게 알린다 (db/residue.ts) */
  onDeleted: () => void;
}

const reasonOf = (kind: AiReportKind) => z.enum(aiReportReasonsFor(kind));
const reportSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('story'), adventureId: z.string().max(60), reason: reasonOf('story') }),
  z.object({ kind: z.literal('avatar'), key: z.string().max(60), reason: reasonOf('avatar') }),
]);

export function createAiReportRoutes({ db, clock, adminToken, avatar, loadAdventure, onDeleted }: AiReportDeps) {
  const user = new Hono<ReportEnv>();
  const admin = new Hono();
  const keywordEngine = new MockAdventureProvider();
  const now = () => new Date(clock()).toISOString();

  // ── 알리기 (로그인은 app.ts가 /me/*에 건다) ──

  user.post('/', async (c) => {
    const parsed = await parseBody(c, reportSchema);
    if (!parsed.ok) return parsed.response;
    const userId = currentUserId(c);
    const { data } = parsed;

    const story = data.kind === 'story' ? await loadAdventure(data.adventureId) : undefined;
    // 이 아래로는 기다리는 일이 없다 — 두 번 눌러도 알림은 하나다
    let target: Pick<ReportRow, 'adventureId' | 'imageKey' | 'generatedBy' | 'themeId'>;
    if (data.kind === 'story') {
      if (!story || story.userId !== userId) return errorResponse(c, 404, 'not_found', '기록을 찾을 수 없어요.');
      if (isSample(story.entryId)) return errorResponse(c, 400, 'not_reportable', '예시 기록은 알릴 수 없어요.');
      if (story.storyPending) return errorResponse(c, 409, 'story_pending', '이야기가 다 나오면 알려 주세요.');
      target = { adventureId: story.id, imageKey: null, generatedBy: story.generatedBy, themeId: story.themeId };
    } else {
      const row = db.select().from(avatars).where(eq(avatars.userId, userId)).get();
      if (!row || (row.imageKey !== data.key && row.coatKey !== data.key)) {
        return errorResponse(c, 404, 'not_found', '그림을 찾을 수 없어요.');
      }
      if (row.source !== 'selfie') return errorResponse(c, 400, 'not_reportable', '셀카로 그린 캐릭터만 알릴 수 있어요.');
      target = { adventureId: null, imageKey: data.key, generatedBy: 'openai', themeId: row.themeId };
    }

    const mine = eq(aiReports.userId, userId);
    const same = data.kind === 'story' ? eq(aiReports.adventureId, data.adventureId) : eq(aiReports.imageKey, data.key);
    const waiting = db.select().from(aiReports).where(and(mine, same, eq(aiReports.status, 'open'))).get();
    if (waiting) return c.json({ report: { id: waiting.id, status: waiting.status } });

    const midnight = new Date(`${kstDay(clock())}T00:00:00+09:00`).toISOString();
    const today = db.select({ n: count() }).from(aiReports).where(and(mine, gte(aiReports.createdAt, midnight))).get()!.n;
    if (today >= AI_REPORTS_PER_DAY) {
      return errorResponse(c, 429, 'report_daily_limit', '오늘 알려 준 것부터 살펴볼게요. 내일 다시 알려 주세요.');
    }

    const id = crypto.randomUUID();
    db.insert(aiReports).values({ id, userId, kind: data.kind, reason: data.reason, ...target, createdAt: now() }).run();
    return c.json({ report: { id, status: 'open' } }, 201);
  });

  function isSample(entryId: string): boolean {
    const entry = db.select({ tags: entries.activityTagsJson }).from(entries).where(eq(entries.id, entryId)).get();
    return !!entry && (JSON.parse(entry.tags) as string[]).includes(STARTER_RECORD_TAG);
  }

  // ── 운영자 ──

  admin.use('*', requireAdmin(adminToken));
  admin.use('*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store');
  });

  const find = (id: string) => db.select().from(aiReports).where(eq(aiReports.id, id)).get();
  /** 알린 이야기의 글. 처리했거나 사용자가 지웠으면 null */
  const storyOf = (row: ReportRow) =>
    (row.status === 'open' &&
      row.adventureId &&
      db
        .select({ title: adventures.title, subtitle: adventures.subtitle, narrativeJson: adventures.narrativeJson, shareCardText: adventures.shareCardText })
        .from(adventures)
        .where(eq(adventures.id, row.adventureId))
        .get()) ||
    null;
  /** 알린 그림이 아직 그 사람의 캐릭터인지. 다시 그렸거나 지웠으면 파일도 없다 */
  const isDrawn = (row: ReportRow) => row.status === 'open' && !!row.imageKey && avatar.keysOf(row.userId).includes(row.imageKey);

  const summaryOf = (row: ReportRow, story = storyOf(row)) => ({
    id: row.id,
    kind: row.kind,
    reason: row.reason,
    status: row.status,
    createdAt: row.createdAt,
    handledAt: row.handledAt,
    title: story?.title ?? null,
    /** 보기 전에 사용자가 기록을 지웠거나 캐릭터를 바꿨다 */
    gone: row.status === 'open' && !story && !isDrawn(row),
  });

  /** 그 알림의 지금 모습 — 없으면 404 */
  function answer(c: Context, id: string) {
    const row = find(id);
    if (!row) return errorResponse(c, 404, 'not_found', '알림을 찾을 수 없어요.');
    const story = storyOf(row);
    return c.json({
      report: {
        ...summaryOf(row, story),
        generatedBy: row.generatedBy,
        themeId: row.themeId,
        content: story && {
          title: story.title,
          subtitle: story.subtitle,
          narrative: JSON.parse(story.narrativeJson) as string[],
          shareCardText: story.shareCardText,
        },
        images: isDrawn(row) ? AVATAR_SHEET_ORDER.map((mood) => `/avatars/${row.imageKey}/${mood}@2x.png`) : [],
      },
    });
  }

  admin.get('/', (c) => {
    const status = z.enum(['open', 'closed', 'removed']).default('open').safeParse(c.req.query('status'));
    if (!status.success) return errorResponse(c, 400, 'validation_error', 'status는 open, closed, removed 중 하나예요.');
    const rows = db.select().from(aiReports).where(eq(aiReports.status, status.data)).orderBy(asc(aiReports.createdAt)).all();
    return c.json({ reports: rows.map((row) => summaryOf(row)) });
  });

  admin.get('/:id', (c) => answer(c, c.req.param('id')));

  admin.post('/:id/close', (c) => {
    const row = find(c.req.param('id'));
    if (row?.status === 'open') settle(row, 'closed');
    return answer(c, c.req.param('id'));
  });

  admin.post('/:id/remove', async (c) => {
    const row = find(c.req.param('id'));
    if (row?.status === 'open') {
      if (row.adventureId) await rewriteStory(row.userId, row.adventureId);
      if (row.imageKey) avatar.takeDown(row.userId, row.imageKey);
      settle(row, 'removed');
    }
    return answer(c, c.req.param('id'));
  });

  /** 본 것으로 한다 — 무엇을 알렸는지는 비운다. 내린 이야기만 번호를 남긴다 (백업을 되살리면 다시 내려야 한다) */
  function settle(row: ReportRow, status: 'closed' | 'removed') {
    db.update(aiReports)
      .set({ status, ...(status === 'closed' ? { adventureId: null } : {}), imageKey: null, handledAt: now() })
      .where(and(eq(aiReports.id, row.id), eq(aiReports.status, 'open')))
      .run();
  }

  /** 이야기의 글만 키워드 엔진이 쓴 것으로 바꾸고 광장 카드를 내린다. 경험치·능력치·전리품은 그대로다 */
  async function rewriteStory(userId: string, adventureId: string) {
    const found = db
      .select({ adventure: adventures, entry: entries })
      .from(adventures)
      .innerJoin(entries, eq(entries.id, adventures.entryId))
      .where(eq(adventures.id, adventureId))
      .get();
    if (!found) return;
    const { adventure, entry } = found;
    const moodTags = JSON.parse(entry.moodTagsJson) as string[];
    const activityTags = JSON.parse(entry.activityTagsJson) as string[];
    const themeId = storedThemeId(adventure.themeId);
    const output = await keywordEngine.generate({
      rawText: entry.rawText,
      moodTags,
      activityTags,
      date: entry.date,
      locale: 'ko-KR',
      // 프로필은 보상에만 쓰인다 — 여기서는 글만 가져간다
      profile: { displayName: '', level: 1, className: '', streakDays: 0 },
      theme: themeId,
      stillOverseas: () => false,
      entryKind: storedEntryKind(entry.kind) ?? settleEntryKind(null, entry.rawText, [...moodTags, ...activityTags]).value,
    });
    const story = outputToAdventureResult({ output, theme: getThemeText(themeId), id: adventure.id, entryId: entry.id, date: entry.date });
    db.update(adventures)
      .set({
        title: story.title,
        subtitle: story.subtitle,
        narrativeJson: JSON.stringify(story.narrative),
        shareCardText: story.shareCardText,
        generatedBy: keywordEngine.name,
        updatedAt: now(),
      })
      .where(eq(adventures.id, adventure.id))
      .run();
    unshareAdventure(db, userId, adventure.id, now());
    onDeleted();
  }

  return { user, admin };
}

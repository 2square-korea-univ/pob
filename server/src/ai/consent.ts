import { and, desc, eq } from 'drizzle-orm';
import crypto from 'node:crypto';
import { z } from 'zod';

import {
  AI_CONSENT,
  AI_CONSENT_SCOPES,
  type AiConsentScope,
  type AiConsentState,
  type AiConsentView,
  type AiRecipient,
} from '../../../packages/shared/src/index.js';
import type { DB } from '../db/index.js';
import { aiConsents, entries, plans } from '../db/schema.js';

/**
 * 외부 AI로 보내도 되는지 — 막는 곳은 여기 하나다 (docs/PRIVACY_AND_SAFETY.md 11절).
 *
 * 기록 하나가 여러 곳을 차례로 부르고(Treg → OpenAI, 셀카 → 코트) 그 사이에 사용자가 거둘 수 있다. 그래서 시작할 때 한 번이
 * 아니라 요청을 보내기 바로 앞에서 다시 묻는다 — 셀카는 allows(), 글은 covers(). 답은 늘 DB의 마지막 줄에서 읽는다.
 *
 * 글은 쓸 때의 그 동의로만 나간다. 기록과 계획 이름마다 쓸 때의 동의 id(consent_id)를 적어 두고, 그것이 지금도 마지막 답일
 * 때만 보낸다. 답하기 전이나 거절한 동안 쓴 글은 비어 있어서, 거둔 동의로 쓴 글은 id가 달라서, 다시 동의해도 나가지 않는다.
 */

/** 글과 함께 오는 쓸 때의 동의 id. 없거나 모양이 틀리면 동의 없이 쓴 글이다 — 그 때문에 글을 되돌려 보내지는 않는다 */
export const writtenConsent = z.string().max(60).nullable().catch(null);

/**
 * 이미 있는 기록이 다른 동의를 달고 다시 왔다 — 답을 받지 못한 앱이 그사이 거절하고 다시 보냈다. 기록과 거기서 나온 계획 이름의
 * 동의를 비운다. 앞 요청이 아직 만드는 중이어도 남은 것은 나가지 않는다. 비운 것은 다시 채우지 않는다
 */
export function narrowConsent<T extends Pick<typeof entries.$inferSelect, 'id' | 'consentId'>>(db: DB, entry: T, consent: string | null): T {
  if (entry.consentId === consent) return entry;
  db.update(entries).set({ consentId: null }).where(eq(entries.id, entry.id)).run();
  db.update(plans).set({ consentId: null }).where(eq(plans.sourceEntryId, entry.id)).run();
  return { ...entry, consentId: null };
}

/** 이 프로바이더·결정기가 자료를 보내는 외부 회사. []는 서버 안에서만 돈다. undisclosed는 동의 글에 없는 곳이라 보내지 않는다 */
export type Recipients = readonly AiRecipient[] | 'undisclosed';

/** 동의가 없거나 그사이 거둬 보내지 않았다. kind는 넘김 기록이 읽는다 (llm/index.ts FallbackProvider) */
export class NoConsentError extends Error {
  readonly kind = 'no_consent';
}

export function recipientsOf(parts: readonly { readonly recipients: Recipients }[]): Recipients {
  const all = new Set<AiRecipient>();
  for (const { recipients } of parts) {
    if (recipients === 'undisclosed') return 'undisclosed';
    for (const r of recipients) all.add(r);
  }
  return [...all];
}

/** 이 컴퓨터 안의 주소인지 */
export const isLoopback = (url: string): boolean => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);

/**
 * OPENAI_BASE_URL로 보내면 누가 받는지. 다른 회사의 게이트웨이나 호환 서비스로 바꾸면 동의 글에 없는 곳이라 보내지 않는다.
 * 이 컴퓨터의 주소(시험용 가짜 서버)는 OpenAI로 가는 것과 똑같이 동의를 묻는다
 */
export const openAiRecipients = (baseUrl: string): Recipients =>
  new URL(baseUrl).hostname === 'api.openai.com' || isLoopback(baseUrl) ? ['openai'] : 'undisclosed';

/** 자료가 서버 밖으로 나가지 않는다 — 동의를 묻지 않아도 된다 */
export const staysHome = (part: { readonly recipients: Recipients }): boolean => part.recipients.length === 0;

/** 이 자료를 보낸다고 동의 글이 밝힌 곳뿐인지 */
export const isDisclosed = (scope: AiConsentScope, recipients: Recipients): boolean =>
  recipients !== 'undisclosed' && recipients.every((r) => AI_CONSENT[scope].recipients.includes(r));

export interface AiConsentDeps {
  db: DB;
  clock: () => number;
  /** 이 서버가 그 자료를 보내는 외부 회사 — 없으면 묻지 않고, 동의 글에 없는 곳이 있으면 보내지 않는다 */
  recipients: Record<AiConsentScope, Recipients>;
  /** 나이 때문에 동의와 상관없이 해외 AI로 보내지 않는 계정이면 false */
  ageAllowsOverseas: (userId: string) => boolean;
}

export type ConsentDecision = { ok: true; view: AiConsentView } | { ok: false; reason: 'outdated' | 'unavailable' | 'changed' };

export interface ConsentAnswer {
  scope: AiConsentScope;
  granted: boolean;
  /** 보고 누른 글의 판 */
  version?: string;
  /** 누를 때마다 앱이 새로 정한다. 같은 것이 또 오면 다시 보낸 것이라 아무것도 바꾸지 않는다 */
  id?: string;
  /** 누를 때 보이던 마지막 답의 id, 답한 적이 없었으면 null. 동의에는 꼭 있어야 한다 */
  after?: string | null;
}

export interface AiConsent {
  /** 지금 이 사람의 이 자료를 외부 AI로 보내도 되는지. 보내기 바로 앞마다 부른다 */
  allows(userId: string, scope: AiConsentScope): boolean;
  /** 이 동의(글에 적힌 consent_id)로 쓴 글을 지금 외부 AI로 보내도 되는지. 보내기 바로 앞마다 부른다 */
  covers(userId: string, consentId: string | null): boolean;
  viewOf(userId: string): AiConsentView;
  decide(userId: string, answer: ConsentAnswer): ConsentDecision;
}

export function createAiConsent({ db, clock, recipients, ageAllowsOverseas }: AiConsentDeps): AiConsent {
  /** 이 서버가 그 자료를 외부로 보낼 수 있는지 (사람과 상관없는 것) */
  const open = (scope: AiConsentScope) => recipients[scope].length > 0 && isDisclosed(scope, recipients[scope]);

  const lastAnswer = (userId: string, scope: AiConsentScope) =>
    db
      .select()
      .from(aiConsents)
      .where(and(eq(aiConsents.userId, userId), eq(aiConsents.scope, scope)))
      .orderBy(desc(aiConsents.id))
      .limit(1)
      .get();

  function stateOf(userId: string, scope: AiConsentScope): AiConsentState {
    const last = lastAnswer(userId, scope);
    const canTurnOn = open(scope) && ageAllowsOverseas(userId);
    const agreed = last?.granted === true;
    const current = last?.version === AI_CONSENT[scope].version;
    return {
      granted: canTurnOn && agreed && current,
      ask: canTurnOn && (!last || (agreed && !current)),
      canTurnOn,
      answer: last ? (agreed ? 'agree' : 'refuse') : null,
      answerId: last?.answerId ?? null,
      decidedAt: last?.createdAt ?? null,
    };
  }

  const viewOf = (userId: string) =>
    Object.fromEntries(AI_CONSENT_SCOPES.map((scope) => [scope, stateOf(userId, scope)])) as AiConsentView;

  return {
    allows: (userId, scope) => stateOf(userId, scope).granted,
    covers(userId, consentId) {
      const { granted, answerId } = stateOf(userId, 'record');
      return granted && answerId === consentId;
    },
    viewOf,
    decide(userId, { scope, granted, version, id = crypto.randomUUID(), after }) {
      const again = db.select({ id: aiConsents.id }).from(aiConsents).where(and(eq(aiConsents.userId, userId), eq(aiConsents.answerId, id))).get();
      if (again) return { ok: true, view: viewOf(userId) };
      const now = AI_CONSENT[scope].version;
      if (granted) {
        if (!stateOf(userId, scope).canTurnOn) return { ok: false, reason: 'unavailable' };
        // 옛 글을 보고 누른 동의는 지금 글에 한 동의가 아니다
        if (version !== now) return { ok: false, reason: 'outdated' };
        // 이미 이 글에 동의해 있다. 새 동의로 바꾸면 앞 동의로 써 둔 글이 나가지 못한다
        if (stateOf(userId, scope).granted) return { ok: true, view: viewOf(userId) };
        // 끊긴 줄 알았던 동의가 그 뒤의 거절보다 늦게 닿았거나, 다른 기기에서 거절한 것을 모르고 눌렀다. 거절을 보고 다시
        // 누른 동의는 그 거절의 id를 들고 온다
        if (after !== (lastAnswer(userId, scope)?.answerId ?? null)) return { ok: false, reason: 'changed' };
      }
      // 거절은 언제 닿든 받고, 이미 거절이어도 새 줄을 남긴다 — 그 앞을 보고 누른 동의가 늦게 와도 맞지 않게.
      // 앱이 보여 준 글의 판을 그대로 적는다. 거절도 어느 글을 보고 했는지가 증거다
      db.insert(aiConsents)
        .values({ userId, scope, granted, version: version ?? null, answerId: id, createdAt: new Date(clock()).toISOString() })
        .run();
      return { ok: true, view: viewOf(userId) };
    },
  };
}

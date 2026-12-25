import { and, desc, eq, sql } from 'drizzle-orm';

import {
  AI_CONSENT,
  AI_CONSENT_SCOPES,
  type AiConsentScope,
  type AiConsentState,
  type AiConsentView,
  type AiRecipient,
} from '../../../packages/shared/src/index.js';
import type { DB } from '../db/index.js';
import { aiConsents } from '../db/schema.js';

/**
 * 외부 AI로 보내도 되는지 — 막는 곳은 여기 하나다 (docs/PRIVACY_AND_SAFETY.md 10절).
 *
 * 기록 하나가 여러 곳을 차례로 부르고(Treg → OpenAI, 셀카 → 코트) 그 사이에 사용자가 거둘 수 있다. 그래서 시작할 때 한 번이
 * 아니라 요청을 보내기 바로 앞에서 allows()를 다시 묻는다. 답은 늘 DB의 마지막 줄에서 읽는다.
 */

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

export type ConsentDecision = { ok: true; view: AiConsentView } | { ok: false; reason: 'outdated' | 'unavailable' };

export interface AiConsent {
  /** 지금 이 사람의 이 자료를 외부 AI로 보내도 되는지. 보내기 바로 앞마다 부른다 */
  allows(userId: string, scope: AiConsentScope): boolean;
  viewOf(userId: string): AiConsentView;
  decide(userId: string, answer: { scope: AiConsentScope; granted: boolean; version?: string }): ConsentDecision;
}

/**
 * 거절해 둔 동안 쓴 글과 거기서 나온 계획에 표시(stay_home)를 채운다. 서버가 켜질 때마다 — 동의를 묻기 전 버전으로 되돌려 둔
 * 동안 생긴 것에는 표시가 없어서, 나중에 동의하면 나갈 수 있다. 계획은 앞 버전이 넣은 것(null)만 본다. 여러 번 돌아도 같다.
 * 채운 기록 수를 돌려준다.
 */
export function backfillStayHome(db: DB): number {
  return db.transaction((tx) => {
    const { changes } = tx.run(sql`
      update entries set stay_home = 1 where stay_home = 0 and 0 = (
        select granted from ai_consents
        where user_id = entries.user_id and scope = 'record' and created_at <= entries.created_at
        order by id desc limit 1)`);
    tx.run(sql`update plans set stay_home = 1 where stay_home is null
      and source_entry_id in (select id from entries where stay_home = 1)`);
    // 내일로 옮긴 계획은 원래 계획과 이름, 시각이 같고 하루 뒤다. 옮긴 것을 또 옮겼을 수 있어 더 없을 때까지
    let moved: number;
    do {
      moved = tx.run(sql`update plans set stay_home = 1 where stay_home is null and exists (
        select 1 from plans s where s.user_id = plans.user_id and s.title = plans.title and s.start_min = plans.start_min
          and s.date = date(plans.date, '-1 day') and s.status = 'skipped' and s.stay_home = 1)`).changes;
    } while (moved > 0);
    tx.run(sql`update plans set stay_home = 0 where stay_home is null`);
    return changes;
  });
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
      decidedAt: last?.createdAt ?? null,
    };
  }

  const viewOf = (userId: string) =>
    Object.fromEntries(AI_CONSENT_SCOPES.map((scope) => [scope, stateOf(userId, scope)])) as AiConsentView;

  return {
    allows: (userId, scope) => stateOf(userId, scope).granted,
    viewOf,
    decide(userId, { scope, granted, version }) {
      const now = AI_CONSENT[scope].version;
      if (granted) {
        if (!stateOf(userId, scope).canTurnOn) return { ok: false, reason: 'unavailable' };
        // 옛 글을 보고 누른 동의는 지금 글에 한 동의가 아니다
        if (version !== now) return { ok: false, reason: 'outdated' };
      }
      // 앱이 보여 준 글의 판을 그대로 적는다 — 거절도 어느 글을 보고 했는지가 증거다
      const seen = version ?? null;
      const last = lastAnswer(userId, scope);
      if (last?.granted !== granted || last.version !== seen) {
        db.insert(aiConsents)
          .values({ userId, scope, granted, version: seen, createdAt: new Date(clock()).toISOString() })
          .run();
      }
      return { ok: true, view: viewOf(userId) };
    },
  };
}

import crypto from 'node:crypto';

import { AI_CONSENT, type AiConsentScope } from '../../packages/shared/src/index.js';
import type { Recipients } from '../src/ai/consent.js';
import type { DB } from '../src/db/index.js';
import { aiConsents } from '../src/db/schema.js';
import { TregJevClient } from '../src/llm/jev/client.js';
import type { ProviderName } from '../src/llm/provider.js';

/** 외부로 보내는 데 동의한 사용자의 기록 — 앱 없이 프로바이더·결정기·그림 생성기를 바로 부르는 시험이 넘긴다 */
export const SEND_OK = () => true;

/** 가짜가 밝히는 회사 — 그 이름의 진짜가 밝히는 것과 같다 (jev는 운영처럼 Treg를 거치는 것) */
export const REAL_RECIPIENTS = {
  openai: ['openai'],
  jev: new TregJevClient('').recipients,
  claude: 'undisclosed',
  local: [],
  library: [],
  mock: [],
} satisfies Record<ProviderName | 'jev', Recipients>;

/** agreeToAi로 동의한 사람이 쓴 글에 실리는 동의 (기록 생성·계획 만들기·계획 답 본문의 consent) */
export const AGREED = '00000000-0000-4000-8000-00000000a9ed';

/** PUT /me/ai-consent 본문 — 답한 적 없는 사람이 지금 글에 "동의하고 보내기" */
export const agreement = (scope: AiConsentScope = 'record') => ({ scope, granted: true, version: AI_CONSENT[scope].version, after: null });

/**
 * 이 사람이 지금 글에 동의한 것으로 둔다. 외부로 보내지 않는 서버(mock)에서는 PUT /me/ai-consent가 403이라 표에 바로 넣는다.
 * 그래야 프로바이더를 바꿔 끼우는 시험이 어느 쪽이든 같은 준비로 돈다
 */
export function agreeToAi(db: DB, userId: string, scope: AiConsentScope = 'record') {
  db.insert(aiConsents)
    .values({ userId, ...agreement(scope), answerId: scope === 'record' ? AGREED : crypto.randomUUID(), createdAt: new Date().toISOString() })
    .run();
}

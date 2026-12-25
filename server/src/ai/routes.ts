import type { Hono } from 'hono';
import { z } from 'zod';

import { AI_CONSENT_SCOPES, type AiConsentScope } from '../../../packages/shared/src/index.js';
import { currentUserId } from '../auth.js';
import { errorResponse, parseBody } from '../errors.js';
import type { AiConsent } from './consent.js';

/** 외부 AI로 보내도 되는지 묻고 답하기 (docs/API_SPEC.md "AI로 보내기"). 로그인은 app.ts가 /me/*에 건다 */
export function registerAiConsentRoutes(
  app: Hono<{ Variables: { userId: string } }>,
  { consent, onGranted }: { consent: AiConsent; /** 새로 동의했을 때 — 기다리던 일(코트 그리기)을 시작한다 */ onGranted: (userId: string, scope: AiConsentScope) => void },
) {
  app.get('/me/ai-consent', (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json({ consent: consent.viewOf(currentUserId(c)) });
  });

  app.put('/me/ai-consent', async (c) => {
    const parsed = await parseBody(
      c,
      z.object({
        scope: z.enum(AI_CONSENT_SCOPES),
        granted: z.boolean(),
        version: z.string().max(60).optional(),
        id: z.uuid().optional(),
        after: z.uuid().nullable().optional(),
      }),
    );
    if (!parsed.ok) return parsed.response;
    const userId = currentUserId(c);
    const result = consent.decide(userId, parsed.data);
    if (!result.ok) {
      const view = { consent: consent.viewOf(userId) };
      switch (result.reason) {
        case 'outdated':
          return errorResponse(c, 409, 'consent_outdated', '안내가 바뀌었어요. 다시 읽고 골라 주세요.', view);
        case 'changed':
          return errorResponse(c, 409, 'consent_changed', '그사이 답이 바뀌었어요. 다시 골라 주세요.', view);
        case 'unavailable':
          return errorResponse(c, 403, 'consent_unavailable', '지금은 켤 수 없어요.', view);
      }
    }
    // 다시 온 옛 동의면 그사이 거뒀을 수 있다
    if (parsed.data.granted && result.view[parsed.data.scope].granted) onGranted(userId, parsed.data.scope);
    return c.json({ consent: result.view });
  });
}

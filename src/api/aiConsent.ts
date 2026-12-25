/** 외부 AI로 보내도 되는지 묻고 답하기 (서버 /me/ai-consent, docs/API_SPEC.md "AI로 보내기") */
import { AI_CONSENT, type AiConsentScope, type AiConsentView } from '../../packages/shared/src';
import { request } from './client';

export const aiConsentApi = {
  get() {
    return request<{ consent: AiConsentView }>('/me/ai-consent');
  },
  /**
   * 판은 이 앱이 보여 준 글의 것이다 — 서버의 글이 더 새것이면 409 consent_outdated. after는 보고 누른 마지막 답이고, 동의인데
   * 그사이 다른 답이 있었으면 409 consent_changed
   */
  decide(answer: { scope: AiConsentScope; granted: boolean; id: string; after: string | null }) {
    return request<{ consent: AiConsentView }>('/me/ai-consent', {
      method: 'PUT',
      body: { ...answer, version: AI_CONSENT[answer.scope].version },
    });
  },
};

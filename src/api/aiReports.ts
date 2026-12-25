/**
 * 이상한 AI 결과 알리기 API (서버 POST /me/ai-reports, docs/API_SPEC.md "이상한 결과 알리기").
 * 어느 결과인지와 이유만 보낸다 — 운영자는 서버에 있는 그 결과를 본다.
 */
import type { AiReportReason, AiReportStatus } from '../../packages/shared/src';
import type { AiReportTarget } from '../components/ai/reportTarget';
import { request } from './client';

export const aiReportsApi = {
  /** 같은 결과를 다시 알리면 열려 있는 그 알림이 온다 */
  send(target: AiReportTarget, reason: AiReportReason) {
    const which = target.kind === 'story' ? { kind: target.kind, adventureId: target.adventureId } : { kind: target.kind, key: target.key };
    return request<{ report: { id: string; status: AiReportStatus } }>('/me/ai-reports', {
      method: 'POST',
      body: { ...which, reason },
    });
  },
};

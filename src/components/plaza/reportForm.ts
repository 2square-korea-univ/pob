/**
 * 신고 시트에서 고른 것과 보낸 뒤의 말. 신고와 차단은 따로다 — 신고만, 차단만, 둘 다가 모두 된다.
 * RN에 기대지 않는 모듈이라 서버 검사(server/tests/plazaForm.test.ts)가 바로 부른다.
 */
import { PLAZA_REPORT_CHOICES, type PlazaReportReason, type PlazaReportTarget } from '../../../packages/shared/src';

export interface ReportForm {
  target: PlazaReportTarget;
  /** 비어 있고 block이면 차단만 */
  reason: PlazaReportReason | null;
  /** 이 사람 차단도 하기 */
  block: boolean;
}

export const REPORT_NOTE: Record<PlazaReportTarget, string> = {
  post: '신고한 글은 내 광장에서 바로 사라지고, 운영자가 살펴봐요. 누가 신고했는지는 알리지 않아요.',
  person: '운영자가 살펴봐요. 누가 신고했는지는 알리지 않아요.',
  ad: '신고한 광고는 더 보이지 않고, 운영자가 살펴봐요.',
};

export function reasonsFor(target: PlazaReportTarget): readonly PlazaReportReason[] {
  return PLAZA_REPORT_CHOICES[target];
}

/** 무엇을 신고할지 바꾸기 — 고른 이유가 그쪽 목록에 없으면 비운다 (서버가 받지 않는 이유다) */
export function withTarget(form: ReportForm, target: PlazaReportTarget): ReportForm {
  const keep = form.reason !== null && reasonsFor(target).includes(form.reason);
  return { ...form, target, reason: keep ? form.reason : null };
}

export function reportButtonLabel(form: ReportForm): string {
  if (!form.block) return '신고하기';
  return form.reason ? '신고하고 차단하기' : '차단하기';
}

export const REPORT_RECEIVED = '신고를 받았어요. 운영자가 살펴볼게요.';

/** 신고가 닿은 뒤의 말과 글 화면을 떠날지. 사람만 신고했으면 남는다 — 이어서 차단할 수 있게 */
export function reportDone(target: PlazaReportTarget, block: 'none' | 'done' | 'failed'): { toast: string; leave: boolean } {
  switch (block) {
    case 'done':
      return { toast: '신고하고 차단했어요. 이제 서로의 글이 보이지 않아요.', leave: true };
    case 'failed':
      return { toast: '신고는 받았어요. 차단은 하지 못했어요. 다시 해 주세요.', leave: false };
    case 'none':
      return { toast: REPORT_RECEIVED, leave: target === 'post' };
  }
}

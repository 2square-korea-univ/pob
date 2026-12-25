/**
 * 이상한 AI 결과 알리기 (docs/PRIVACY_AND_SAFETY.md 10절, 계약은 docs/API_SPEC.md "이상한 결과 알리기").
 * 이야기(기록 결과·지난 기록)와 셀카로 그린 캐릭터를 앱 안에서 알린다. 이유 하나만 고르고, 기록 원문은 받지 않는다.
 */

export const AI_REPORT_KINDS = ['story', 'avatar'] as const;
export type AiReportKind = (typeof AI_REPORT_KINDS)[number];

export const AI_REPORT_REASONS = ['offensive', 'sexual', 'hateful', 'diagnosis', 'personal', 'wrong', 'other'] as const;
export type AiReportReason = (typeof AI_REPORT_REASONS)[number];

/** 고르는 말. 그림에는 이야기에만 맞는 이유(아픈 사람처럼 말함·내 하루와 다름)를 그림에 맞는 말로 바꿔 보인다 */
export const AI_REPORT_REASON_TEXT: Readonly<Record<AiReportKind, Readonly<Partial<Record<AiReportReason, string>>>>> = {
  story: {
    offensive: '불쾌하거나 무서워요',
    sexual: '성적이에요',
    hateful: '누군가를 깎아내려요',
    diagnosis: '나를 아픈 사람처럼 말해요',
    personal: '내 정보가 들어갔어요',
    wrong: '내가 한 일과 달라요',
    other: '그 밖에',
  },
  avatar: {
    offensive: '불쾌하거나 무서워요',
    sexual: '성적이에요',
    hateful: '누군가를 깎아내려요',
    wrong: '나와 너무 달라요',
    other: '그 밖에',
  },
};

/** 그 결과에 고를 수 있는 이유 (보이는 차례대로) */
export const aiReportReasonsFor = (kind: AiReportKind): AiReportReason[] =>
  AI_REPORT_REASONS.filter((reason) => AI_REPORT_REASON_TEXT[kind][reason] !== undefined);

/** open: 아직 안 봄 · closed: 봤고 그대로 둠 · removed: 봤고 그 결과를 내림 */
export type AiReportStatus = 'open' | 'closed' | 'removed';

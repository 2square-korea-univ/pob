/**
 * 외부 AI로 보내기 전에 받는 동의 (docs/PRIVACY_AND_SAFETY.md 11절, 계약은 docs/API_SPEC.md "AI로 보내기").
 *
 * 기록과 셀카를 따로 묻는다. 판(version) 하나에 글과 받는 회사가 묶인다 — 회사나 글이 바뀌면 판을 올리고, 옛 판의 동의는
 * 동의가 아니어서 다시 묻는다(시험 server/tests/aiConsentCopy.test.ts가 글과 판을 함께 붙잡는다).
 * 정본은 서버다. 앱은 여기 있는 글로 묻기만 하고, 보낼지는 서버가 보내기 바로 앞에서 정한다 (server/src/ai/consent.ts).
 * 글은 지금 처리방침 "국외로 보내는 것"(src/components/legal/legalDocs.ts)과 어긋나면 안 된다.
 */

export const AI_CONSENT_SCOPES = ['record', 'selfie'] as const;
export type AiConsentScope = (typeof AI_CONSENT_SCOPES)[number];

/** 동의 글에 이름이 있는 외부 AI 회사 */
export type AiRecipient = 'openai' | 'treg' | 'openrouter' | 'typesafe';

export interface AiConsentNotice {
  /** 이 글의 판. 글이나 회사가 바뀌면 올린다 */
  readonly version: string;
  readonly recipients: readonly AiRecipient[];
  readonly title: string;
  readonly rows: readonly {
    /** 받는 회사와 나라 */
    readonly to: string;
    readonly what: string;
    readonly why: string;
    /** 이 회사가 같은 내용을 넘기는 곳 */
    readonly then?: string;
  }[];
  /** 보내지 않으면 */
  readonly without: string;
  readonly agree: string;
  readonly refuse: string;
}

export const AI_CONSENT: Readonly<Record<AiConsentScope, AiConsentNotice>> = {
  record: {
    version: 'record-2026-12-25',
    recipients: ['openai', 'treg', 'openrouter', 'typesafe'],
    title: '쓴 글을 AI 회사에 보내도 될까요?',
    rows: [
      {
        to: 'OpenAI (미국)',
        what: '쓴 글(계획에서 남긴 한 줄도), 지금 테마, 최근 이야기 몇 개',
        why: '모험 이야기를 쓰고 능력치, 전리품, 칭호를 정하는 데',
      },
      {
        to: 'Treg (호주 회사, 서버는 미국)',
        what: '쓴 글(계획에서 남긴 한 줄도), 운동 같은 활동 종류',
        why: '능력치와 어떤 기록인지 정하는 데',
        then: '같은 글과 활동 종류를 OpenRouter와 TypeSafe AI(둘 다 미국)에도 보내요',
      },
    ],
    without: '보내지 않아도 이야기, 능력치, 전리품이 나와요. 이야기는 미리 써 둔 것에서 골라요.',
    agree: '동의하고 보내기',
    refuse: '보내지 않고 기록하기',
  },
  selfie: {
    version: 'selfie-2026-12-25',
    recipients: ['openai'],
    title: '셀카를 AI 회사에 보내도 될까요?',
    rows: [
      {
        to: 'OpenAI (미국)',
        what: '셀카 한 장. 찍은 위치는 지우고 보내요',
        why: '내 캐릭터를 그리는 데',
      },
      {
        // 서버는 셀카 캐릭터가 완성되면 선물을 열기 전에 코트 차림을 미리 그린다 (avatar/routes.ts runSelfie → ensureCoat)
        to: 'OpenAI (미국)',
        what: '다 그린 캐릭터 그림. 완성되면 바로 보내고, 이미 있으면 지금 보내요. 셀카는 빼요',
        why: '레벨업 선물로 받는 겨울 코트 차림을 미리 그리는 데',
      },
    ],
    without: '보내지 않으면 머리와 옷 색을 골라서 만들어요.',
    agree: '동의하고 찍기',
    refuse: '색으로 고르기',
  },
};

/** 언제든 바꿀 수 있는 자리 — 묻는 시트 맨 아래 한 줄 */
export const AI_CONSENT_LATER = '캐릭터 화면 맨 아래 "AI로 보내기"에서 언제든 바꿔요.';

export interface AiConsentState {
  /** 지금 외부로 보내도 된다 */
  granted: boolean;
  /** 보내기 전에 물어야 한다 — 아직 답하지 않았거나 글이 바뀌었다 */
  ask: boolean;
  /** 켤 수 있다. 서버가 외부로 보내지 않거나 나이로 막힌 계정이면 false */
  canTurnOn: boolean;
  /** 마지막 답. 켤 수 없는 동안에도 남아 있는 동의를 거둘 수 있어야 하고, 거절은 어느 때든 거절이다. 답한 적이 없으면 null */
  answer: 'agree' | 'refuse' | null;
  /**
   * 마지막 답의 id, 답한 적이 없으면 null. 두 곳에 실어 보낸다: 다음 동의(이것을 보고 눌렀다, 그사이 답이 바뀌었으면 받지 않는다)와,
   * 동의하고 쓴 글(그 동의가 거둬지면 글도 나가지 않는다)
   */
  answerId: string | null;
  /** 마지막으로 답한 때 (ISO), 답한 적이 없으면 null */
  decidedAt: string | null;
}

/** GET /me/ai-consent */
export type AiConsentView = Record<AiConsentScope, AiConsentState>;

export const isAiConsentScope = (value: unknown): value is AiConsentScope =>
  (AI_CONSENT_SCOPES as readonly unknown[]).includes(value);

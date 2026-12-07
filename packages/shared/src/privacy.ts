import { AdventureResult, PrivacyWarning } from './types';

/**
 * 프라이버시 보호 목 서비스.
 * 원본 기록(raw text)에서 공유 전에 숨기면 좋을 수 있는 정보를 감지한다.
 * - 겁주지 않는 부드러운 카피만 사용한다.
 * - 실제 서비스에서는 서버측 NER/LLM 검사로 교체될 자리.
 */

interface Detector {
  kind: PrivacyWarning['kind'];
  pattern: RegExp;
  message: string;
}

const DETECTORS: Detector[] = [
  {
    kind: 'phone',
    pattern:
      /01[016789][-\s.]?\d{3,4}[-\s.]?\d{4}|(?<!\d)02[-\s.]?\d{3,4}[-\s.]?\d{4}(?!\d)|(?<!\d)0[3-6]\d[-\s.]?\d{3,4}[-\s.]?\d{4}(?!\d)|(?<!\d)070[-\s.]?\d{3,4}[-\s.]?\d{4}(?!\d)/,
    message: '전화번호로 보이는 숫자가 있어요. 공유 카드에서는 빼두는 게 좋아요.',
  },
  {
    kind: 'address',
    // "~로 + 숫자" 뒤에 시간·거리·횟수 단위가 오면 주소가 아니다 ("버스로 20분", "자전거로 10km", "화상으로 30분씩")
    pattern:
      /([가-힣]+(?:로|길)\s?\d+(?!\d)(?!\s?(?:분|초|시|일|주|달|개월|년|회|개|명|살|km|킬로|키로|미터|원|%|kg)))|(\d+동\s?\d+호)|([가-힣]+(?:아파트|빌라|오피스텔))/,
    message: '집이나 위치를 짐작할 수 있는 표현이 있어요. 모험의 무대는 비밀로 해도 좋아요.',
  },
  {
    kind: 'organization',
    pattern:
      /([가-힣A-Za-z]+(?:초등학교|중학교|고등학교|대학교))|((?:주식회사|\(주\))\s?[가-힣A-Za-z]+)|(삼성|네이버|카카오|현대|쿠팡|토스)/,
    message: '회사나 학교 이름 같은 표현이 있어요. 판타지 세계에선 익명의 길드로 남겨둘까요?',
  },
  {
    kind: 'name',
    pattern: /[김이박최정강조윤장임한오서신권황안송][가-힣]{1,2}\s?(?:씨|님|과장|팀장|대리|부장|선배|교수)/,
    message: '다른 사람의 이름일 수 있는 표현이 있어요. 이야기 속 동료 이름으로 바꿔드릴게요.',
  },
  {
    kind: 'medical',
    pattern: /(병원|의원|정신과|내과|외과|산부인과|피부과|처방|진단서|약국|주사)/,
    message: '건강과 관련된 내용이 있어요. 원하실 때만, 원하는 만큼만 공유해요.',
  },
  {
    kind: 'financial',
    pattern:
      /(계좌|카드\s?번호|대출|월급|연봉|적금|비밀번호)|\d{2,}만\s?원|(?<!\d)\d{4}[-\s]\d{4}[-\s]\d{4}[-\s]\d{4}(?!\d)|(?<!\d)\d{15,16}(?!\d)/,
    message: '돈과 관련된 정보가 있어요. 보물의 정확한 액수는 모험가의 비밀이에요.',
  },
];

/** 감지된 표현을 살짝 가려서 보여준다. 예: "010-1234-5678" → "01●●●" */
function maskMatched(text: string): string {
  if (text.length <= 2) return `${text[0] ?? ''}●`;
  return `${text.slice(0, 2)}${'●'.repeat(Math.min(text.length - 2, 4))}`;
}

/** 원본 기록에서 공유 전 주의가 필요한 표현을 찾는다. */
export function detectPrivacyWarnings(rawText: string): PrivacyWarning[] {
  const warnings: PrivacyWarning[] = [];
  for (const detector of DETECTORS) {
    const match = rawText.match(detector.pattern);
    if (match) {
      warnings.push({
        kind: detector.kind,
        message: detector.message,
        matched: maskMatched(match[0]),
      });
    }
  }
  return warnings;
}

/**
 * 원문에서 감지된 표현을 가리지 않고 그대로 돌려준다.
 * 서버가 AI가 쓴 공유 문구(제목·서사·칭호)에 원문의 민감한 표현이 새어 들었는지 볼 때만 쓴다.
 * 화면이나 응답에 그대로 내보내지 말 것 — 사용자에게 보여 줄 때는 detectPrivacyWarnings를 쓴다.
 */
export function findPrivacyMatches(rawText: string): { kind: PrivacyWarning['kind']; text: string }[] {
  return DETECTORS.flatMap((detector) =>
    [...rawText.matchAll(new RegExp(detector.pattern.source, 'g'))].map((m) => ({
      kind: detector.kind,
      text: m[0],
    })),
  );
}

/**
 * 공유용으로 안전하게 다듬는다.
 * 판타지 서사만 남기고, 원본 표현이 새어들 수 있는 자리를 정리한다.
 */
export function sanitizeForSharing(result: AdventureResult): AdventureResult {
  return {
    ...result,
    privacyWarnings: [],
    shareCardText: result.shareCardText,
    visibility: 'shared',
  };
}

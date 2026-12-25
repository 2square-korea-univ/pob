/**
 * 바뀐 약관의 시행일 (POB-30, 닉네임 POB-31도 같은 날). 날짜는 NEW_TERMS_DAY 한곳에만 적는다.
 *
 * 켜졌는지는 서버 시계로만 정한다 — 휴대폰 시계는 틀릴 수 있다.
 *   서버: newTermsAt(clock(), newTermsPostponedTo).inForce   (createApp이 받은 시계와 설정)
 *   앱:   useNewTerms().inForce                              (src/state/Features.tsx, 서버가 1분마다 알려 준다)
 *
 * 운영에 배포된 때부터 꼬박 7일이 지난 뒤의 0시여야 한다(약관 "시행 7일 전에 앱에서 알립니다").
 * 문제가 있으면 서버 설정 NEW_TERMS_POSTPONED_TO로 미룬다. 앞당기지는 못한다.
 * scripts/pwa/legal-pages.mjs가 node로 바로 읽는다 — 다른 파일을 import하지 않는다.
 */
export const NEW_TERMS_DAY = '2027-01-02';

export interface NewTerms {
  /** 시행일 (YYYY-MM-DD, 그날 한국 시각 0시부터) */
  day: string;
  /** 시행됐는지 — 거짓이면 지금 약관 그대로 움직인다 */
  inForce: boolean;
}

/** 서버 시각(ms)과 미룬 날짜(있으면) → 시행일과 시행 여부 */
export function newTermsAt(now: number, postponedTo?: string): NewTerms {
  const day = postponedTo && postponedTo > NEW_TERMS_DAY ? postponedTo : NEW_TERMS_DAY;
  return { day, inForce: now >= Date.parse(`${day}T00:00:00+09:00`) };
}

/** 진짜 있는 날짜인지 (2027-02-30은 아니다) */
export function isDay(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value);
}

/** 서버 답(GET /features의 newTerms) 읽기. 없거나 꼴이 틀리면 아직 시행 전 */
export function readNewTerms(answer: unknown): NewTerms {
  const value = answer && typeof answer === 'object' && 'newTerms' in answer ? (answer.newTerms as Partial<NewTerms> | null) : null;
  if (typeof value?.day !== 'string' || !isDay(value.day)) return { day: NEW_TERMS_DAY, inForce: false };
  return { day: value.day, inForce: value.inForce === true };
}

/** '2027-01-02' → '2027년 1월 2일' */
export function koreanDay(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  return `${year}년 ${month}월 ${date}일`;
}

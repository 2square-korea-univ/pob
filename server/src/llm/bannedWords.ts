/**
 * 금지어 — docs/PRIVACY_AND_SAFETY.md 감정 안전 규칙 + framework 2.7.
 * 테마 묶음 글(server/tests/themePacks.test.ts)과 번역 묶음 이야기(llm/library/check.ts)를 같은 목록으로 본다.
 * 장르 관습(헌터의 등급, 무협의 일류·삼류)이 바로 걸리는 자리라 테마 기획 때도 이 목록을 쓴다.
 */
export const BANNED_WORDS: Readonly<Record<string, readonly string[]>> = {
  진단: ['우울', '무기력증', '번아웃', '불안장애', '공황', '조울', '진단', '정신병', '트라우마'],
  비교·서열: ['등급', 'S급', 'A급', 'B급', 'C급', 'D급', 'E급', 'F급', '일류', '이류', '삼류', '순위', '랭킹', '서열', '꼴찌', '상위', '하위'],
  다침·깎임: ['내상', '부상', '패배', '강등', '사망', '감점', '벌점', '페널티', '패널티', '디버프', '레벨이 낮', '레벨 다운'],
  벌주는_피로: ['게으', '나태', '한심', '무능', '낙오', '실패자', '생산성이 부족', '쓸모없'],
};

/** 금지어를 품었지만 뜻이 다른 낱말. 낱말 경계가 없는 한국어라 글자 맞춤이 잘못 잡는 것만 적는다 */
const OTHER_WORDS = [
  '장부상', // 장부를 올려 두는 상 — "부상"이 아니다
  // 첫 레벨업 선물 이름 (오너가 지은 이름, 2026-12-10). 사람의 서열이 아니라 물건 이름의 장난이라 이 이름 그대로만 둔다 —
  // "SSS급 헌터"처럼 사람에게 붙는 등급은 그대로 걸린다
  'SSS급 아공간 주머니',
];

export interface BannedHit {
  word: string;
  /** BANNED_WORDS의 갈래 (진단, 비교·서열 …) */
  kind: string;
}

/** 글에 든 금지어. 같은 낱말은 한 번만 센다 */
export function bannedWordsIn(text: string): BannedHit[] {
  const cleaned = OTHER_WORDS.reduce((t, w) => t.split(w).join(' '), text);
  return Object.entries(BANNED_WORDS).flatMap(([kind, words]) =>
    words.filter((word) => cleaned.includes(word)).map((word) => ({ word, kind })),
  );
}

/**
 * 번역 묶음(translation library) 항목 — OpenAI가 미리 만들어 둔 판타지 번역 하나.
 * 파일은 server/translations/<테마>/library.jsonl(.gz), 한 줄에 한 항목. 만드는 스크립트는 scripts/translation-library/.
 *
 * 전리품 id와 칭호는 담지 않는다: 전리품은 키워드 엔진이 정하고, 칭호는 칸 체계로 옮길 때 참고만 하게 ref에 둔다.
 * 다른 테마(상태창 hunter·하루강호 murim)도 같은 형식으로 server/translations/<테마>/에 붙인다.
 */
export interface LibraryEntry {
  /** normal-s0001-v01 */
  id: string;
  /** 테마 id. 지금 서버가 쓰는 것은 normal */
  theme: string;
  seedId: string;
  /** 씨앗 기록 원문 (지어낸 기록이라 개인정보가 없다) */
  seed: string;
  /** 씨앗을 만들 때의 분류 (출근·통근, 러닝·걷기 …) */
  category: string;
  /** 씨앗 원문의 키워드 엔진 활동 id (commute, workout …) */
  activities: string[];
  /** 씨앗의 핵심 낱말 (원문에 나온 그대로) */
  keywords: string[];
  title: string;
  narrative: string[];
  /** 현실의 하루를 비춘 한 줄 — 씨앗의 구체적인 내용이 들어 있을 수 있다 */
  subtitle: string;
  shareCardText: string;
  heroTheme: 'rain' | 'sunset' | 'forest' | 'night' | 'dawn';
  /** 참고용. 칭호 칸 체계가 생기면 칸을 고를 때만 본다 */
  ref: { titleBadge: string };
  /** 응답에 실린 생성 모델 */
  model: string;
  /** 생성한 날 (yyyy-mm-dd) */
  generatedOn: string;
}

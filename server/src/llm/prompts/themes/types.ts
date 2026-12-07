import type { ThemeId } from '../../../../../packages/shared/src/index.js';

/**
 * 테마 묶음의 서사 프롬프트 조각 (서버만). 판타지 번역 프롬프트(llm/openai/translationPrompt.ts)는
 * 공통 규칙 뒤에 이 테마 블록을 붙인다 — 공통 규칙이 앞에 있어 테마가 달라도 앞부분 캐시를 같이 쓴다.
 * 테마 블록에는 이것 말고도 그 테마의 전리품 10칸 이름·칭호 12칸 문구(ThemeText)가 자동으로 들어간다.
 */
export interface ThemePrompt {
  id: ThemeId;
  /** 세계 이름. 프롬프트의 "## 세계 (…)" 머리에 들어간다 */
  label: string;
  /** 세계와 분위기, 어휘와 말투. 프롬프트에 그대로 들어간다 */
  world: string;
  /**
   * 장면 재료. 요청마다 서버가 무작위로 둘을 골라 "어울리면 하나만" 쓰라고 준다.
   * 같은 기록이 다시 와도 다른 장면이 나오게 하는 장치라, 기록 내용과 상관없는 것이 섞여 있어야 한다 (30개 안팎).
   */
  props: readonly string[];
  /**
   * 번역 연습: 기록 하나의 뼈대를 이 세계의 사건 여럿으로 옮겨 보고, 그중 하나로 쓴 예.
   * "문장을 따라 하지 말고 뼈대를 옮기는 방식만 보세요" 머리말은 공통 규칙이 붙인다.
   */
  example: string;
}

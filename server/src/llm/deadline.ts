/**
 * AI 답을 기다리는 제한 시간 — OpenAI(글·그림)와 Jev가 함께 쓴다.
 * 서버가 꺼질 때는 남은 제한과 상관없이 끊는다(cutAiWaits). 부른 쪽에는 시간 초과와 같아서, 기다리던 기록이
 * 번역 묶음·키워드 엔진 값으로 끝까지 저장된다. 끊지 않으면 이야기를 기다리던 요청이 반쯤 저장된 채 죽는다.
 */
const waiting = new Set<() => void>();
let cut = false;

/** ms 뒤에 expire를 부른다. 돌려준 함수로 그만둔다 */
export function aiDeadline(ms: number, expire: () => void): () => void {
  const timer = setTimeout(expire, cut ? 0 : ms);
  waiting.add(expire);
  return () => {
    clearTimeout(timer);
    waiting.delete(expire);
  };
}

/** 지금 기다리는 답과 이제부터 부르는 것을 모두 시간 초과로 끝낸다 (index.ts stop) */
export function cutAiWaits(): void {
  cut = true;
  for (const expire of waiting) expire();
}

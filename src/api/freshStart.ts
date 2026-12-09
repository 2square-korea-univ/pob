/**
 * "이 기기에서 새로 시작" 안내 — 다른 기기가 이 계정을 이어 쓰고 있어(token_replaced, 백업으로 옮긴 기기가 대개 이렇다)
 * 세션이 새 익명 계정을 만들기 전에 띄운다. 세션(session.ts)은 askFreshStart()를 기다리고, 화면(FreshStartNotice)이
 * "새로 시작"을 누르면 acceptFreshStart()로 풀린다. React Native에 기대지 않는다 — 서버 시험이 그대로 부른다.
 *
 * 문구는 안전에 닿는 말이라 테마마다 바꾸지 않는다(세 테마가 같은 말). 짧게, 풀어쓰기("~있어요") 없이.
 */

export const FRESH_START_COPY = {
  title: '이 기기에서 새로 시작해요',
  // 한 문장씩 한 줄 — 좁은 화면에서 낱말 가운데가 꺾이지 않게
  lines: ['전 기록을 이 기기에서 찾지 못했어요.', '전 기록은 서버에 그대로 남아요.', '계정 연결이 생기면 되찾아요.'],
  button: '새로 시작',
} as const;

let waiting: (() => void)[] = [];
let listener: ((open: boolean) => void) | null = null;

/** 안내를 띄우고 "새로 시작"을 누를 때까지 기다린다. 화면이 아직 없으면 붙는 대로 띄운다 */
export function askFreshStart(): Promise<void> {
  return new Promise((resolve) => {
    waiting.push(resolve);
    listener?.(true);
  });
}

/** "새로 시작"을 눌렀다 — 기다리던 세션이 새 계정을 만든다 */
export function acceptFreshStart() {
  const done = waiting;
  waiting = [];
  listener?.(false);
  for (const resolve of done) resolve();
}

/** 화면이 안내를 띄울지 듣는다 (하나만). 붙을 때 기다리는 것이 있으면 바로 띄운다 */
export function listenFreshStart(onChange: (open: boolean) => void): () => void {
  listener = onChange;
  if (waiting.length > 0) onChange(true);
  return () => {
    if (listener === onChange) listener = null;
  };
}

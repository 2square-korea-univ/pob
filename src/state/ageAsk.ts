/**
 * 앱 안에서 나이 구간 묻기 — 친구·공유·광장 쓰기·연락을 누른 화면(useRequireAge)이 askAge()를 기다리고, 나이 시트(AgeSheet)가
 * 답한다. 시트는 앱 맨 바깥에 하나 있고, 이미 떠 있는 시트(Modal) 안에서 물을 자리는 그 안에 하나 더 둔다 — iOS는 떠 있는
 * Modal의 형제를 띄우지 못한다. 묻기는 가장 나중에 붙은 시트가 받는다. React Native에 기대지 않는다 — 서버 시험이 그대로 부른다.
 */

type Host = (open: boolean) => void;

let hosts: Host[] = [];
let showing: Host | null = null;
let waiting: ((ok: boolean) => void)[] = [];

function show() {
  if (showing || waiting.length === 0 || hosts.length === 0) return;
  showing = hosts[hosts.length - 1];
  showing(true);
}

/** 시트를 띄우고 답을 기다린다 — 만 14세 이상을 골랐으면 true, 닫았거나 미만이면 false. 시트가 아직 없으면 붙는 대로 띄운다 */
export function askAge(): Promise<boolean> {
  return new Promise((resolve) => {
    waiting.push(resolve);
    show();
  });
}

export function answerAge(ok: boolean) {
  const done = waiting;
  waiting = [];
  const host = showing;
  showing = null;
  host?.(false);
  for (const resolve of done) resolve(ok);
}

/** 시트가 묻기를 듣는다. 묻는 중에 사라지면(만 14세 미만이라 앱을 내림) 고르지 않은 것으로 답한다 */
export function hostAgeAsk(onChange: Host): () => void {
  hosts = [...hosts, onChange];
  show();
  return () => {
    hosts = hosts.filter((host) => host !== onChange);
    if (showing === onChange) answerAge(false);
  };
}

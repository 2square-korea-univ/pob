/**
 * 아직 안 한 일·하기 싫은 마음·미루는 기록 (docs/GAME_SYSTEM.md 23절).
 *
 * 2026-12-10 오너 점검: "일 해야 되는데 너무 귀찮다"가 일을 끝낸 기록처럼 칭호 "마감의 용을 상대한 자"·모습 활기로 나왔다.
 * 키워드 엔진·OpenAI 번역·번역 묶음·모습 계산이 같은 판단을 쓰도록 판단은 여기 한곳에 둔다 (LLM 없이, 원문 낱말로).
 *
 * 글을 마디로 나눠(문장 부호, "-는데·-인데·-지만", "근데·그리고", "-고 ", "-서 ") 안 한 일을 말하는 마디를 찾는다.
 *  - 해야 할 일: 해야 하는데 · 가야 되는데 · 해야지
 *  - 안 한 일·미룸: 안 했다 · 손도 안 댐 · 미뤘다 · 빼먹었다 · 하려다 말았다
 *  - 하기 싫은 마음: 귀찮다 · 하기 싫다 · 의욕이 없다 · 졸려
 *  - 아직 오지 않은 일: 하고 싶다 · 하기로 했다 · 할 예정 · 못 감 · 취소됐다 (지우기만 하고 하기 싫은 마음으로 치지 않는다)
 * 그런 마디는 지운다. "마감인데 손도 안 댐"처럼 "-는데·-인데" 뒤 마디가 앞 마디를 받으면(앞 마디에 한 일 말이 없을 때)
 * 앞 마디도 지운다. "가기 싫었는데 갔다"처럼 뒤 마디가 한 일이면 앞 마디를 되살린다.
 * 남은 글(doneText)만 활동·취미 찾기가 본다 — "마감 끝냈는데 운동은 귀찮아서 안 감"은 업무만 남는다.
 */

export interface RecordIntent {
  /** 안 한 일 마디를 지운 원문. 지울 마디가 없으면 원문 그대로다 */
  doneText: string;
  /** 하기 싫은 마음·해야 할 일·안 한 일·미룸을 말한 마디가 있다 (바람·계획·못 한 일만으로는 아니다) */
  reluctant: boolean;
  /** 남은 마디 중 한 일을 말한 마디가 있다 ("면접 봤다", "일 3시간 함") */
  saidDone: boolean;
}

/** 해야 할 일 — "해야 하는데", "가야 되는데", "봐야 됨", "해야지", "해야겠다" */
const OBLIGATION = /[가-힣]야\s?(?:하|되|돼|됨|함|겠|지|할|될|만)/;
/** 아직 오지 않은 일 — 하고 싶다·하기로 했다·할 예정·못 감·하지 못했다·취소 (하기 싫은 마음은 아니다) */
const NOT_YET =
  /고\s?싶|기로\s?(?:했|함|해)|(?:할|갈|볼|쓸|읽을)\s?(?:예정|계획)|(?:할|갈|볼)까|(?:^|\s)못\s?(?:했|함|하|감|갔|가|봤|봄|읽|썼|씀|나갔|나감|끝냈|끝냄|일어났|일어남|움직)|(?:하|가|보|읽|쓰|끝내|시작하|일어나|움직이|나가)지\s?(?:도\s?)?못|취소/;
/**
 * 안 한 일·미룸 — 안 했다·하지 않았다·손도 안 댐·미뤘다·하려다 말았다.
 * "미루던 치과에 갔다"·"미뤘던 방 청소"는 한 일이고, "진도가 안 나감"은 안 한 일이 아니다
 */
const NOT_DONE =
  /(?:^|\s)안\s?(?:했|함|하|감|갔|가|댐|댔|봤|봄|읽|썼|씀|끝냈|끝냄|일어났|일어남|움직)|(?:하|가|보|읽|쓰|끝내|시작하|일어나|움직이|나가)지\s?(?:도\s?)?(?:않|안)|손(?:도|을|은|조차)?\s?(?:안|못)\s?(?:댐|댔|대|됨)|미뤘(?!던)|미룸|미루(?:고|기|는|$|\s)|빼먹|건너뛰|땡땡이|다(?:가)?\s?말았|그만뒀|려다(?:가)?\s?(?:말|그만|포기)|려고\s?(?:했|함)(?:$|\s)|패스(?:함|했|$|\s)/;
/** "아무것도 안 했다"는 쉰 날이다 (쉼 활동 낱말) — 안 한 일로 치지 않는다 */
const IDLE_REST = /아무\s?것도\s?(?:안|못)\s?(?:했|함|하)/g;
/** 하기 싫은 마음 */
const RELUCTANT =
  /귀찮|귀찬|(?:하|가|일어나|나가|움직이|씻|공부하|일하|운동하|출근하|시작하)기\s?(?:가\s?|도\s?)?싫|다\s?싫|의욕(?:이|도)?\s?(?:없|안)|만사|졸려|졸리|졸림|엄두가?\s?(?:안|못)|손에\s?안\s?잡|집중(?:이)?\s?안\s?(?:돼|됨|되)|딴짓|게으름|게을러|뭉그적/;
/**
 * 한 일을 말하는 끝 — "함", "끝냄"처럼 명사로 끝내는 기록체, "5시간째". 감·옴·봄은 띄어 쓴 것만 ("운동 감", 마감·봄날 말고)
 */
const DONE_NOUN =
  /(?:했음|함|끝냄|마침|다녀옴|나옴|들어옴|먹음|씀)(?=$|[\s.,!?~])|(?:^|\s)(?:감|옴|봄)(?=$|[\s.,!?~])|\d+\s?(?:시간|분)\s?째/;
/** 앞 마디를 받기만 하는 짧은 "했다" — "운동 가기 싫었는데 갔다", "가야 돼서 갔다" */
const BARE_DONE =
  /^\s*(?:(?:결국|그래도|겨우|막상|일단|그냥)\s?)?(?:갔|감|했|함|나갔|나감|다녀왔|다녀옴|해냈|끝냈|끝냄)[가-힣]{0,2}\s*[.!~ㅋㅎ]*\s*$/;

/** 맞서는 이음말 — "해야 하는데", "싫었는데 갔다" */
const CONTRAST = /^(?:는데|은데|인데|지만|\s(?:근데|그런데|하지만|그치만)\s)$/;
/**
 * 앞 마디를 받는 이음말 — 뒤 마디가 안 한 일이면 앞 마디도 안 한 일이다 ("마감인데 손도 안 댐", "할 일이 많은데 하기 싫다").
 * "-는데"는 아니다 — "벼락치기하는데 딴짓"·"출근하는데 귀찮다"는 하고 있는 일이다
 */
const CARRIES = /^(?:은데|인데|\s(?:근데|그런데)\s)$/;
/** 마디 나누기 — 이음말은 가른 자리에 그대로 남는다 */
const SPLIT =
  /(는데|은데|인데|지만|[.!?,;~\n]+|\s(?:근데|그런데|그리고|그래서|하지만|그치만)\s|고\s+(?!싶|있|나서|서|말)|서\s)/;

/** 받침 ㅆ인 글자 — 지난 일("했", "갔", "만났")은 거의 이 글자를 지난다. 있다·하겠다는 뺀다 */
function hasPastSyllable(text: string): boolean {
  for (const ch of text) {
    const code = ch.charCodeAt(0) - 0xac00;
    if (code < 0 || code > 11171) continue;
    if (code % 28 === 20 && ch !== '있' && ch !== '겠') return true;
  }
  return false;
}

/** 이 마디가 한 일을 말하는가 — "끝냈다", "만났어", "일 3시간 함" */
function saysDone(clause: string): boolean {
  return hasPastSyllable(clause) || DONE_NOUN.test(clause);
}

interface Clause {
  text: string;
  /** 이 마디 앞의 이음말 (첫 마디는 '') */
  joint: string;
  /** 해야 할 일·안 한 일·아직 오지 않은 일 — 지울 마디 */
  notDone: boolean;
  /** 하기 싫은 마음·안 한 일·"해야 하는데" (끝에 다짐으로 쓴 "해야지"는 아니다) */
  reluctant: boolean;
  removed: boolean;
}

/** 원문을 마디로 나눠, 안 한 일 마디를 지운 글과 하기 싫은 마음이 있는지를 낸다 */
export function recordIntent(rawText: string): RecordIntent {
  const parts = rawText.split(SPLIT);
  const clauses: Clause[] = [];
  for (let i = 0; i < parts.length; i += 2) {
    const text = parts[i] ?? '';
    const joint = i === 0 ? '' : (parts[i - 1] ?? '');
    const obliged = OBLIGATION.test(text);
    const didnt = NOT_DONE.test(text.replace(IDLE_REST, ' '));
    const notYet = NOT_YET.test(text);
    // "해야 하는데"는 하기 싫은 마음이고, 끝에 붙인 다짐("내일 다시 해야지")은 아니다
    const pressed = obliged && CONTRAST.test(parts[i + 1] ?? '');
    clauses.push({
      text,
      joint,
      notDone: obliged || didnt || notYet,
      reluctant: pressed || didnt || RELUCTANT.test(text),
      removed: obliged || didnt || notYet || RELUCTANT.test(text),
    });
  }
  for (let i = 1; i < clauses.length; i += 1) {
    const prev = clauses[i - 1];
    const cur = clauses[i];
    // "마감인데 손도 안 댐" — 앞 마디에 한 일 말이 없으면 뒤 마디가 받는다
    if (CARRIES.test(cur.joint) && cur.removed && !prev.removed && !saysDone(prev.text)) prev.removed = true;
    // "운동 가기 싫었는데 갔다", "가야 돼서 갔다" — 마음만 그랬고 결국 했다 (안 했다·못 했다고 쓴 마디는 되살리지 않는다)
    const answers = CONTRAST.test(cur.joint) || cur.joint === '서 ';
    if (answers && !cur.removed && prev.removed && BARE_DONE.test(cur.text)) {
      if (!NOT_DONE.test(prev.text) && !NOT_YET.test(prev.text)) prev.removed = false;
    }
  }
  const reluctant = clauses.some((c) => c.reluctant);
  const saidDone = clauses.some((c) => !c.removed && saysDone(c.text));
  if (!clauses.some((c) => c.removed)) return { doneText: rawText, reluctant, saidDone };
  // 지운 마디는 빈칸으로. 이음말("-고 ", "-는데")은 앞 마디의 끝이라 앞 마디가 남을 때만 남긴다 ("뛰고 …" → "뛰고")
  const doneText = clauses
    .map((c, i) => `${i === 0 ? '' : clauses[i - 1].removed ? ' ' : c.joint}${c.removed ? ' ' : c.text}`)
    .join('');
  return { doneText, reluctant, saidDone };
}

/** 안 한 일 마디를 지운 원문 — 활동·취미 찾기가 쓴다 */
export function doneTextOf(rawText: string): string {
  return recordIntent(rawText).doneText;
}

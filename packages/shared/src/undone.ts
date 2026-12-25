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
 *  - 앞으로 할 일·가는 중 (2026-12-10 "스쿼시 치러 갑니다"): 치러 갑니다 · 가는 중 · 할 거야 · 갈 예정 · 하려고 ·
 *    하고 싶다 · 하기로 했다 (planned — 하기 싫은 마음으로 치지 않는다)
 *  - 못 한 일: 못 감 · 취소됐다 (지우기만 한다)
 * 그런 마디는 지운다. "헬스 하러 가서 운동했다"처럼 가는 마디 뒤가 한 일이면 가는 마디를 되살린다. "마감인데 손도 안 댐"처럼 "-는데·-인데" 뒤 마디가 앞 마디를 받으면(앞 마디에 한 일 말이 없을 때)
 * 앞 마디도 지운다. "가기 싫었는데 갔다"처럼 뒤 마디가 한 일이면 앞 마디를 되살린다.
 * 남은 글(doneText)만 활동·취미 찾기가 본다 — "마감 끝냈는데 운동은 귀찮아서 안 감"은 업무만 남는다.
 */

/**
 * 기록 종류 — 한 일인지, 아직 안 한 일인지 (docs/GAME_SYSTEM.md 23절).
 * 결정기(능력치를 정하는 같은 요청의 선택 질문)가 정하고, 확신이 낮거나 못 정하면 원문 규칙(entryKindByRules)이 정한다.
 *  - done: 한 일 (쉼·잠·밥·겪은 마음·조용히 지나간 하루도)
 *  - plan: 할 일·계획 — 가는 중, 할 거다, 하고 싶다
 *  - reluctant: 하기 싫음·미룸 — 안 했다, 미뤘다, 하려다 말았다
 *  - thought: 생각·마음만 — 일어난 일 없이 고민·바람·의견 (규칙은 이 종류를 내지 않는다)
 *  - mixed: 한 일과 안 한 일이 섞임 — 한 일 부분만 보상한다
 */
export const ENTRY_KINDS = ['done', 'plan', 'reluctant', 'thought', 'mixed'] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];

export function isEntryKind(value: unknown): value is EntryKind {
  return typeof value === 'string' && (ENTRY_KINDS as readonly string[]).includes(value);
}

/** 한 일이 없는 종류 — 칭호·숙련도·해낸 일 전리품이 없고, 모습이 이 기록으로 활기로 뛰지 않는다 */
export function isUndoneKind(kind: EntryKind): boolean {
  return kind === 'plan' || kind === 'reluctant' || kind === 'thought';
}

export interface RecordIntent {
  /** 안 한 일 마디를 지운 원문. 지울 마디가 없으면 원문 그대로다 */
  doneText: string;
  /** 하기 싫은 마음·해야 할 일·안 한 일·미룸을 말한 마디가 있다 (바람·계획·못 한 일만으로는 아니다) */
  reluctant: boolean;
  /** 앞으로 할 일·가는 중·하고 싶은 일을 말한 마디가 있다 ("치러 갑니다", "할 거야", "하고 싶다") */
  planned: boolean;
  /** 지운 마디 중 하지 않은 일(해야 할 일·안 한 일·아직 오지 않은 일·앞으로 할 일)이 있다 — 마음만 쓴 마디는 아니다 */
  skipped: boolean;
  /** 남은 마디 중 한 일을 말한 마디가 있다 ("면접 봤다", "일 3시간 함") */
  saidDone: boolean;
}

/** 해야 할 일 — "해야 하는데", "가야 되는데", "봐야 됨", "해야지", "해야겠다" */
const OBLIGATION = /[가-힣]야\s?(?:하|되|돼|됨|함|겠|지|할|될|만(?!\s?했)|대)/;
/** 아직 오지 않은 일 — 못 감·하지 못했다·취소 (하기 싫은 마음은 아니다). "못 봤던 친구 만났다"는 한 일이다 */
const NOT_YET =
  /(?:^|\s)못\s?(?:했|함|하|감|갔|가|봤|봄|읽|썼|씀|나갔|나감|끝냈|끝냄|일어났|일어남|움직|시켰|시킴)(?!(?:었|였)?던)|(?:하|가|보|읽|쓰|끝내|시작하|일어나|움직이|나가)지\s?(?:도\s?)?못(?!\s?했던)|취소(?!표|된\s?줄)/;

/** 받침 ㄹ인 글자 ("할", "갈", "먹을") — 를은 토씨라 뺀다 ("운동을 거의"는 뒤 글자로 거른다) */
const RIEUL_FINAL = Array.from({ length: 399 }, (_, i) => String.fromCharCode(0xac00 + i * 28 + 8))
  .filter((ch) => ch !== '를')
  .join('');
/** 마디 끝 (뒤에 웃음·문장 부호만) — "먹을래", "할게"는 끝에 와야 한다 ("빨래 개기"·"길게 잤다"는 아니다) */
const END = '(?=\\s*(?:$|[.!?~ㅋㅎ]))';
/**
 * 앞으로 할 일·가는 중 — 한 일을 말하지 않은 마디에서만 본다 (saysDone이면 아니다: "할 거 다 했다", "놀러 갔다").
 *  - 치러 갑니다 · 하러 가요 · 보러 간다 · 먹으러 가는 중 ("컬러가 예쁘다"는 아니다)
 *  - 가는 중 · 가는 길 · 헬스장 갑니다 · 스쿼시 가요 · 출발합니다 ("등산 출발. 정상에서 …"는 아니다)
 *  - 할 거야 · 할게 · 먹을래 · 칠까 · 하려고 · 갈 예정 · 볼 계획 ("일 계획 세움"·"실수할까 봐"·"이불 빨래"는 아니다)
 */
const PLANNED = new RegExp(
  [
    '러\\s?(?:가(?=요|는(?!\\s?(?:길에|김에))|자|\\s*(?:$|[.!?~ㅋㅎ]))|갑|간다|간당|갈|와(?=요|\\s*(?:$|[.!?~ㅋㅎ]))|옵|온다|올|나가(?=요|는(?!\\s?(?:길에|김에))|\\s*(?:$|[.!?~ㅋㅎ]))|나갑|나간다|나갈)',
    '(?:가|오|와|나가)는\\s?(?:중(?!에)|길(?!에))',
    `(?:^|\\s)(?:가요|갑니다|간다|가용|가자|갑시다|가즈아|가보자|고고)${END}`,
    '출발(?:합니다|해요|한다)',
    `[${RIEUL_FINAL}]\\s?(?:거(?:야|예|다|임|에요|요|라|니|면|\\s?같)|꺼(?:야|예|임|요)|(?:게|께|(?<!빨\\s?)래)(?:요)?${END})`,
    `[${RIEUL_FINAL}]까(?!지|\\s?(?:봐|봤|싶|말))`,
    '(?:[할갈볼올쓸칠탈살팔놀잘]|[가-힣][을]|만날|먹을|읽을)\\s?(?:예정|계획)',
    '려고(?:요|\\s?(?:해|합|한다|하는|함(?=$|[\\s.!~])))?(?=$|[\\s.!?~])',
  ].join('|'),
);
/** 하고 싶은 일·하기로 한 일 — 지난 말로 써도 아직 안 한 일이다 ("가고 싶었다", "하기로 했다"). "보고 싶던 시리즈"는 아니다 */
const WISHED = /고\s?싶(?!던|었던)|기로\s?(?:했|함|해)/;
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
  /귀찮|귀찬|기\s?시러|(?:하|가|일어나|나가|움직이|씻|공부하|일하|운동하|출근하|시작하)기\s?(?:가\s?|도\s?)?싫|다\s?싫|의욕(?:이|도)?\s?(?:없|안)|만사|졸려|졸리|졸림|엄두가?\s?(?:안|못)|손에\s?안\s?잡|집중(?:이)?\s?안\s?(?:돼|됨|되)|딴짓|게으름|게을러|뭉그적/;
/**
 * 한 일을 말하는 끝 — "함", "끝냄"처럼 명사로 끝내는 기록체, "5시간째". 감·옴·봄은 띄어 쓴 것만 ("운동 감", 마감·봄날 말고)
 */
const DONE_NOUN =
  /(?:했음|함|끝냄|마침|다녀옴|나옴|들어옴|먹음|씀|놓음|둠|받음|읽음|만남|들음|씻음|기다림)(?=$|[\s.,!?~ㅋㅎ])|(?:^|\s)(?:감|옴|봄)(?=$|[\s.,!?~])|\d+\s?(?:시간|분)\s?째/;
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
/**
 * 마디 나누기 — 이음말은 가른 자리에 그대로 남는다. "-서 "는 이음말일 때만 ("보고서·교과서·이력서·독서"는 아니다 —
 * "보고서 손도 안 댐"이 "보고"를 한 일로 남기지 않게). "-더니 "도 가른다 ("커피를 마셨더니 물이 마시고 싶다")
 */
const SPLIT =
  /(는데|은데|인데|지만|더니\s|[.!?,;~\n]+|\s(?:근데|그런데|그리고|그래서|하지만|그치만)\s|고\s+(?!싶|있|나서|서|말)|(?<![고과청약력소독순도])서\s)/;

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
export function saysDone(clause: string): boolean {
  return hasPastSyllable(clause) || DONE_NOUN.test(clause);
}

interface Clause {
  text: string;
  /** 이 마디 앞의 이음말 (첫 마디는 '') */
  joint: string;
  /** 해야 할 일·안 한 일·아직 오지 않은 일·앞으로 할 일 — 지울 마디 */
  notDone: boolean;
  /** 앞으로 할 일·가는 중·하고 싶은 일 */
  planned: boolean;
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
    const planned = !didnt && (WISHED.test(text) || (!saysDone(text) && PLANNED.test(text)));
    // "해야 하는데"는 하기 싫은 마음이고, 끝에 붙인 다짐("내일 다시 해야지")은 아니다
    const pressed = obliged && CONTRAST.test(parts[i + 1] ?? '');
    clauses.push({
      text,
      joint,
      notDone: obliged || didnt || notYet || planned,
      planned,
      reluctant: pressed || didnt || RELUCTANT.test(text),
      removed: obliged || didnt || notYet || planned || RELUCTANT.test(text),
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
    // "헬스 하러 가서 운동했다", "치러 가서 3게임 함" — 가는 마디 뒤에 한 일이 이어진다
    const leadsOn = cur.joint === '서 ' || /^고\s+$/.test(cur.joint);
    if (leadsOn && prev.planned && !prev.reluctant && !cur.removed && saysDone(cur.text)) {
      prev.removed = false;
      prev.planned = false;
      prev.notDone = false;
    }
  }
  const reluctant = clauses.some((c) => c.reluctant);
  const planned = clauses.some((c) => c.planned && c.removed);
  const skipped = clauses.some((c) => c.notDone && c.removed);
  const saidDone = clauses.some((c) => !c.removed && saysDone(c.text));
  if (!clauses.some((c) => c.removed)) return { doneText: rawText, reluctant, planned, skipped, saidDone };
  // 지운 마디는 빈칸으로. 이음말("-고 ", "-는데")은 앞 마디의 끝이라 앞 마디가 남을 때만 남긴다 ("뛰고 …" → "뛰고")
  const doneText = clauses
    .map((c, i) => `${i === 0 ? '' : clauses[i - 1].removed ? ' ' : c.joint}${c.removed ? ' ' : c.text}`)
    .join('');
  return { doneText, reluctant, planned, skipped, saidDone };
}

/** 안 한 일 마디를 지운 원문 — 활동·취미 찾기가 쓴다 */
export function doneTextOf(rawText: string): string {
  return recordIntent(rawText).doneText;
}

/**
 * 한 일로 셀 글 — 결정기가 한 일이 없는 종류(plan·reluctant·thought)로 정한 기록은 빈 글이다
 * ("스쿼시 치러 갑니다"의 스쿼시는 운동·취미가 아니다). 정한 종류가 없거나 한 일이면 doneTextOf
 */
export function deedTextOf(rawText: string, kind?: EntryKind): string {
  return kind && isUndoneKind(kind) ? '' : doneTextOf(rawText);
}

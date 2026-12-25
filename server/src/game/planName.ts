/**
 * 계획 이름이 기록에 "내가 한 일"로 적혔는지 (docs/GAME_SYSTEM.md 20절). 서버 안에서 글자로만 본다.
 *
 * 틀리게 이으면 하지 않은 계획이 닫히고 그 기록을 지워야만 다시 열린다. 못 이으면 계획 탭이 한 번 물을 뿐이다. 그래서 막을 말을
 * 늘어놓지 않고, 받을 문장 모양 하나만 둔다 — 문장 전체가 [때·함께한 사람·곳·잰 것] 이름 [잰 것] "했다"일 때.
 * 앞에 다른 말이 오거나("동생이 방 청소했다") "했다"에서 끝나지 않으면("러닝했다 치고") 받지 않는다. "했는데·했지만·했고"만 뒤가 이어져도 된다.
 */

const RETURNED = '갔다 ?왔|다녀 ?왔';
const COMPLETED = '끝냈|마쳤|완료 ?했';
const OVER = '끝났';
/**
 * "헬스장 갔다"는 도착했다는 말일 뿐이라 뒤에 못 했다는 말이 흔하다("문 닫았다"). 기록이 거기서 끝날 때만 한 일로 본다
 */
const WENT = '갔';

/** 할 말 → 그 일을 마쳤다는 말 ("치과 가기" ← "치과 다녀왔다") */
const DONE_BY_VERB: Readonly<Record<string, readonly string[]>> = {
  하: ['했', '하고 ?왔', '뛰었', '달렸'],
  가: [WENT, RETURNED, '했'],
  보: ['봤', '보고 ?왔'],
  치: ['쳤', '치고 ?왔', '했'],
  타: ['탔', '타고 ?왔'],
  사: ['샀', '사 ?왔'],
  먹: ['먹었'],
  읽: ['읽었'],
  쓰: ['썼'],
  만나: ['만났'],
};
/** 이름에 할 말이 없을 때 ("스쿼시", "병원"). "축구 봤다", "책 샀다"처럼 다른 일일 수 있는 말은 이름의 끝을 보고만 받는다 */
const BARE_DONE = [WENT, RETURNED, '했', '하고 ?왔', '쳤', '치고 ?왔', '탔', '타고 ?왔', '뛰었', '달렸', OVER];
const DONE_BY_NOUN: readonly (readonly [RegExp, readonly string[]])[] = [
  [/(?:영화|시험|면접)$/, [WENT, RETURNED, '봤', '보고 ?왔', OVER]],
  [/(?:공연|전시|장)$/, [WENT, RETURNED, '봤', '보고 ?왔']], // "전시 끝났다"는 못 봤다는 말일 수 있다
  [/(?:신청|예매|예약|접수)$/, ['했']],
  [/(?:아침|점심|저녁|밥|식사)$/, ['했', '먹었', OVER]],
  [/약속$/, [WENT, RETURNED]], // "약속했다"는 약속을 잡은 것이다
];

const LEADING_WHEN = /^(?:(?:오늘|내일|모레|이따가?|아침|점심|저녁|밤|새벽|오전|오후)(?:에|엔)? )+/;
const TRAILING_INTENT = new RegExp(
  '(?:을|를|에)? ?(?:' +
    '(하|가|보|치|타|사|먹|읽|쓰|만나)기' +
    '|(하|치|타|보|사|먹|만나)러 ?(?:가기|갑니다|가요|가는 ?중|갈 ?(?:거야?|게|예정))' +
    '|(할) ?(?:거야?|게|것|예정)|(갈) ?(?:거야?|게|예정)|(가)(?:요|는 ?중)|(갑)니다' +
    ')$',
);
const VERB_OF: Readonly<Record<string, string>> = { 할: '하', 갈: '가', 갑: '가' };

const AMOUNT = '\\d+(?:\\.\\d+)? ?(?:km|킬로|시간 ?반|시간|분|보|번|회|세트|게임|판|장|쪽|페이지)(?: ?(?:정도|쯤|동안))?';
const TRAILING_AMOUNT = new RegExp(` ?${AMOUNT}$`, 'i');

/** 이름 앞에 와도 되는 말 — 오늘 내가 했다는 뜻이 바뀌지 않는 것만. 다섯 마디까지 */
const BEFORE = new RegExp(
  '(?:(?:오늘(?:은|도)?|(?:아침|점심|점심시간|저녁|밤|새벽|오전|오후|낮)(?:에|엔|에는)?|방금|아까|드디어|결국|겨우|혼자|같이|또|다시|오랜만에|처음으로' +
  '|퇴근(?:하고| ?후에?|길에)|[가-힣]{1,8}(?:랑|와|과|에서)' +
    `) |${AMOUNT} ?)`,
  'iy',
);
const MAX_BEFORE = 5;
/** 다 한 말의 끝 — 문장이 거기서 끝난다. "갔는데·왔는데" 뒤에는 못 했다는 말이 흔해서("헬스장 갔는데 문 닫았다") 받지 않는다 */
const END = '(?=[^\\p{L}\\p{N}]*$)';
const ENDED = `(?:(?:다|당|어|어요|음|습니다|네|네요|지)${END}|(?<![갔왔])(?:는데|지만|고)(?=[ ,]|$))`;
const NOUN_ENDED = `(?:함|끝|완료|(?:갔다|다녀|하고|치고|타고|보고) ?옴)${END}`;

/**
 * 이 말이 원문 어디에든 있으면 잇지 않는다 — 지난 일, 가려다 못 한 일, 남의 일이 섞여 있어 어느 문장의 일인지 글자로는 모른다.
 * 안 한 일을 지운 글(deedTextOf)에서는 이 말까지 지워질 수 있어 원문에서 찾는다
 */
const UNSURE =
  /어제|어저께|어젯|엊|그저께|그제|지난|저번|며칠|주말|요일|욜|전날|작년|예전|옛날|꿈|못 ?(?:하|했|함|가|갔|감|치|쳤|침|타|탔|탐|보|봤|봄|뛰|뜀|먹|읽|쓰|썼|씀|만|받|들어)|취소|포기|허탕|헛걸음|말았|그냥 ?(?:왔|나왔|나옴|돌아|집)|(?<!(?:집|숙소)(?:에|으로) ?)돌아[왔옴]|휴[진관]|휴무(?:였|이었|더라|네)|문 ?(?:닫(?!고)|안 ?열)|줄이? ?길|다더니|다면서|미루더니|(?:싫어|귀찮아|졸려)[하했]/;

/** 이름 바로 뒤에 와야 하는 말. last는 기록의 마지막 문장에서만 쓴다 (WENT) */
interface Tail {
  readonly any: RegExp;
  readonly last: RegExp;
}
/** 정규식을 만드는 일이 비싸서 계획마다 만들지 않고 할 말마다 한 번만 만든다 */
function tailOf(done: readonly string[]): Tail {
  const after = (words: readonly string[]) =>
    new RegExp(
      `(?:장|학원)?(?:을|를|에|도|까지|에서)? ?(?:${AMOUNT} ?){0,3}(?:(?:다|잘|열심히) )?(?:(?:${words.join('|')}|${COMPLETED})${ENDED}|${NOUN_ENDED})`,
      'iuy',
    );
  return { any: after(done.filter((word) => word !== WENT)), last: after(done) };
}
const BARE_TAIL = tailOf(BARE_DONE);
const TAIL_BY_NOUN = DONE_BY_NOUN.map(([noun, done]) => [noun, tailOf(done)] as const);
const TAIL_BY_VERB: Readonly<Record<string, Tail>> = Object.fromEntries(
  Object.entries(DONE_BY_VERB).map(([verb, done]) => [verb, tailOf(done)]),
);
/** "러닝 5km" — 잰 것만 적은 기록은 그것이 기록 전체일 때만 */
const ONLY_AMOUNT = new RegExp(` ?(?:${AMOUNT} ?){1,3}[^\\p{L}\\p{N}?]*$`, 'iuy');

const matchesAt = (pattern: RegExp, text: string, at: number) => {
  pattern.lastIndex = at;
  return pattern.test(text);
};

const squeeze = (text: string) => text.normalize('NFC').toLowerCase().replace(/[^\S\n]+/g, ' ').trim();
/** 기록을 견줄 모양으로 — ㅋㅋ·ㅠㅠ는 뺀다 */
const tidy = (text: string) => squeeze(text.replace(/[ㄱ-ㅎㅏ-ㅣ]+/g, ' '));
const withoutEndMarks = (text: string) => text.replace(/(?<![^\p{L}\p{N}])[^\p{L}\p{N}]+$/u, '');

/** 문장과, 그 문장에서 이름이 시작할 수 있는 자리들 */
interface Sentence {
  readonly text: string;
  readonly starts: readonly number[];
}
function sentenceOf(text: string): Sentence {
  const starts = [0];
  while (starts.length <= MAX_BEFORE && matchesAt(BEFORE, text, starts[starts.length - 1])) starts.push(BEFORE.lastIndex);
  return { text, starts };
}

/** at에서 이름이 끝나는 자리, 이름이 아니면 -1. 글자 사이 빈칸 하나는 띄어쓰기 차이로 본다 ("방 청소" ↔ "방청소") */
function endOfName(text: string, at: number, name: string): number {
  let end = at;
  for (const letter of name) {
    if (end > at && text[end] === ' ') end += 1;
    if (!text.startsWith(letter, end)) return -1;
    end += letter.length;
  }
  return end;
}

const saysDone = ({ text, starts }: Sentence, name: string, after: RegExp) =>
  starts.some((at) => {
    const end = endOfName(text, at, name);
    return end >= 0 && matchesAt(after, text, end);
  });

/** doneText는 안 한 일을 지운 원문 (deedTextOf). 여러 이름을 한 기록과 견주므로 기록은 한 번만 다듬는다 */
export function planNameMatcher(rawText: string, doneText: string): (title: string) => boolean {
  if (UNSURE.test(rawText.normalize('NFC'))) return () => false;
  const whole = tidy(doneText);
  const record = sentenceOf(whole);
  const texts = whole
    .split(/(?<=[?])|[.!~…\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  // 안 한 일을 지운 뒤의 끝이 아니라 원문의 끝이어야 마지막 문장이다 ("러닝 갔다. 비 와서 못 함")
  const last = texts.at(-1);
  const endsRecord = last !== undefined && withoutEndMarks(tidy(rawText)).endsWith(withoutEndMarks(last));
  const sentences = texts
    .map((text, i) => ({ ...sentenceOf(text), last: endsRecord && i === texts.length - 1 }))
    .filter(({ text }) => !text.endsWith('?'));
  return (title) => {
    let name = squeeze(title).replace(/[.!~\s]+$/, '');
    const intent = TRAILING_INTENT.exec(name);
    if (intent) name = name.slice(0, intent.index);
    name = name.replace(TRAILING_AMOUNT, '').replace(LEADING_WHEN, '').replace(/[^\p{L}\p{N}]/gu, '');
    if (name === '') return false;
    const verb = intent?.slice(1).find(Boolean);
    const done = verb
      ? TAIL_BY_VERB[VERB_OF[verb] ?? verb]
      : (TAIL_BY_NOUN.find(([noun]) => noun.test(name))?.[1] ?? BARE_TAIL);
    return sentences.some((s) => saysDone(s, name, s.last ? done.last : done.any)) || saysDone(record, name, ONLY_AMOUNT);
  };
}

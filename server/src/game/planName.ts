/**
 * 계획 이름이 기록에 "내가 한 일"로 적혔는지 (docs/GAME_SYSTEM.md 20절). 서버 안에서 글자로만 본다.
 *
 * 틀리게 이으면 하지 않은 계획이 닫히고 그 기록을 지워야만 다시 열린다. 못 이으면 계획 탭이 한 번 물을 뿐이다. 그래서 막을 말을
 * 늘어놓지 않고, 받을 문장 모양 하나만 둔다 — 문장이 [때·함께한 사람·곳] 이름 [잰 것] "했다"로 이루어질 때.
 * 앞에 다른 말이 오면("동생이 방 청소했다", "어제 러닝했다") 받지 않는다.
 */

/** 할 말 → 그 일을 마쳤다는 말 ("치과 가기" ← "치과 다녀왔다") */
const DONE_BY_VERB: Readonly<Record<string, string>> = {
  하: '했|하고 ?왔',
  가: '갔|갔다 ?왔|다녀 ?왔|했',
  보: '봤|보고 ?왔',
  치: '쳤|치고 ?왔|했',
  타: '탔|타고 ?왔',
  사: '샀|사 ?왔',
  먹: '먹었',
  읽: '읽었',
  쓰: '썼',
  만나: '만났',
};
/** 이름에 할 말이 없을 때 ("스쿼시", "병원") */
const ANY_DONE = Object.values(DONE_BY_VERB).join('|');
const FINISHED = '끝냈|끝났|마쳤|완료 ?했';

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
  '(?:오늘(?:은|도)?|(?:아침|점심|점심시간|저녁|밤|새벽|오전|오후|낮)(?:에|엔|에는)?|방금|아까|드디어|결국|겨우|혼자|같이|또|다시|오랜만에|처음으로' +
  '|퇴근(?:하고| ?후에?|길에)|[가-힣]{1,8}(?:랑|와|과|에서)) ',
  'y',
);
const MAX_BEFORE = 5;
/** 다 한 말의 끝. 물음·옮긴 말·가정("했냐고", "했다고", "했더라면")은 여기 없어서 걸러진다 */
const ENDED = '(?:(?:다|당|어|어요|음|습니다|네|네요|지)(?![\\p{L}\\p{N}])(?! (?:말|좋))|(?:는데|지만|고)(?=[ ,]))';
const NOUN_ENDED = '(?:함|끝|완료|(?:갔다|다녀|하고|치고|타고|보고) ?옴)(?![\\p{L}\\p{N}])';

/** 지난 일을 적은 기록 — 어느 문장이 언제 일인지 모르니 잇지 않는다 */
const ANOTHER_DAY = /어제|어젯|그저께|그제|지난|저번|며칠|주말에/;

/** 이름 바로 뒤에 와야 하는 말. 정규식을 만드는 일이 비싸서 계획마다 만들지 않고 할 말마다 한 번만 만든다 */
const tail = (done: string) =>
  new RegExp(
    `(?:장|학원)?(?:을|를|에|도|까지|에서)? ?(?:${AMOUNT} ?){0,3}(?:(?:${done}|${FINISHED})${ENDED}|${NOUN_ENDED})`,
    'iuy',
  );
const ANY_TAIL = tail(ANY_DONE);
const TAIL_BY_VERB: Readonly<Record<string, RegExp>> = Object.fromEntries(
  Object.entries(DONE_BY_VERB).map(([verb, done]) => [verb, tail(done)]),
);
/** "러닝 5km" — 잰 것만 적은 기록은 그것이 기록 전체일 때만 */
const ONLY_AMOUNT = new RegExp(` ?(?:${AMOUNT} ?){1,3}[^\\p{L}\\p{N}?]*$`, 'iuy');

const matchesAt = (pattern: RegExp, text: string, at: number) => {
  pattern.lastIndex = at;
  return pattern.test(text);
};

const squeeze = (text: string) => text.normalize('NFC').toLowerCase().replace(/[^\S\n]+/g, ' ').trim();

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
export function planNameMatcher(doneText: string): (title: string) => boolean {
  if (ANOTHER_DAY.test(doneText)) return () => false;
  const whole = squeeze(doneText.replace(/[ㄱ-ㅎㅏ-ㅣ]+/g, ' '));
  const record = sentenceOf(whole);
  const sentences = whole
    .split(/(?<=[?])|[.!~…\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !s.endsWith('?'))
    .map(sentenceOf);
  return (title) => {
    let name = squeeze(title).replace(/[.!~\s]+$/, '');
    const intent = TRAILING_INTENT.exec(name);
    if (intent) name = name.slice(0, intent.index);
    name = name.replace(TRAILING_AMOUNT, '').replace(LEADING_WHEN, '').replace(/[^\p{L}\p{N}]/gu, '');
    if (name === '') return false;
    const verb = intent?.slice(1).find(Boolean);
    const done = verb ? TAIL_BY_VERB[VERB_OF[verb] ?? verb] : ANY_TAIL;
    return sentences.some((s) => saysDone(s, name, done)) || saysDone(record, name, ONLY_AMOUNT);
  };
}

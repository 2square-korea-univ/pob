import type { QuestSignal } from './quests';
import type { LootSlot } from './themes/slots';
import type { StatKey } from './types';
import { deedTextOf, type EntryKind } from './undone';

/**
 * 취미 사전 — 숙련도(skills.ts)와 광장 취미 태그(plaza.ts)가 같은 어휘를 쓴다 (docs/GAME_SYSTEM.md 21절).
 * 기록 한 줄에서 취미를 찾는 것은 이 표와 규칙뿐이다. LLM 없이 돌고, 서버와 앱(오프라인 어림)이 같은 함수를 부른다.
 *
 * id는 저장 키다(기록의 숙련 경험치, 광장 글·광고·관심 취미). 이름을 바꿔도 id는 바꾸거나 지우지 않는다.
 * 이름은 모든 테마가 같다 — 테마가 바꾸는 것은 "숙련도"라는 부르는 말뿐이다.
 */

export interface Hobby {
  id: string;
  name: string;
  /** 이 취미라고 바로 아는 말. 비슷한 말을 묶는다 ("조깅", "마라톤" → 러닝) */
  words: RegExp;
  /**
   * 다른 일에도 쓰이는 말 — 원문에 notWith가 없을 때만 이 취미로 본다.
   * "버스 타려고 뛰었다"의 '뛰었'은 러닝이 아니고, "3km 걸었다"의 'km'도 러닝이 아니다.
   */
  loose?: readonly { words: RegExp; notWith: RegExp }[];
  /** 사진 없는 광장 글의 그림 칸 */
  art: LootSlot;
  /** 이 취미 기록이 떨어뜨리는 전리품 칸 (lootRoll.ts) */
  loot: LootSlot;
  /** 숙련도 줄의 점 색 — 이 취미가 주로 기르는 능력치 (보상 계산에는 쓰지 않는다) */
  stat: StatKey;
  /** 넓히기 퀘스트의 바탕 신호. 없으면 넓히기와 잇지 않는다 (악기·그림처럼 함께 하는 칸이 아직 없는 취미) */
  signal: QuestSignal | null;
}

/** 무언가를 잡으려고 뛴 것 — 러닝이 아니다 */
const CATCHING =
  /타려고|잡으려고|놓칠|놓쳐서|늦어서|늦을까|지각|출근길|퇴근길|등굣길|하굣길|심장이|가슴이|(?:버스|지하철|기차|열차|택시|셔틀|신호)\s?(?:을|를|타|잡|놓)|운전|드라이브|차로|자동차|고속도로/;
/** 다른 탈것·걷기와 함께 적은 거리 — km가 러닝 거리가 아니다 */
const OTHER_DISTANCE = /걸었|걸어|걷기|산책|등산|자전거|라이딩|따릉이|운전|드라이브|수영|차로|타고/;
/** 출퇴근·등하교로 걸은 것 — 취미 걷기가 아니다 */
const COMMUTE_WALK = /(?:걸어서|걸어)\s?(?:출근|퇴근|등교|하교|회사|학교)|출근길|퇴근길|등굣길|하굣길|(?:회사|학교|역|정류장)까지\s?걸/;
/** 공부 말 — 외국어 이름만으로는 공부인지 알 수 없다 ("일본어 메뉴판") */
const STUDY_AFTER = '(?:\\s?(?:공부|회화|수업|단어|학원|스터디|과외|숙제|연습|문법|듣기|말하기|시험))';

export const HOBBIES = [
  {
    id: 'running',
    name: '러닝',
    words: /러닝|런닝|달리기|조깅|마라톤|런데이/,
    loose: [
      { words: /뛰었|뛰고|뛰어서|뛴다|달렸|달림/, notWith: CATCHING },
      { words: /\d+(?:\.\d+)?\s*(?:km|킬로)/i, notWith: OTHER_DISTANCE },
    ],
    art: 'workout',
    loot: 'workout',
    stat: 'health',
    signal: 'move',
  },
  {
    id: 'walking',
    name: '걷기·등산',
    words: /산책|걷기|둘레길|등산|트레킹|하이킹|만\s?보|산에\s?(?:올|갔|다녀)|정상(?:에|까지)\s?(?:올|찍)/,
    loose: [{ words: /걸었|걸어서|걸음/, notWith: COMMUTE_WALK }],
    art: 'workout',
    loot: 'workout',
    stat: 'health',
    signal: 'move',
  },
  { id: 'cycling', name: '자전거', words: /자전거|라이딩|따릉이|로드\s?바이크|MTB/i, art: 'workout', loot: 'workout', stat: 'health', signal: 'move' },
  { id: 'swimming', name: '수영', words: /수영|자유형|배영|평영|접영|아쿠아로빅/, art: 'workout', loot: 'workout', stat: 'health', signal: 'move' },
  {
    id: 'fitness',
    name: '헬스',
    words:
      /헬스|웨이트|스쿼트|데드\s?리프트|벤치\s?프레스|덤벨|바벨|근력\s?운동|(?:하체|상체|등|가슴|어깨|팔)\s?운동|하체\s?(?:조|털|날)|(?:PT|피티)\s?(?:받|수업)|오운완|크로스핏|홈트|플랭크|버피|맨몸\s?운동/i,
    art: 'workout',
    loot: 'workout',
    stat: 'health',
    signal: 'move',
  },
  { id: 'yoga', name: '요가·필라테스', words: /요가|필라테스|필테|스트레칭|폼롤러/, art: 'rest', loot: 'workout', stat: 'recovery', signal: 'move' },
  { id: 'climbing', name: '클라이밍', words: /클라이밍|볼더링|암벽/, art: 'workout', loot: 'workout', stat: 'health', signal: 'move' },
  { id: 'racket', name: '라켓 운동', words: /배드민턴|테니스|탁구|스쿼시|피클볼/, art: 'workout', loot: 'workout', stat: 'health', signal: 'move' },
  {
    id: 'dance',
    name: '춤',
    words: /댄스|춤\s?(?:연습|배우|수업|췄)|발레|스윙\s?댄스|린디합|살사|줌바/,
    art: 'workout',
    loot: 'workout',
    stat: 'health',
    signal: 'move',
  },
  {
    id: 'guitar',
    name: '통기타',
    words: /통기타|기타\s?(?:\d+\s?(?:분|시간)\s?)?(?:연습|치|쳤|레슨|줄|코드|수업)|기타를\s?(?:치|쳤|연습)|우쿨렐레|일렉\s?기타|베이스\s?기타|핑거\s?스타일/,
    art: 'rest',
    loot: 'make',
    stat: 'emotion',
    signal: null,
  },
  { id: 'piano', name: '피아노', words: /피아노|건반|체르니|바이엘/, art: 'rest', loot: 'make', stat: 'emotion', signal: null },
  { id: 'singing', name: '노래', words: /노래\s?(?:연습|레슨|수업)|보컬|합창|노래방|코노/, art: 'friend', loot: 'make', stat: 'emotion', signal: null },
  {
    id: 'drawing',
    name: '그림',
    words: /그림\s?(?:그|연습|수업|공부)|그림을\s?그|그렸|드로잉|스케치|수채화|유화|크로키|일러스트|캘리그라피|색칠/,
    art: 'done',
    loot: 'make',
    stat: 'emotion',
    signal: null,
  },
  {
    id: 'photo',
    name: '사진',
    words: /출사|필름\s?카메라|카메라\s?(?:들고|메고)|사진\s?(?:찍으러|연습|수업|공부|보정|동호회|산책)|풍경\s?사진/,
    art: 'done',
    loot: 'make',
    stat: 'emotion',
    signal: null,
  },
  {
    id: 'cooking',
    name: '요리',
    words:
      /요리(?!\s?(?:집|점|를?\s?(?:먹|시켜|사)))|레시피|만들어\s?먹|해\s?먹|베이킹|(?:빵|쿠키|케이크|머핀)\s?(?:굽|구웠|만들)|반찬\s?(?:만들|했)|김치\s?(?:담|만들)|도시락\s?(?:쌌|싸)|(?:찌개|국|카레|파스타|스튜|수프|볶음밥|떡볶이|김밥|잡채|전골)\s?(?:을|를)?\s?(?:(?:직접|처음(?:으로)?|혼자|오랜만에)\s?)?(?:끓였|끓여|끓임|만들|만듦|볶았|쌌|말았)/,
    art: 'meal',
    loot: 'meal',
    stat: 'recovery',
    signal: 'meal',
  },
  {
    id: 'coffee',
    name: '커피',
    words: /핸드\s?드립|원두|커피\s?(?:내리|내려|공부|수업)|카페\s?투어|라떼\s?아트|드립\s?커피/,
    art: 'cafe',
    loot: 'cafe',
    stat: 'emotion',
    signal: 'cafe',
  },
  {
    id: 'reading',
    name: '독서',
    words: /독서|책\s?(?:을\s?)?(?:읽|봤|봄|한\s?권|몇\s?장)|북클럽|완독|소설\s?(?:을\s?)?(?:읽|봤)|에세이\s?(?:를\s?)?읽|전자책|오디오북/,
    art: 'study',
    loot: 'study',
    stat: 'intellect',
    signal: 'study',
  },
  {
    id: 'english',
    name: '영어 회화',
    words: new RegExp(
      `영어${STUDY_AFTER}|영어\\s?(?:원서|일기|쉐도잉|과외|숙제)|회화\\s?(?:공부|수업|연습|스터디)|전화\\s?영어|화상\\s?영어|토익|토플|오픽|아이엘츠|IELTS|TOEIC|TOEFL|OPIc|쉐도잉`,
      'i',
    ),
    art: 'study',
    loot: 'study',
    stat: 'intellect',
    signal: 'study',
  },
  {
    id: 'language',
    name: '외국어',
    words: new RegExp(
      `(?:일본어|중국어|스페인어|프랑스어|독일어|베트남어|태국어|이탈리아어|러시아어|아랍어)${STUDY_AFTER}|JLPT|HSK|DELE|DELF|듀오링고`,
      'i',
    ),
    art: 'study',
    loot: 'study',
    stat: 'intellect',
    signal: 'study',
  },
  { id: 'boardgame', name: '보드게임', words: /보드\s?게임|보드겜|체스|바둑/, art: 'friend', loot: 'make', stat: 'social', signal: 'friend' },
  { id: 'plants', name: '식물', words: /식물|화분|가드닝|텃밭|분갈이|다육이|꽃\s?(?:을\s?)?(?:심|키우)/, art: 'tidy', loot: 'care', stat: 'recovery', signal: 'tidy' },
  {
    id: 'crafts',
    name: '뜨개·공예',
    words: /뜨개|코바늘|대바늘|자수|공예|목공|도자기|마크라메|(?:캔들|향수|키링)\s?만들/,
    art: 'tidy',
    loot: 'make',
    stat: 'emotion',
    signal: null,
  },
  {
    id: 'coding',
    name: '코딩',
    // 일로 하는 코딩("하루 종일 코딩")은 숙련도가 아니다 — 공부·연습·내 프로젝트로 적은 것만
    words:
      /코딩\s?(?:공부|연습|테스트|독학|스터디|챌린지)|알고리즘\s?(?:문제|공부|풀)|백준|리트코드|leetcode|프로그래머스|사이드\s?프로젝트|토이\s?프로젝트|개발\s?공부|(?:파이썬|자바스크립트|리액트|스위프트|코틀린)\s?(?:공부|강의|독학)/i,
    art: 'study',
    loot: 'study',
    stat: 'intellect',
    signal: 'study',
  },
] as const satisfies readonly Hobby[];

export type HobbyId = (typeof HOBBIES)[number]['id'];

const HOBBY_BY_ID = new Map<string, Hobby>(HOBBIES.map((h) => [h.id, h]));

export function isHobbyId(value: unknown): value is HobbyId {
  return typeof value === 'string' && HOBBY_BY_ID.has(value);
}

export function hobbyOf(id: HobbyId): Hobby {
  return HOBBY_BY_ID.get(id)!;
}

// ── 한 줄에서 찾기 ─────────────────────────────────────────────

/** 이 뒤에 오면 하지 않은 일이다 ("러닝 취소", "러닝 하고 싶다", "기타 연습 하기로") */
const NOT_DONE_AFTER =
  /^[^.!?\n]{0,4}?(?:취소|못\s?했|못\s?함|안\s?했|안\s?함|쉬는\s?걸로|쉬기로|미뤘|미룸|빼먹|건너뛰|패스|하고\s?싶|해야지|해야겠|할\s?거|할래|하려다|하기로|할까|할\s?예정|할\s?계획)/;
/** 이 앞에 오면 하지 않은 일이다 ("못 뛰었다", "내일은 러닝") */
const NOT_DONE_BEFORE = /(?:못|안)\s?$|내일\s?(?:은|도|부터)?\s?$/;

/** 원문에서 이 말이 한 일로 나온 첫 자리 (없으면 -1) */
function doneAt(text: string, words: RegExp): number {
  const re = new RegExp(words.source, words.flags.includes('g') ? words.flags : `${words.flags}g`);
  for (const m of text.matchAll(re)) {
    const start = m.index ?? 0;
    const before = text.slice(Math.max(0, start - 6), start);
    const after = text.slice(start + m[0].length);
    if (!NOT_DONE_BEFORE.test(before) && !NOT_DONE_AFTER.test(after)) return start;
  }
  return -1;
}

/** 이 취미가 원문에 한 일로 나온 첫 자리 (없으면 -1) */
function hobbyAt(hobby: Hobby, text: string): number {
  const at = [doneAt(text, hobby.words), ...(hobby.loose ?? []).map((l) => (l.notWith.test(text) ? -1 : doneAt(text, l.words)))];
  const found = at.filter((i) => i >= 0);
  return found.length > 0 ? Math.min(...found) : -1;
}

/**
 * 글 한 줄에 든 취미 — 원문에 나온 차례. 하지 않은 일("러닝 취소", "기타 쳐야 하는데 귀찮아" — undone.ts)과
 * 다른 뜻("버스 타려고 뛰었다")은 빼고. kind는 결정기가 정한 기록 종류 — 한 일이 없는 종류면 취미가 없다
 */
export function hobbiesInText(rawText: string, kind?: EntryKind): HobbyId[] {
  const text = deedTextOf(rawText, kind);
  return HOBBIES.map((h) => ({ id: h.id, at: hobbyAt(h, text) }))
    .filter((h) => h.at >= 0)
    .sort((a, b) => a.at - b.at)
    .map((h) => h.id);
}

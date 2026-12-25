import type { ThemeText } from './types';

/**
 * 하루강호 — 싸움 없는 무협. 산문·객잔·대숲·서책각에서 하루가 수련이 된다.
 *
 * 성장은 "수련해서 깊어진다" 하나뿐이다. 적·문파 다툼·복수·피·다치는 말(내상·주화입마)은 쓰지 않고,
 * 장르의 서열 말(삼류·일류·천하제일, 경지 단계표)도 쓰지 않는다. 낮은 칸을 낙인찍기 때문이다.
 * 실존 문파·특정 작품의 인물·무공 이름도 쓰지 않는다. 장르 공용어(강호·내공·운기조식·객잔)만 쓴다.
 * 말투는 노말과 같은 다정한 해요체에 무협 말을 한 문장에 한두 개만 얹는다. 하오체·한자 병기는 쓰지 않는다.
 */
export const MURIM_THEME: ThemeText = {
  id: 'murim',
  name: '하루강호',
  blurb: '싸움 없는 무협. 산과 객잔에서 오늘 하루가 수련이 돼요.',
  words: {
    // '전리품'은 싸움에서 빼앗은 물건이라 이 세계와 맞지 않는다
    loot: '보물',
    title: '별호',
    bag: '봇짐',
    // 성장은 수련으로 깊어지는 것 하나뿐이다 — "러닝 수련 Lv 3"
    skill: '수련',
    currency: { stardust: '엽전', memoryStones: '옥구슬' },
    // 레벨 구간 이름(삼류·일류, 경지 단계)을 두지 않는다 — 서열로 읽힌다
    className: [{ fromLevel: 1, name: '수련객' }],
  },
  stats: {
    health: '외공',
    intellect: '오성',
    emotion: '심성',
    social: '인연',
    // "내공이 쌓였다"는 일상어로 꾸준히 버텨 쌓인 힘이라 의지 칸과 맞는다
    will: '내공',
    recovery: '운기',
    luck: '기연',
    // 수고를 알아주는 말. 내상처럼 다친 말은 쓰지 않는다
    fatigue: '노고',
  },
  loot: {
    rain: {
      name: '젖은 삿갓',
      description: '빗길을 걸어간 날 얻는 삿갓',
      flavorText: '빗소리를 이고 끝까지 걸어간 이에게 남는 삿갓.',
    },
    meeting: {
      name: '회합의 바둑돌',
      description: '긴 회합 끝에 남은 돌 한 알',
      flavorText: '끝나지 않을 것 같던 회합에서 한 수씩 버틴 끝에 남은 돌.',
    },
    meal: {
      name: '객잔 찐만두',
      description: '객잔에서 챙긴 따끈한 한 끼',
      flavorText: '객잔 주인이 덤으로 얹어 준 따끈한 만두 한 판.',
    },
    workout: {
      name: '수련 물지게',
      description: '땀 흘린 수련터의 물지게',
      flavorText: '우물에서 수련터까지, 오늘 흘린 땀만큼 가벼워지는 물지게.',
    },
    cafe: {
      name: '운무차 찻잔',
      description: '찻집에서 만난 맑은 찻잔',
      flavorText: '구름 낀 오후의 기운을 맑게 깨우는 청자 찻잔.',
    },
    rest: {
      name: '달빛 비단베개',
      description: '푹 쉰 날 머리맡에 놓이는 베개',
      flavorText: '베고 누우면 대숲 바람 소리가 들리는 베개.',
    },
    friend: {
      name: '인연의 매듭',
      description: '함께한 시간을 엮은 매듭',
      flavorText: '함께 웃던 시간을 한 올씩 엮어 맺은 매듭.',
    },
    done: {
      name: '완수의 인장',
      description: '해낸 일에 찍는 붉은 인장',
      flavorText: '아무도 모르게 끝낸 일에 꾹 찍어 두는 붉은 인장.',
    },
    study: {
      name: '먹향 붓',
      description: '서책을 펼친 날의 붓과 벼루',
      flavorText: '한 줄 읽을 때마다 먹 향이 은은히 번지는 붓과 벼루.',
    },
    tidy: {
      name: '마당 싸리비',
      description: '마당을 쓸고 정돈한 날의 비',
      flavorText: '새벽 마당을 쓸고 나면 마음까지 정돈되는 싸리비.',
    },
  },
  titles: {
    commute: '산문을 나선 수련객',
    'rain-commute': '빗길을 걸어간 삿갓객',
    meeting: '회합을 끝까지 지킨 자',
    workout: '외공을 닦은 수련객',
    cafe: '찻잎 감별하는 풍류객',
    friend: '객잔에서 정을 나눈 벗',
    rest: '대숲에서 운기조식한 자',
    study: '먹향 가득한 서생',
    // '마감의 용을 상대한 자' 같은 싸움 비유 대신 고개를 넘는다
    work: '마감 고개를 넘은 자',
    tidy: '마당을 말끔히 쓴 이',
    'hard-day': '그래도 산문을 나선 자',
    recorded: '강호의 하루를 적은 이',
  },
  keepsakes: {
    pouch: { name: '전설의 건곤대', description: '귀한 물건을 따로 품어 두는 주머니' },
    coat: { name: '솜 두루마기', description: '첫 경지에 오른 날 받은 솜옷' },
    boost: { name: '수련 증진 부적', description: '한동안 수련의 깨달음이 더 붙는 부적' },
  },
  mood: {
    lively: {
      line: '기혈이 잘 돌아요. 오늘도 가볍게!',
      hi: '어서 와! 오늘은 무슨 수련 했어?',
      alt: '허리띠에 접부채를 꽂고 통통 뛰며 손을 흔드는 윤슬',
    },
    rest: {
      line: '이불 덮고 기운을 모으는 중이에요',
      hi: '음냐… 한 줄 남겨 줄래?',
      alt: '구름무늬 이불을 덮고 짚방석에서 곤히 자는 윤슬',
    },
    stiff: {
      line: '삭신이 조금 뻐근해요',
      hi: '끙차, 그래도 어서 와!',
      alt: '대나무 지팡이를 짚고 허리를 두드리는 윤슬',
    },
    full: {
      line: '만두 한 판에 배가 든든해요',
      hi: '잘 먹었다~ 어서 와!',
      alt: '빈 찜기 옆에 앉아 배를 토닥이는 윤슬',
    },
    tired: {
      line: '오늘은 기운이 조금 빠졌어요',
      hi: '와 줘서 고마워',
      alt: '보따리를 멘 채 어깨가 축 처진 윤슬',
    },
    recover: {
      line: '숨 고르고 나니 기혈이 뚫렸어요!',
      hi: '개운해! 어서 와!',
      alt: '수건을 두르고 기지개를 쭉 켜는 윤슬',
    },
  },
  restAwake: { line: '잠시 숨 고르는 중이에요', hi: '어서 와! 한 줄 남겨 줄래?' },
  quests: {
    word: '수련 과제',
    board: '이번 주 수련 과제',
    done: '과제 완수',
    // 수련 과제의 말. 하오체·한자 병기 없이 짧게, 무협 말은 한 줄에 하나쯤
    intro: '수련기 한 줄이면 완수 · 한 주마다 새 과제',
    slots: {
      'one-line': { name: '수련기 한 줄', short: '수련기', line: '오늘 있었던 일 한 줄' },
      'two-days': { name: '이틀의 수련기', short: '이틀', line: '이번 주 이틀, 하루 한 줄씩' },
      'again-move': { name: '수련터 한 번 더', short: '수련터', line: '몸 한 번 더 움직이기. 걷기도 수련' },
      'again-study': { name: '서책각 한 장 더', short: '서책각', line: '책이나 공부 한 장 더' },
      'again-friend': { name: '인연 한 번 더', short: '인연', line: '좋아하는 사람과 이야기 한 번 더' },
      'again-cafe': { name: '운무차 한 잔 더', short: '운무차', line: '좋아하는 찻집에서 한 번 더 쉬어 가기' },
      'again-tidy': { name: '마당 한 번 더 쓸기', short: '마당', line: '한 군데만 더 정리. 서랍 하나면 충분' },
      'rest-well': { name: '대숲 운기조식', short: '운기', line: '낮잠이든 일찍 자기든, 푹 쉬기' },
      'short-walk': { name: '산길 한 바퀴', short: '산길', line: '바람 쐬며 10분 걷기' },
      'warm-meal': { name: '객잔의 따끈한 한 끼', short: '객잔', line: '따뜻한 밥 한 끼 챙기기' },
      'cafe-break': { name: '찻잔 앞의 쉼', short: '찻잔', line: '좋아하는 차 한 잔에 숨 한 번' },
      'talk-friend': { name: '등불 아래 수다', short: '수다', line: '좋아하는 사람과 잠깐 수다' },
      'move-together': { name: '길벗과 함께 수련', short: '길벗', line: '누군가와 함께 걷거나 운동하기' },
      'learn-together': { name: '서책각 글동무', short: '글동무', line: '누군가와 같이 공부하거나 배운 것 나누기' },
      'cafe-reading': { name: '찻집에서 서책 한 장', short: '서책', line: '찻집에서 책 한 장' },
      'meal-together': { name: '겸상 한 끼', short: '겸상', line: '누군가와 한 끼 같이' },
      'tidy-then-rest': { name: '쓸고 나서 쉼', short: '쉼', line: '정리한 자리에서 느긋하게 쉬기' },
    },
    hint: { show: '요결 보기', hide: '요결 덮기' },
    reasons: {
      continue: '{basis} 이어 닦기',
      care: '숨 고르기',
      widen: '{basis} 곁가지',
      widenSkill: '{skill} Lv {level} 곁가지',
      widenSkillName: '{skill} 곁가지',
      easy: '입문 과제',
    },
    basis: { move: '외공', rest: '운기', meal: '객잔', cafe: '찻집', friend: '인연', study: '서책', tidy: '마당', work: '일과' },
    paper: '수련 과제',
    reward: '사례',
    planned: '{when} 수련',
    swap: '다른 과제',
    hide: '내려놓기',
    hidden: '내려놓음',
    undo: '되돌리기',
    swapUsed: '바꾸기는 하루 한 번 · 내일 다시',
    stale: '연결되면 교체 · 지금은 마지막으로 받은 과제',
    empty: '빈 자리 · 내일 새 과제',
    now: { title: '지금 수련 과제', meta: '이번 주', doneMeta: '오늘 {n}개 완수' },
  },
  plaza: {
    tooFast: '장터가 붐빔 · 숨 고른 뒤 다시',
  },
  engine: {
    places: {
      rain: { name: '빗속 대숲길', verb: '걸어간' },
      workout: { name: '수련터 돌계단', verb: '오른' },
      friend: { name: '등불 객잔', verb: '찾은' },
      rest: { name: '대숲 정자', verb: '찾은' },
      study: { name: '서책각', verb: '밝힌' },
      // 노말의 '마감의 용'처럼 맞서 싸우지 않고 고개를 넘는다
      work: { name: '마감 고개', verb: '넘은' },
    },
    actors: {
      commute: '길손',
      workout: '수련객',
      friend: '길벗',
      rest: '나그네',
      study: '서생',
      work: '일꾼',
    },
    narratives: {
      rain: '삿갓 끝에 빗방울을 매달고도 빗길을 끝까지 걸어냈어요.',
      commute: '안개 낀 산문을 나서 오늘도 제 길을 묵묵히 걸었어요.',
      meeting: '긴 회합에서 한 수 한 수 버티며 끝까지 자리를 지켰어요.',
      meal: '객잔의 따끈한 한 끼가 속을 든든히 데워 주었어요.',
      workout: '수련터에서 흘린 땀만큼 기혈이 시원하게 돌기 시작했어요.',
      cafe: '운무차 한 잔이 오후의 안개 같은 졸음을 걷어 냈어요.',
      friend: '객잔 등불 아래 나눈 웃음이 인연의 매듭을 한 올 더 엮었어요.',
      rest: '대숲 바람 소리를 들으며 천천히 운기조식했어요. 쉬는 것도 어엿한 수련이에요.',
      study: '서책각에서 먹을 갈며 한 장 한 장 조용히 깨달음을 모았어요.',
      work: '등불 아래 붓을 놓지 않고 마감 고개를 한 걸음씩 올랐어요.',
      clean: '마당을 쓸고 나니 처마 밑까지 맑은 기운이 돌기 시작했어요.',
      hardday: '흔들리는 마음을 안고도 하루 끝까지 걸어왔어요. 그것만으로 충분한 수련이에요.',
    },
    restOpenings: {
      sleep: '목침을 베고 깊은 잠에 들어 뭉친 기혈을 고요히 풀었어요.',
      rest: '봇짐을 내려놓고 느긋하게 쉬며 흐트러진 숨을 골랐어요.',
    },
    meetingAndWorkout: '긴 회합에서 한 수씩 버틴 뒤, 수련터의 땀으로 기운을 다시 채웠어요.',
    emptyDay: '눈에 띄는 일은 없었지만, 오늘이라는 산길을 끝까지 걸었어요.',
    undoneDay: '오늘은 수련장 문 앞에서 한참 서성였어요. 마음이 무거운 날도 수련기의 한 장이에요.',
    planDay: '오늘은 수련장으로 길을 나섰어요. 수련 이야기는 돌아와서 이어 써요.',
    thoughtDay: '오늘은 정자에 앉아 생각을 가다듬었어요.',
    // 순서는 새벽·밤·노을 장면과 짝이다
    defaultPlaces: [
      { name: '새벽 안개 산길', verb: '걸어온' },
      { name: '등불 켜진 객잔길', verb: '지나온' },
      { name: '노을 진 돌다리', verb: '건넌' },
    ],
    defaultActor: '조용한 수련객',
    closings: {
      tired: '고단한 날에도 수련은 조용히 이어졌어요.',
      bright: '반짝이던 순간들이 일지 위에 먹물처럼 또렷이 남았어요.',
      calm: '고요한 하루도 적어 두면 한 편의 수련기가 돼요.',
      proud: '조용히 해낸 일이 오늘의 수련기에 크게 남았어요.',
    },
    effortClosing: '애쓴 만큼 내공이 한 겹 더 깊어졌어요.',
    signOff: '내일의 수련도 함께할게요.',
  },
};

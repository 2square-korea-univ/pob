import type { ThemeText } from './types';

/**
 * 노말 — 첫 테마 묶음. 테마가 생기기 전 앱의 글을 한 글자도 바꾸지 않고 옮겼다.
 * 원래 자리: 전리품 loot.ts LOOT_LIBRARY, 엔진 adventureEngine.ts ACTIVITIES·STAT_LABELS·DEFAULT_PLACES·CLOSING_LINES,
 * 모습 heroMood.ts HERO_MOOD_COPY의 line·hi·alt, 직업 starter.ts '탐험가'.
 */
export const NORMAL_THEME: ThemeText = {
  id: 'normal',
  name: '노말',
  blurb: '아늑한 판타지 세계에서 하루가 모험이 돼요',
  words: {
    loot: '전리품',
    title: '칭호',
    bag: '가방',
    currency: { stardust: '별가루', memoryStones: '기억석' },
    className: [{ fromLevel: 1, name: '탐험가' }],
  },
  stats: {
    health: '체력',
    intellect: '지성',
    emotion: '감성',
    social: '사교',
    will: '의지',
    recovery: '회복',
    luck: '행운',
    fatigue: '피로도',
  },
  loot: {
    rain: {
      name: '젖은 망토',
      description: '비 오는 날의 여정에서 얻는 장비',
      flavorText: '회색 하늘 아래에서도 목적지를 향한 자에게 주어지는 망토.',
    },
    meeting: {
      name: '회의의 룬 조각',
      description: '원탁 회의에서 떨어진 파편',
      flavorText: '끝나지 않을 것 같은 원탁 회의에서 떨어진 정신력의 파편.',
    },
    meal: {
      name: '김밥의 회복 두루마리',
      description: '든든한 한 끼의 기록',
      flavorText: '한 줄의 온기로 모험가의 기력을 되살리는 두루마리.',
    },
    workout: {
      name: '근력의 불씨',
      description: '단련장에서 피어난 불씨',
      flavorText: '오늘의 땀 한 방울이 내일의 화톳불이 되는 불씨.',
    },
    cafe: {
      name: '커피의 성배',
      description: '카페에서 발견한 성유물',
      flavorText: '흐릿한 아침의 마나를 깨우는 따뜻한 성배.',
    },
    rest: {
      name: '달빛 담요',
      description: '달잠의 숲에서 짜인 담요',
      flavorText: '달잠의 숲 밤바람을 닮은, 세상에서 가장 포근한 담요.',
    },
    friend: {
      name: '우정의 조각',
      description: '동료와 보낸 시간의 결정',
      flavorText: '함께 웃던 시간의 온도가 그대로 깃든 조각.',
    },
    done: {
      name: '작은 승리의 깃발',
      description: '조용한 성취의 증표',
      flavorText: '아무도 모르게 이겨낸 하루에 꽂는 깃발.',
    },
    study: {
      name: '지혜의 깃펜',
      description: '배움의 시간이 남긴 깃펜',
      flavorText: '한 줄을 읽을 때마다 은은히 빛나는 깃펜.',
    },
    tidy: {
      name: '정돈의 부적',
      description: '깨끗해진 공간의 마법',
      flavorText: '먼지를 걷어낸 자리에 좋은 기운이 깃들게 하는 부적.',
    },
  },
  titles: {
    commute: '성실한 여정의 기사',
    'rain-commute': '비를 뚫고 출근한 자',
    meeting: '원탁을 견뎌낸 자',
    workout: '단련의 산맥을 오른 자',
    cafe: '성배의 감별사',
    friend: '모닥불의 동료',
    rest: '달잠의 숲의 수호자',
    study: '서고의 필경사',
    work: '마감의 용을 상대한 자',
    tidy: '정화의 손길',
    'hard-day': '그럼에도 걸어간 자',
    recorded: '오늘을 기록한 자',
  },
  mood: {
    lively: { line: '몸이 가벼워요. 오늘도 신나게!', hi: '안녕! 오늘은 뭐 했어?', alt: '손을 흔들며 통통 뛰는 윤슬' },
    rest: {
      line: '담요 덮고 푹 자는 중이에요',
      hi: '음냐… 한 줄 남겨 줄래?',
      alt: '담요를 덮고 쿠션에서 곤히 자는 윤슬',
    },
    stiff: {
      line: '몸이 조금 뻐근해요',
      hi: '끙차, 그래도 안녕!',
      alt: '나뭇가지 지팡이를 짚고 허리를 두드리며 천천히 걷는 윤슬',
    },
    full: {
      line: '배부르고 느긋한 시간이에요',
      hi: '잘 먹었다~ 안녕!',
      alt: '빈 그릇 옆에 앉아 배를 토닥이며 꾸벅 조는 윤슬',
    },
    tired: { line: '오늘은 조금 지쳤어요', hi: '와 줘서 고마워', alt: '어깨가 축 처진 채 천천히 숨 쉬는 윤슬' },
    recover: { line: '땀 흘리고 나니 개운해요!', hi: '개운해! 안녕!', alt: '수건을 두르고 기지개를 쭉 켜는 윤슬' },
  },
  engine: {
    places: {
      rain: { name: '비의 성채', verb: '통과한' },
      workout: { name: '단련의 산맥', verb: '오른' },
      friend: { name: '모닥불의 광장', verb: '거닌' },
      rest: { name: '달잠의 숲', verb: '거닌' },
      study: { name: '지혜의 서고', verb: '거닌' },
      work: { name: '마감의 언덕', verb: '넘어선' },
    },
    actors: {
      commute: '견습 기사',
      workout: '수련자',
      friend: '길동무',
      rest: '여행자',
      study: '서기',
      work: '서기',
    },
    narratives: {
      rain: '빗속의 돌길을 걸으며 흔들림 없이 성채의 문을 지나갔어요.',
      commute: '낯선 시선 속에서도 당신은 스스로를 믿고 나아갔죠.',
      meeting: '원탁 회의에서 정신력은 흔들렸지만, 끝까지 자리를 지켜냈습니다.',
      meal: '따뜻한 한 끼가 회복의 두루마리처럼 몸을 데워 주었어요.',
      workout: '밤의 단련장에서 다시 불씨를 피워냈습니다.',
      cafe: '성배 가득한 따뜻한 마나가 오후의 안개를 걷어냈어요.',
      friend: '모닥불 곁에서 나눈 웃음이 서로의 갑옷 틈을 데워 주었습니다.',
      rest: '달잠의 숲에서 천천히 숨을 고르며 잃었던 기력을 되찾았어요. 회복도 성장입니다.',
      study: '지혜의 서고에서 한 장 한 장, 조용히 힘을 모았습니다.',
      work: '노을의 언덕에서 마감의 용과 마주했지만, 기록은 힘이 되어 주었어요.',
      clean: '어질러진 던전을 정화하자, 공간에 좋은 기운이 돌기 시작했습니다.',
      hardday: '흔들리는 마음을 안고도 하루의 끝까지 걸어냈어요. 그것만으로 충분한 모험이었습니다.',
    },
    meetingAndWorkout: '세 번의 원탁 회의에서 정신력은 흔들렸지만, 밤의 단련장에서 다시 불씨를 피워냈습니다.',
    emptyDay: '눈에 띄는 사건은 없었지만, 당신은 오늘이라는 길을 끝까지 걸었습니다.',
    defaultPlaces: [
      { name: '고요한 초원', verb: '거닌' },
      { name: '작은 별의 마을', verb: '지나온' },
      { name: '바람의 다리', verb: '건넌' },
    ],
    defaultActor: '조용한 모험가',
    closings: {
      tired: '오늘도 한 걸음, 더욱 단단한 기사가 되었습니다.',
      bright: '반짝이는 하루의 조각들이 모험 일지에 별처럼 박혔습니다.',
      calm: '고요한 하루도, 기록되는 순간 이야기가 됩니다.',
      proud: '오늘의 승리는 조용했지만, 일지에는 크게 남았습니다.',
    },
    effortClosing: '오늘도 한 걸음, 더욱 단단한 기사가 되었습니다.',
    signOff: '내일의 모험도 당신과 함께할게요.',
  },
};

import type { ThemeText } from './types';

/**
 * 상태창 테마 (현대 헌터).
 *
 * 평범한 사람 눈에 반투명한 파란 상태창이 보이기 시작한 도시. 싸움이 아니라 하루가 레벨업으로 보이는 이야기다.
 * 장르의 등급·랭킹·디버프 말은 쓰지 않는다: 사람을 서로 비교하게 만들고(제품 원칙 3), 지친 날을 벌처럼 읽히게 한다.
 * 지친 날은 배터리·충전·절전으로 그려 다시 차오르는 상태로 보여 준다.
 * 실제 지명·회사 이름은 넣지 않는다(공유 카드에 실릴 수 있다). 강은 '강변', 회사는 '길드'.
 */
export const HUNTER_THEME: ThemeText = {
  id: 'hunter',
  name: '상태창',
  blurb: '평범한 하루가 레벨업으로 보이는 도시',
  words: {
    loot: '아이템',
    title: '칭호',
    bag: '인벤토리',
    // 스킬 창의 말 — "러닝 스킬 Lv 3"
    skill: '스킬',
    currency: { stardust: '마나 코인', memoryStones: '각성석' },
    className: [{ fromLevel: 1, name: '각성자' }],
  },
  stats: {
    health: '체력',
    intellect: '지능',
    emotion: '감각',
    social: '친화',
    will: '정신력',
    recovery: '회복력',
    luck: '행운',
    fatigue: '피로도',
  },
  loot: {
    rain: {
      name: '빗길 접이 우산',
      description: '비 오는 날 바깥 퀘스트의 장비',
      flavorText: '빗방울을 막아 주는, 편의점에서 각성한 우산.',
    },
    meeting: {
      name: '회의 로그 칩',
      description: '회의 던전에서 떨어진 기록 칩',
      flavorText: '끝나지 않을 것 같던 회의 던전에서 떨어진 정신력 칩.',
    },
    meal: {
      name: '회복 삼각김밥',
      description: '든든한 한 끼의 회복 아이템',
      flavorText: '포션보다 든든한, 편의점 회복 아이템.',
    },
    workout: {
      name: '각성 덤벨',
      description: '단련 게이트에서 얻은 덤벨',
      flavorText: '오늘 흘린 땀이 체력 게이지로 쌓이는 덤벨.',
    },
    cafe: {
      name: '마나 아메리카노',
      description: '카페에서 채운 마나 한 잔',
      flavorText: '흐릿한 아침의 마나 게이지를 채워 주는 얼음 한 잔.',
    },
    rest: {
      name: '풀충전 수면 안대',
      description: '충분히 쉰 날의 충전 장비',
      flavorText: '쓰고 누우면 게이지가 천천히 차오르는 안대.',
    },
    friend: {
      name: '파티 우정 팔찌',
      description: '파티원과 보낸 시간의 증표',
      flavorText: '함께 웃은 만큼 파티가 단단해지는 팔찌.',
    },
    done: {
      name: '퀘스트 클리어 배지',
      description: '해낸 일에 붙는 작은 배지',
      flavorText: '아무도 모르게 깬 일일 퀘스트에 붙는 배지.',
    },
    study: {
      name: '지식 스킬북',
      description: '배움의 시간이 남긴 스킬북',
      flavorText: '한 장 읽을 때마다 숙련도가 조금씩 오르는 책.',
    },
    tidy: {
      name: '던전 정화 스프레이',
      description: '깨끗해진 방의 정화 아이템',
      flavorText: '어질러진 방 던전을 칙칙, 한 번에 정화해요.',
    },
  },
  titles: {
    commute: '성실한 출근 헌터',
    'rain-commute': '빗속 출근 돌파자',
    meeting: '회의 던전 탐험가',
    workout: '단련 게이트 러너',
    cafe: '마나 충전 감별사',
    friend: '파티의 든든한 탱커',
    rest: '풀충전 완료자',
    study: '스킬북 탐독가',
    work: '마감 던전 공략자',
    tidy: '방 던전 정화사',
    'hard-day': '그래도 접속한 각성자',
    recorded: '오늘을 기록한 각성자',
  },
  keepsakes: {
    pouch: { name: 'SSS급 아공간 주머니', description: '특수 아이템 전용 보관 슬롯' },
    coat: { name: '방한 롱패딩', description: '첫 레벨업 보상으로 지급된 방한복' },
    boost: { name: '경험치 부스터', description: '기록 경험치 획득량 상승 버프' },
  },
  mood: {
    lively: {
      line: '컨디션 최상이에요!',
      hi: '접속 확인! 오늘은 뭐 했어?',
      alt: '남색 후드를 입고 통통 뛰며 손을 흔드는 윤슬',
    },
    rest: {
      line: '절전 모드로 충전 중이에요',
      hi: '음냐… 충전 중… 한 줄 남겨 줄래?',
      alt: '둥근 쿠션에서 별무늬 담요를 덮고 곤히 자는 윤슬',
    },
    stiff: {
      line: '이동 속도가 조금 느려요',
      hi: '끙차, 그래도 접속!',
      alt: '접은 우산을 지팡이처럼 짚고 허리를 두드리는 윤슬',
    },
    full: {
      line: '포만감 버프가 붙었어요',
      hi: '잘 먹었다~ 안녕!',
      alt: '빈 컵라면 옆에 앉아 배를 토닥이며 꾸벅 조는 윤슬',
    },
    tired: {
      line: '배터리가 조금 낮아요',
      hi: '와 줘서 고마워',
      alt: '어깨가 축 처진 채 태블릿을 들고 천천히 숨 쉬는 윤슬',
    },
    recover: {
      line: '회복 게이지가 꽉 찼어요!',
      hi: '개운해! 접속 완료!',
      alt: '수건을 두르고 기지개를 쭉 켜는 윤슬',
    },
  },
  restAwake: { line: '잠시 충전하며 쉬는 중이에요', hi: '접속 확인! 한 줄 남겨 줄래?' },
  quests: {
    word: '퀘스트',
    board: '주간 퀘스트',
    done: '퀘스트 클리어',
    // 시스템 창의 말. 대괄호 알림은 한 화면에 한두 번만 (서사 말투 지시와 같은 규칙)
    intro: '[주간] 로그 한 줄로 자동 클리어 · 7일마다 갱신',
    slots: {
      'one-line': { name: '오늘의 로그 한 줄', short: '로그', line: '오늘 있었던 일 로그 한 줄' },
      'two-days': { name: '이틀 접속 퀘스트', short: '접속', line: '이번 주 이틀, 하루 한 줄씩 로그' },
      'again-move': { name: '단련 게이트 재입장', short: '단련', line: '몸 한 번 더 움직이기. 걷기도 인정' },
      'again-study': { name: '스킬북 한 장 더', short: '스킬북', line: '책이나 공부 한 장 더' },
      'again-friend': { name: '파티 다시 모이기', short: '파티', line: '좋아하는 사람과 한 번 더 만나거나 대화' },
      'again-cafe': { name: '마나 충전 한 잔 더', short: '마나', line: '좋아하는 카페에서 한 잔 더' },
      'again-tidy': { name: '방 던전 추가 정화', short: '정화', line: '한 군데만 더 정리. 서랍 하나면 클리어' },
      'rest-well': { name: '풀충전 모드', short: '충전', line: '낮잠이든 일찍 자기든, 게이지 채우기' },
      'short-walk': { name: '강변 산책 퀘스트', short: '산책', line: '10분 걷기면 클리어' },
      'warm-meal': { name: '회복 아이템 한 끼', short: '회복', line: '따뜻한 밥 한 끼 챙기기' },
      'cafe-break': { name: '마나 한 잔 휴식', short: '한 잔', line: '좋아하는 음료 한 잔으로 충전' },
      'talk-friend': { name: '파티 채팅', short: '채팅', line: '좋아하는 사람과 잠깐 수다' },
      'move-together': { name: '파티 단련 게이트', short: '동행', line: '누군가와 함께 걷거나 운동하기' },
      'learn-together': { name: '파티 스킬북 스터디', short: '스터디', line: '누군가와 같이 공부하거나 배운 것 공유' },
      'cafe-reading': { name: '카페 스킬북 탐독', short: '탐독', line: '카페에서 책 한 장' },
      'meal-together': { name: '파티 회복 식사', short: '식사', line: '누군가와 한 끼 같이' },
      'tidy-then-rest': { name: '정화 후 절전 모드', short: '절전', line: '정리한 자리에서 느긋하게 절전' },
    },
    hint: { show: '공략 보기', hide: '공략 닫기' },
    reasons: {
      continue: '{basis} 연속',
      care: '회복 퀘스트',
      widen: '{basis} 분기',
      widenSkill: '{skill} Lv {level} 루트',
      widenSkillName: '{skill} 루트',
      easy: '첫 퀘스트',
    },
    basis: { move: '단련', rest: '충전', meal: '회복템', cafe: '마나 충전', friend: '파티', study: '스킬북', tidy: '정화', work: '길드' },
    paper: '주간 퀘스트',
    reward: '보상',
    planned: '{when} 예약',
    swap: '퀘스트 교체',
    hide: '숨김',
    hidden: '숨김 처리',
    undo: '되돌리기',
    swapUsed: '교체 1/1 사용 · 내일 초기화',
    stale: '[오프라인] 마지막으로 받은 퀘스트 · 연결되면 교체',
    empty: '[빈 슬롯] 내일 갱신',
    now: { title: '지금 퀘스트', meta: '주간', doneMeta: '오늘 {n}개 클리어' },
  },
  plaza: {
    tooFast: '[과부하] 잠시 후 재시도',
  },
  engine: {
    places: {
      rain: { name: '빗속 게이트', verb: '돌파한' },
      workout: { name: '단련 게이트', verb: '클리어한' },
      friend: { name: '파티 라운지', verb: '누빈' },
      rest: { name: '절전 구역', verb: '지나온' },
      study: { name: '지식 던전', verb: '탐색한' },
      work: { name: '마감 던전', verb: '공략한' },
    },
    actors: {
      commute: '출근 헌터',
      workout: '각성 수련생',
      friend: '파티원',
      rest: '충전 중인 각성자',
      study: '스킬북 독자',
      work: '길드 헌터',
    },
    narratives: {
      rain: '빗줄기가 쏟아져도 흔들림 없이 오늘의 게이트를 통과했어요.',
      commute: '오늘도 이동 게이트를 지나 맡은 자리까지 무사히 도착했어요.',
      meeting: '회의 던전에서 정신력 게이지가 흔들렸지만, 끝까지 자리를 지켰어요.',
      meal: '따뜻한 한 끼가 회복 아이템처럼 체력 게이지를 채워 줬어요.',
      workout: '[퀘스트 완료] 단련 게이트에서 땀을 흘리자 체력 게이지가 차올랐어요.',
      cafe: '얼음 가득한 마나 한 잔이 오후의 졸음을 걷어냈어요.',
      friend: '파티원들과 나눈 웃음에 친화 게이지가 따뜻하게 올라갔어요.',
      rest: '절전 모드로 천천히 숨을 고르며 게이지를 다시 채웠어요. 쉬는 것도 레벨업이에요.',
      study: '스킬북을 한 장씩 넘길 때마다 숙련도가 조용히 쌓였어요.',
      work: '불 꺼진 마감 던전에서도 오늘의 로그가 끝까지 힘이 되어 줬어요.',
      clean: '어질러진 방 던전을 정화하자, 공간에 맑은 기운이 돌기 시작했어요.',
      hardday: '흔들리는 날에도 끝까지 접속해 하루를 마쳤어요. 그것만으로 충분한 퀘스트였어요.',
    },
    restOpenings: {
      sleep: '[알림] 수면 모드 진입. 오늘의 퀘스트 알림을 모두 잠시 껐어요.',
      rest: '[알림] 휴식 모드 진입. 급한 퀘스트 알림은 잠시 미뤄 두었어요.',
    },
    meetingAndWorkout: '세 번의 회의 던전에서 정신력이 흔들렸지만, 저녁 단련 게이트에서 게이지를 다시 채웠어요.',
    emptyDay: '눈에 띄는 퀘스트는 없었지만, 오늘이라는 맵을 끝까지 걸었어요.',
    undoneDay: '오늘은 던전 입구에서 한참 망설였어요. [알림] 의욕 게이지 충전 중.',
    planDay: '오늘은 던전 입구로 가는 중이에요. [알림] 귀환하면 기록이 이어져요.',
    thoughtDay: '오늘은 상태창을 열어 두고 생각을 정리했어요.',
    // 순서는 장면 분위기와 짝이다: 새벽 · 밤 · 노을
    defaultPlaces: [
      { name: '조용한 골목 구역', verb: '거닌' },
      { name: '불 켜진 보급 구역', verb: '지나온' },
      { name: '노을빛 다리 게이트', verb: '건넌' },
    ],
    defaultActor: '평범한 각성자',
    closings: {
      tired: '[알림] 오늘 애쓴 만큼 내일의 체력 게이지가 단단해져요.',
      bright: '반짝이는 순간들이 상태창 로그에 또렷하게 남았어요.',
      calm: '조용한 하루도 로그에 남는 순간 퀘스트가 돼요.',
      proud: '[퀘스트 완료] 조용한 클리어였지만 로그에는 크게 남았어요.',
    },
    effortClosing: '[알림] 오늘 쌓은 경험치가 내일의 걸음을 가볍게 해요.',
    signOff: '내일 접속도 기다릴게요.',
  },
};

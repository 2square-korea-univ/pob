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
      description: '비 오는 날 현관에서 대기하는 장비',
      flavorText: '빗방울을 막아 주는, 편의점에서 각성한 우산.',
    },
    'rain.rainbow': {
      name: '무지개 프리즘',
      description: '빗방울 사이에서 주운 프리즘',
      flavorText: '빗방울 하나까지 알뜰하게 무지개로 바꿔 주는 프리즘.',
    },
    meeting: {
      name: '회의 로그 칩',
      description: '회의 던전에서 떨어진 기록 칩',
      flavorText: '끝나지 않을 것 같던 회의 던전에서 떨어진 정신력 칩.',
    },
    'meeting.scroll': {
      name: '회의 공략 수첩',
      description: '회의에서 챙길 말만 적어 둔 수첩',
      flavorText: '맨 위에는 회의 내용, 맨 아래에는 점심 메뉴가 적힌 수첩.',
    },
    'meeting.orb': {
      name: '브리핑 홀로그램',
      description: '회의에서 나온 의견을 빛으로 띄운 구슬',
      flavorText: '따로 놀던 의견이 한 그림으로 모이면 반짝 켜지는 구슬.',
    },
    meal: {
      name: '회복 삼각김밥',
      description: '든든한 한 끼의 회복 아이템',
      flavorText: '포션보다 든든한, 편의점 회복 아이템.',
    },
    'meal.soup': {
      name: '국물 포션 컵라면',
      description: '뜨끈한 국물로 채운 한 끼',
      flavorText: '뚜껑 위에 젓가락을 올려 두는 시간까지가 조리 스킬.',
    },
    'meal.rice': {
      name: '주먹밥 콤보팩',
      description: '나란히 담아 챙긴 주먹밥 세 알',
      flavorText: '한 입, 두 입, 세 입. 연속 콤보가 끊기지 않는 주먹밥.',
    },
    'meal.box': {
      name: '인벤토리 도시락',
      description: '한 끼를 든든히 담은 도시락통',
      flavorText: '인벤토리 칸 중에 유독 여기만 자꾸 열어 보게 되는 도시락.',
    },
    'meal.feast': {
      name: '철판 스테이크',
      description: '철판째 나온 든든한 한 상',
      flavorText: '지글지글 소리만 들어도 젓가락이 먼저 나가는 한 접시.',
    },
    workout: {
      name: '각성 덤벨',
      description: '단련 게이트에서 얻은 덤벨',
      flavorText: '오늘 흘린 땀이 체력 게이지로 쌓이는 덤벨.',
    },
    'workout.shoe': {
      name: '가속 러닝화',
      description: '몸을 움직인 날 신는 장비',
      flavorText: '신호등 앞에서도 제자리 뛰기를 하고 싶어지는 러닝화.',
    },
    'workout.feather': {
      name: '경량화 깃털',
      description: '몸이 가뿐해진 날의 깃털',
      flavorText: '찌릿, 번개가 스치면 계단도 사뿐히 오르게 되는 깃털.',
    },
    cafe: {
      name: '마나 아메리카노',
      description: '카페에서 채운 마나 한 잔',
      flavorText: '흐릿한 아침의 마나 게이지를 채워 주는 얼음 한 잔.',
    },
    'cafe.ice': {
      name: '쿨타임 아이스티',
      description: '시원하게 쉬어 간 카페 한 잔',
      flavorText: '얼음이 다 녹을 때까지는 아무 퀘스트도 받지 않는 잔.',
    },
    'cafe.mug': {
      name: '마나 텀블러',
      description: '카페 시간을 길게 이어 주는 잔',
      flavorText: '마셔도 마셔도 바닥이 안 보이는 텀블러.',
    },
    rest: {
      name: '풀충전 수면 안대',
      description: '충분히 쉰 날의 충전 장비',
      flavorText: '쓰고 누우면 게이지가 천천히 차오르는 안대.',
    },
    'rest.pillow': {
      name: '절전 목베개',
      description: '잠깐 눈 붙일 때 두르는 장비',
      flavorText: '목에 두르면 머리 위로 구름이 둥실 떠오르는 베개.',
    },
    'rest.mask': {
      name: '방해 금지 헤드폰',
      description: '조용히 쉬고 싶을 때 쓰는 장비',
      flavorText: '쓰고 있으면 퀘스트 알림도 까치발로 지나가는 헤드폰.',
    },
    'rest.dream': {
      name: '꿀잠 드링크',
      description: '푹 잔 밤을 담은 캔음료',
      flavorText: '에너지 음료와는 반대로, 마시면 하품부터 나오는 캔.',
    },
    'rest.potion': {
      name: '초록 게이지 포션',
      description: '한숨 돌린 날에 채워진 포션',
      flavorText: '마개만 따도 상태창 구석구석 초록불이 들어오는 포션.',
    },
    friend: {
      name: '파티 우정 팔찌',
      description: '파티원과 보낸 시간의 증표',
      flavorText: '함께 웃은 만큼 파티가 단단해지는 팔찌.',
    },
    'friend.cookie': {
      name: '파티원 몫 쿠키',
      description: '파티원과 반으로 나눈 간식',
      flavorText: '부스러기까지 공평하게 분배해야 파티가 평화로운 쿠키.',
    },
    'friend.stone': {
      name: '온기 마석',
      description: '함께한 자리의 온기가 남은 돌',
      flavorText: '다 같이 웃을 때마다 틈새로 불빛이 새어 나오는 마석.',
    },
    done: {
      name: '퀘스트 클리어 배지',
      description: '해낸 일에 붙는 작은 배지',
      flavorText: '아무도 모르게 깬 일일 퀘스트에 붙는 배지.',
    },
    'done.scroll': {
      name: '업적 인증 봉투',
      description: '할 일을 마치고 받은 봉투',
      flavorText: '뜯기가 아까워 앞뒤로 한참 구경만 하는 봉투.',
    },
    'done.list': {
      name: '올클리어 태블릿',
      description: '할 일에 초록 체크가 켜진 화면',
      flavorText: '체크 한 번에 어깨가 괜히 쭉 펴지는 태블릿.',
    },
    'done.silver': {
      name: '완주 페넌트',
      description: '끝까지 해낸 일에 다는 깃발',
      flavorText: '책상 한쪽에 달아 두면 지나갈 때마다 흐뭇한 깃발.',
    },
    'done.seal': {
      name: '히든 업적 트로피',
      description: '묵묵히 해낸 하루의 트로피',
      flavorText: '상태창이 팡파르까지 넣어 띄워 주는 금빛 트로피.',
    },
    study: {
      name: '지식 스킬북',
      description: '배움의 시간이 남긴 스킬북',
      flavorText: '한 장 읽을 때마다 숙련도가 조금씩 오르는 책.',
    },
    'study.mark': {
      name: '세이브 책갈피',
      description: '읽다 멈춘 자리의 세이브 포인트',
      flavorText: '꽂아 두면 언제든 그 장면부터 이어 읽는 책갈피.',
    },
    'study.sky': {
      name: '성좌 스킬트리',
      description: '배운 것이 별자리로 뜨는 홀로그램',
      flavorText: '오늘 익힌 한 줄도 별 하나로 콕 찍어 주는 스킬트리.',
    },
    tidy: {
      name: '던전 정화 스프레이',
      description: '깨끗해진 방의 정화 아이템',
      flavorText: '어질러진 방 던전을 칙칙, 한 번에 정화해요.',
    },
    'tidy.laundry': {
      name: '갓 마른 셔츠',
      description: '말끔히 정돈한 날에 입는 장비',
      flavorText: '소매에 팔을 넣으면 괜히 약속을 잡고 싶어지는 뽀송한 셔츠.',
    },
    'tidy.jar': {
      name: '정화 이펙트 병',
      description: '치운 자리에서 모은 반짝임 한 병',
      flavorText: '뚜껑만 살짝 열어도 방금 치운 방처럼 반짝이는 병.',
    },
    day: {
      name: '일출 스마트워치',
      description: '아침 기록에 켜진 손목 위 일출',
      flavorText: '알람보다 먼저 해를 띄워 오늘 접속을 반겨 주는 시계.',
    },
    'day.noon': {
      name: '햇살 배터리',
      description: '한낮의 볕을 담은 충전 배터리',
      flavorText: '볕 좋은 한낮을 꾹꾹 눌러 담아 오후까지 거뜬한 배터리.',
    },
    'day.night': {
      name: '달밤 접속 카드',
      description: '하루 끝에 달빛 아래 찍는 카드',
      flavorText: '찍는 순간 도시 불빛이 은은한 밤 모드로 바뀌는 카드.',
    },
    'day.feather': {
      name: '노을 깃털 키링',
      description: '하루의 하늘색이 물든 깃털',
      flavorText: '가방에 달면 걸을 때마다 노을빛이 살랑거리는 키링.',
    },
    'day.return': {
      name: '체크포인트 랜턴',
      description: '기록하는 자리를 밝히는 불빛',
      flavorText: '불빛 안에 들어서면 오늘 하루가 고스란히 저장되는 랜턴.',
    },
    commute: {
      name: '게이트 교통카드',
      description: '길을 나선 날 찍는 이동 카드',
      flavorText: '삑 소리 한 번에 다음 구역 문이 스르륵 열리는 카드.',
    },
    'commute.sign': {
      name: '네온 이정표',
      description: '갈림길마다 켜지는 길 안내',
      flavorText: '왼쪽도 오른쪽도 정답이라고 깜빡여 주는 이정표.',
    },
    'commute.map': {
      name: '접이식 미니맵',
      description: '오늘 지나온 길이 담긴 지도',
      flavorText: '한번 펼치면 원래대로 접는 게 진짜 퀘스트인 지도.',
    },
    'commute.compass': {
      name: '퀘스트 나침반',
      description: '길 위에서 챙긴 방향 탐지 장비',
      flavorText: '가끔은 목적지보다 맛있는 냄새 쪽을 가리키는 나침반.',
    },
    'commute.route': {
      name: '입체 내비게이션',
      description: '오가는 길이 입체로 뜨는 장치',
      flavorText: '경로를 벗어나도 잔소리 대신 새 풍경을 띄워 주는 내비.',
    },
    hard: {
      name: '충전식 손난로',
      description: '애쓴 하루 끝에 쥐는 온기',
      flavorText: '아무 말 없이 손바닥부터 데워 주는 주머니 속 손난로.',
    },
    'hard.dawn': {
      name: '내일 로딩 깃털',
      description: '동틀 무렵 하늘빛이 물든 깃털',
      flavorText: '푹 자는 동안 내일 아침을 미리 데워 두는 깃털.',
    },
    make: {
      name: '취미 스킬 패드',
      description: '취미를 즐기는 시간에 켜는 패드',
      flavorText: '손에 쥐면 시계가 유난히 빨리 가는 패드.',
    },
    'make.frame': {
      name: '스크린샷 액자',
      description: '취미에 푹 빠진 순간을 담은 액자',
      flavorText: '하다 만 것도 명장면으로 저장해 주는 통 큰 액자.',
    },
    care: {
      name: '돌봄 알림 방울',
      description: '누군가를 챙긴 날 울리는 방울',
      flavorText: '챙겨 준 마음이 닿을 때마다 딸랑 울리는 방울.',
    },
    'care.lamp': {
      name: '하트 무드등',
      description: '누군가를 챙긴 시간의 따뜻한 불빛',
      flavorText: '곁을 지킨 만큼 하트 게이지가 환해지는 무드등.',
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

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
      description: '빗소리 들리는 날 곁에 두는 삿갓',
      flavorText: '빗방울이 떨어질 때마다 톡톡 장단을 맞추는 삿갓.',
    },
    'rain.rainbow': {
      name: '오색구름 수정',
      description: '비 온 날 산길에서 만난 무지갯빛 수정',
      flavorText: '비가 산을 다 씻고 간 자리에 구름째 솟아난 수정.',
    },
    meeting: {
      name: '회합의 바둑돌',
      description: '긴 회합 끝에 남은 돌 한 알',
      flavorText: '끝나지 않을 것 같던 회합에서 한 수씩 버틴 끝에 남은 돌.',
    },
    'meeting.scroll': {
      name: '매화 회합록',
      description: '긴 이야기를 받아 적은 두루마리',
      flavorText: '한 줄 적고 한 송이 그리다 보니 매화가 활짝 핀 회합록.',
    },
    'meeting.orb': {
      name: '운해 구슬',
      description: '머리를 맞댄 자리의 맑은 수정구',
      flavorText: '말이 오갈수록 안개가 걷히고 산봉우리가 보이는 구슬.',
    },
    meal: {
      name: '객잔 찐만두',
      description: '객잔에서 챙긴 따끈한 한 끼',
      flavorText: '객잔 주인이 덤으로 얹어 준 따끈한 만두 한 판.',
    },
    'meal.soup': {
      name: '무쇠솥 고깃국',
      description: '고기를 푹 고아 낸 국 한 솥',
      flavorText: '구수한 냄새에 수련하던 이들이 줄줄이 하산하는 고깃국.',
    },
    'meal.rice': {
      name: '댓잎 찰밥',
      description: '댓잎에 싸서 챙긴 든든한 밥',
      flavorText: '끈을 풀면 대숲 향이 훅 올라오는 봇짐 속 찰밥.',
    },
    'meal.box': {
      name: '옻칠 찬합',
      description: '층층이 정성껏 챙겨 담은 한 끼',
      flavorText: '한 층 열 때마다 젓가락이 갈 곳을 잃는 삼단 찬합.',
    },
    'meal.feast': {
      name: '주인장 한턱 접시',
      description: '만두와 고기를 푸짐히 담은 접시',
      flavorText: '에라 모르겠다, 하며 부엌에 있는 걸 몽땅 담아낸 접시.',
    },
    workout: {
      name: '수련 물지게',
      description: '땀 흘린 수련터의 물지게',
      flavorText: '우물에서 수련터까지, 오늘 흘린 땀만큼 가벼워지는 물지게.',
    },
    'workout.shoe': {
      name: '경공 장화',
      description: '걷고 뛰고 움직인 날의 장화',
      flavorText: '신으면 돌계단 앞에서 발이 먼저 들썩이는 장화.',
    },
    'workout.feather': {
      name: '솔바람 깃털',
      description: '한바탕 움직인 뒤 품에 넣은 푸른 깃털',
      flavorText: '땀 식히는 바람에 푸른 산 한 자락이 실려 온 깃털.',
    },
    cafe: {
      name: '운무차 찻잔',
      description: '찻집에서 만난 맑은 찻잔',
      flavorText: '구름 낀 오후의 기운을 맑게 깨우는 청자 찻잔.',
    },
    'cafe.ice': {
      name: '설산 빙수',
      description: '찻집 그늘에서 만난 시원한 빙수',
      flavorText: '숟가락으로 오를수록 봉우리가 낮아지는 빙수.',
    },
    'cafe.mug': {
      name: '청화 찻주전자',
      description: '찻집의 오후를 데우는 주전자',
      flavorText: '한 잔만 더 하자는 말에 못 이기는 척 기울어지는 주전자.',
    },
    rest: {
      name: '달빛 비단베개',
      description: '푹 쉰 날 머리맡에 놓이는 베개',
      flavorText: '베고 누우면 대숲 바람 소리가 들리는 베개.',
    },
    'rest.pillow': {
      name: '모란 방석',
      description: '숨 고르며 쉬어 간 자리의 방석',
      flavorText: '잠깐 앉았다 가려던 이들이 모두 눌러앉은 방석.',
    },
    'rest.mask': {
      name: '폐관 수련 안대',
      description: '눈 붙이고 푹 쉰 날의 안대',
      flavorText: '쓰고 누웠을 뿐인데 다들 수련 중이라며 문을 닫아 주는 안대.',
    },
    'rest.dream': {
      name: '단잠 향유병',
      description: '달게 자고 난 머리맡의 보랏빛 병',
      flavorText: '한 방울이면 베개를 베기도 전에 코부터 골게 되는 향유병.',
    },
    'rest.potion': {
      name: '운기 호리병',
      description: '한숨 돌린 날 맑은 기운이 고인 병',
      flavorText: '흔들면 찰랑찰랑 맑은 소리가 나는 호리병.',
    },
    friend: {
      name: '인연의 매듭',
      description: '함께한 시간을 엮은 매듭',
      flavorText: '함께 웃던 시간을 한 올씩 엮어 맺은 매듭.',
    },
    'friend.cookie': {
      name: '반쪽 월병',
      description: '벗과 반씩 나눠 먹은 월병',
      flavorText: '큰 쪽을 서로 양보하다 차가 다 식어 버린 월병.',
    },
    'friend.stone': {
      name: '길벗의 홍옥',
      description: '좋은 벗과 나눈 온기가 밴 돌',
      flavorText: '집에 와서 보니 벗이 소매에 슬쩍 넣어 둔 붉은 옥.',
    },
    done: {
      name: '완수의 인장',
      description: '해낸 일에 찍는 붉은 인장',
      flavorText: '아무도 모르게 끝낸 일에 꾹 찍어 두는 붉은 인장.',
    },
    'done.scroll': {
      name: '매듭지은 두루마리',
      description: '할 일을 끝까지 적어 넣은 두루마리',
      flavorText: '더 쓸 일이 없으니 붉은 끈으로 질끈 묶어 버린 두루마리.',
    },
    'done.list': {
      name: '할 일 죽간',
      description: '할 일을 한 줄씩 지워 간 대나무 책',
      flavorText: '접을 때마다 나무쪽끼리 달그락달그락 축하해 주는 죽간.',
    },
    'done.silver': {
      name: '구름 자락 깃발',
      description: '해낸 날 처마 끝에 거는 깃발',
      flavorText: '자랑은 쑥스러워 바람에게만 살짝 보여 주는 깃발.',
    },
    'done.seal': {
      name: '금룡 도장',
      description: '일을 마친 날 꺼내 보는 용 도장',
      flavorText: '꾹 찍으면 용이 대신 으쓱해 주는 묵직한 도장.',
    },
    study: {
      name: '먹향 붓',
      description: '서책을 펼친 날의 붓과 벼루',
      flavorText: '한 줄 읽을 때마다 먹 향이 은은히 번지는 붓과 벼루.',
    },
    'study.mark': {
      name: '서책각 책갈피',
      description: '읽던 자리에 끼워 둔 꽃 책갈피',
      flavorText: '졸다가 책을 덮어도 읽던 줄을 콕 집어 주는 책갈피.',
    },
    'study.sky': {
      name: '별 헤는 비급',
      description: '밤하늘에 배움을 적어 둔 두루마리',
      flavorText: '펼쳐 놓고 별을 세다 보면 막힌 대목이 술술 풀리는 비급.',
    },
    tidy: {
      name: '마당 싸리비',
      description: '마당을 쓸고 정돈한 날의 비',
      flavorText: '새벽 마당을 쓸고 나면 마음까지 정돈되는 싸리비.',
    },
    'tidy.laundry': {
      name: '도포 빨랫줄',
      description: '깨끗이 빨아 널어 둔 옷가지',
      flavorText: '바람이 지날 때마다 빈 도포가 저 혼자 수련하는 빨랫줄.',
    },
    'tidy.jar': {
      name: '나비 유리단지',
      description: '말끔해진 선반에 올려 둔 단지',
      flavorText: '선반을 닦다 눈이 마주치면 나비가 반짝 인사하는 단지.',
    },
    day: {
      name: '해돋이 현판',
      description: '아침 한 줄을 적고 거는 현판',
      flavorText: '산문에 걸어 두면 아침 해가 먼저 들렀다 가는 현판.',
    },
    'day.noon': {
      name: '해 품은 옥패',
      description: '해가 높이 뜬 낮을 새긴 옥패',
      flavorText: '한낮의 볕이 그대로 배어 쥐고 있으면 나른해지는 옥패.',
    },
    'day.night': {
      name: '조각달 노리개',
      description: '저녁부터 밤까지를 담은 노리개',
      flavorText: '이불 속에서 하루를 되짚을 때 은은히 흔들리는 조각달.',
    },
    'day.feather': {
      name: '바람 탄 공작 깃',
      description: '하루를 고이 적은 날의 공작 깃',
      flavorText: '풍류객의 삿갓에서 날아와 오늘 쓴 한 줄에 내려앉은 깃.',
    },
    'day.return': {
      name: '마중 등롱',
      description: '하루를 적는 자리를 비추는 등롱',
      flavorText: '저 멀리 발소리만 들려도 흔들흔들 반기는 등롱.',
    },
    commute: {
      name: '산문 출입패',
      description: '길을 나설 때 허리에 차는 패',
      flavorText: '문지기 강아지가 냄새만 맡고도 꼬리를 흔드는 출입패.',
    },
    'commute.sign': {
      name: '객잔 가는 팻말',
      description: '산길 모퉁이에 선 나무 팻말',
      flavorText: '한 고개만 넘으면 따끈한 차가 있다고 귀띔해 주는 팻말.',
    },
    'commute.map': {
      name: '봇짐 속 지도',
      description: '산과 물길을 그려 접어 둔 지도',
      flavorText: '접은 자국마다 다녀온 길이 하나씩 배어 있는 지도.',
    },
    'commute.compass': {
      name: '놋쇠 나침반',
      description: '가고 오는 길에 품은 나침반',
      flavorText: '뚜껑을 딸깍 열면 동네 마실도 먼 길 떠나는 기분이 나는 나침반.',
    },
    'commute.route': {
      name: '강호 유람도',
      description: '오가며 본 풍경을 펼친 두루마리',
      flavorText: '흔한 고갯길도 그려 놓으니 절경이 된 두루마리.',
    },
    hard: {
      name: '황토 등잔',
      description: '긴 하루 끝을 밝혀 준 등잔불',
      flavorText: '신발 벗고 앉는 자리부터 따뜻하게 비춰 주는 등잔.',
    },
    'hard.dawn': {
      name: '봉황의 아침 깃',
      description: '밤을 지나 아침을 물고 온 깃털',
      flavorText: '한 번 흔들면 산 너머 해가 기지개를 켜는 깃털.',
    },
    make: {
      name: '풍류 물감 접시',
      description: '색색의 물감을 풀어 둔 꽃 모양 접시',
      flavorText: '한바탕 놀고 난 흥이 알록달록 그대로 남은 접시.',
    },
    'make.frame': {
      name: '매화 액자',
      description: '흥에 겨운 한때를 담아 건 액자',
      flavorText: '곡조든 글이든 놀이든, 좋아서 한 일이 매화로 피는 액자.',
    },
    care: {
      name: '토닥토닥 금방울',
      description: '누군가를 보살핀 날 따라온 방울',
      flavorText: '품에 안고 토닥이면 딸랑거리다 스르르 조용해지는 방울.',
    },
    'care.lamp': {
      name: '목련 초롱',
      description: '돌보는 손길 곁에 켜 둔 등',
      flavorText: '바람 부는 밤이면 꽃잎을 오므려 불씨를 감싸는 초롱.',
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

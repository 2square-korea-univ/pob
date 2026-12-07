/**
 * 기록의 중심 활동을 고르기 위한 사전 — 줄임말·신조어 풀이와 활동(개념) 표.
 *
 * 묶음 매칭은 낱말 겹침만 보면 여러 일이 섞인 기록에서 짧은 씨앗 하나("퇴근", "뿌듯함")가 낱말 하나로 이긴다.
 * 그래서 먼저 기록에서 활동들을 찾고, 표 순서가 앞선 것을 중심 활동으로 본다. 순서는
 * 몸을 쓴 일 → 울음·아픔 → 그날의 일(사람·일·공부·집안일·취미) → 먹고 마시기 → 잠·쉼 → 기분 → 배경(출퇴근·날씨).
 * 씨앗도 같은 표로 활동을 매기고, 중심 활동이 겹치는 씨앗만 고른다 (library.ts).
 *
 * 키워드 엔진(packages/shared의 ACTIVITIES)은 보상용이라 활동이 12개뿐이고 우선순위가 없어서 따로 둔다.
 */

/** 줄임말·신조어 → 표준 표현. 기록 뒤에 덧붙여서(바꾸지 않고) 원래 낱말도 남긴다 */
const SLANG: [RegExp, string][] = [
  [/오운완/, '운동했다'],
  [/하체|상체|등 ?운동|가슴 ?운동|어깨 ?운동|스쿼트|데드|벤치프레스|덤벨|바벨|(?:^|[^A-Za-z])PT(?:[^A-Za-z]|$)|피티 /i, '근력 운동 헬스'],
  [/헬창|헬장/, '헬스'],
  [/필테/, '필라테스'],
  [/따릉이|라이딩/, '자전거 탔다'],
  [/풋살/, '축구'],
  [/만보|만 보/, '많이 걸었다'],
  [/산에 올|산 ?탔|정상에서/, '등산'],
  [/(?:^|[^가-힣])아아(?:[^가-힣]|$)|아샷추|아메리카노|라떼/, '커피 마심'],
  [/카공/, '카페에서 공부함'],
  [/넷플|넷플릭스|정주행|티빙|디즈니\+/, '넷플 봄'],
  [/(?:^|[^가-힣])(?:롤|겜|배그|발로)(?:[^가-힣]|$|을|하|이|에|만)/, '게임함'],
  [/집콕|방콕|뒹굴/, '집에서 쉼'],
  [/꿀잠/, '푹 잤다'],
  [/혼밥/, '혼자 밥 먹음'],
  [/치맥/, '치킨 맥주'],
  [/남친|여친|남자친구|여자친구|애인/, '연인이랑 데이트'],
  [/조카|애기/, '아이'],
  [/댕댕|강쥐|멍뭉/, '강아지'],
  [/냥이|고영희/, '고양이'],
  [/칼퇴/, '퇴근'],
  [/재택/, '재택근무'],
  [/현타|번아웃|멘붕|멘탈/, '힘들었다'],
  [/개이득|럭키/, '운 좋은 날'],
  [/존맛|JMT|맛도리/i, '맛있었다'],
  [/ㄹㅇ|레알/, '진짜'],
  [/코노|노래방/, '노래방'],
  [/당일치기|바다 보고/, '나들이 다녀옴'],
  [/스케일링/, '치과'],
  [/토익|토플|오픽|모의고사|단어 \d*개? ?외/, '영어 공부함'],
  [/분리수거/, '집안일 함'],
];

/** 기록에 줄임말 풀이를 덧붙인 글 */
export function expandSlang(text: string): string {
  const extra = SLANG.filter(([re]) => re.test(text)).map(([, plain]) => plain);
  return extra.length ? `${text} ${extra.join(' ')}` : text;
}

interface Concept {
  id: string;
  /** 넓은 활동 — '운동했다' 씨앗은 달리기·근력 기록에도 맞는다 */
  parent?: string;
  pattern: RegExp;
  /**
   * 이 활동의 흔한 표현. 기록에 이 활동이 있으면 낱말 맞추기용 글에 덧붙여서, "5km 뛰었다"가 "러닝함" 씨앗을 통째로 담게 한다.
   * 대상이 갈리는 활동(먹은 것, 본 것, 산 것)은 두지 않는다 — "라면 먹음"이 "마라탕 먹음"에 담기지 않게
   */
  plain?: string;
}

/** 표 순서가 중심성 순서다 (앞이 더 중심) */
const CONCEPTS: Concept[] = [
  // 몸을 쓴 일
  { id: 'run', plain: '러닝 달리기 뛰었다 달렸다 조깅', parent: 'workout', pattern: /러닝(?!머신)|런닝(?!머신)|달리기|달렸|달림|조깅|\d+(?:\.\d+)? ?km|\d+ ?분 ?뛰|한강.{0,8}뛰/ },
  { id: 'gym', plain: '헬스 운동 근력 운동', parent: 'workout', pattern: /헬스|근력|러닝머신|웨이트|근육/ },
  { id: 'yoga', plain: '요가', parent: 'workout', pattern: /요가/ },
  { id: 'pilates', plain: '필라테스', parent: 'workout', pattern: /필라테스/ },
  { id: 'hometraining', plain: '홈트 했다', parent: 'workout', pattern: /홈트|플랭크|버피|맨몸 ?운동/ },
  { id: 'stretch', plain: '스트레칭', parent: 'workout', pattern: /스트레칭|폼롤러/ },
  { id: 'swim', plain: '수영', parent: 'workout', pattern: /수영/ },
  { id: 'bike', plain: '자전거 탔다', parent: 'workout', pattern: /자전거/ },
  { id: 'hike', plain: '등산', parent: 'workout', pattern: /등산/ },
  { id: 'soccer', plain: '축구', parent: 'workout', pattern: /축구/ },
  { id: 'racket', parent: 'workout', pattern: /배드민턴|테니스|탁구|스쿼시/ },
  { id: 'climb', parent: 'workout', pattern: /클라이밍|볼더링/ },
  { id: 'workout', plain: '운동했다', pattern: /운동(?!화|장)/ },
  { id: 'pet', pattern: /(?:강아지|고양이|반려)(?! ?(?:사진|영상|짤|굿즈|그림|카페))/ }, // "고양이 사진 정리"는 정리다
  { id: 'walk', plain: '산책했다 걸었다', pattern: /산책|걸었|걷기|걸어서|많이 걸|걸음/ },
  // 울음·아픔
  { id: 'cry', plain: '울었다', pattern: /울었|울음|눈물|울컥|엉엉/ },
  { id: 'dentist', plain: '치과', pattern: /치과/ },
  { id: 'cold', plain: '감기', pattern: /감기|몸살|콧물|기침|열이 ?(?:나|났|올)/ },
  { id: 'headache', plain: '머리 아픔 두통', pattern: /두통|머리가? ?(?:아프|아파|아팠|아픔|지끈)/ },
  { id: 'sick', plain: '아팠다', pattern: /병원|아팠|아프|아픔|아파서|약 ?먹|주사|배탈|체했/ },
  // 그날의 일
  { id: 'childcare', plain: '아이', pattern: /(?:^|[^가-힣])아이(?![스디템콘폰패])|아기|육아|분유|기저귀|어린이집/ },
  { id: 'date', plain: '데이트', pattern: /데이트|연인/ },
  { id: 'interview', pattern: /면접|자소서|서류|이력서|취준|이직/ },
  { id: 'school', pattern: /과제|수업|레포트|기말|중간고사|조별/ },
  { id: 'study', plain: '공부함', pattern: /공부|시험|자격증|기출|스터디|인강|강의/ },
  { id: 'reading', plain: '책 읽음', pattern: /독서|책 ?(?:읽|봤|봄)|(?:^|[^가-힣])책(?:을|이| 한)/ },
  { id: 'presentation', plain: '발표했다', pattern: /발표/ },
  { id: 'meeting', plain: '회의함', pattern: /회의|미팅/ },
  { id: 'parttime', plain: '알바함', pattern: /알바|아르바이트/ },
  { id: 'overtime', pattern: /야근|마감|밤샘|철야/ },
  { id: 'officework', pattern: /재택근무|업무|메일|보고서|엑셀|출장|일 ?많|일했/ },
  { id: 'friend', plain: '친구 만났다', pattern: /친구|동창/ },
  { id: 'family', pattern: /엄마|아빠|부모님|가족|동생|할머니|할아버지|언니|누나|식구/ },
  { id: 'clean', plain: '청소함', pattern: /청소|정리|치웠/ },
  { id: 'dishes', plain: '설거지함', pattern: /설거지/ },
  { id: 'laundry', plain: '빨래함', pattern: /빨래|세탁/ },
  { id: 'chores', pattern: /집안일|분리수거|쓰레기 ?버/ },
  { id: 'grocery', plain: '장 봤다', pattern: /장 ?(?:보|봤|봄)|마트/ },
  { id: 'cook', plain: '요리했다 밥 해 먹음', pattern: /요리|해 ?먹|집밥|반찬|끓여|도시락 ?쌌/ },
  { id: 'music', pattern: /기타|피아노|우쿨렐레|노래방|악기/ },
  { id: 'craft', pattern: /그림|그렸|뜨개|베이킹|공예|만들기/ },
  { id: 'writing', pattern: /일기|글쓰기|블로그|다이어리|필사/ },
  { id: 'game', plain: '게임함', pattern: /게임/ },
  { id: 'video', pattern: /넷플|유튜브|영화|드라마|웹툰|예능/ },
  { id: 'haircut', pattern: /머리 ?(?:자르|잘랐|자름|했)|앞머리|미용실|파마|염색/ },
  { id: 'shopping', pattern: /쇼핑|택배|샀다|샀어|샀음|구매|주문/ },
  { id: 'trip', plain: '나들이 여행', pattern: /여행|나들이|드라이브|소풍/ },
  { id: 'lost', pattern: /잃어버|두고 ?(?:내|왔)|놓고 ?(?:내|왔)|분실/ },
  { id: 'broke', pattern: /떨어뜨|깨뜨|깨졌|쏟았|엎질|고장/ },
  { id: 'late', pattern: /놓쳤|놓침|놓쳐|지각/ },
  { id: 'luck', pattern: /주웠|주움|당첨|운 ?좋|이득|공짜/ },
  { id: 'gift', pattern: /선물/ },
  { id: 'selfcare', pattern: /물 ?\d*(?:리터|잔|L)?.{0,4}마시|다이어트|영양제|팩 ?했|스킨케어/ },
  // 먹고 마시기
  { id: 'cafe', pattern: /커피|카페/ },
  { id: 'snack', pattern: /빵|케이크|디저트|간식|과자|아이스크림|마카롱|쿠키|도넛|떡(?!볶)/ },
  { id: 'meal', pattern: /먹었|먹음|먹고|밥|점심|저녁|아침밥|외식|배달|야식|맛집|라면|맥주|술 /},
  // 잠·쉼
  { id: 'insomnia', plain: '잠 못 잤다', pattern: /잠이 ?안|못 ?잤|못 ?잠|뒤척|밤샜|밤을 ?새|깨서/ },
  { id: 'sleep', plain: '잤다', pattern: /잤다|잤어|잤음|잠들|낮잠|늦잠|푹 ?잤|(?:^|[^가-힣])잠(?:[^가-힣]|$)/ },
  { id: 'rest', plain: '쉬었다 집에서 쉼', pattern: /쉬었|쉼|쉬는 ?날|누워|아무것도 ?(?:안|하기 ?싫)|쉬엄쉬엄/ },
  // 기분
  { id: 'hard', plain: '힘들었다', pattern: /힘들|지쳤|되는 ?일이 ?없|망했|망함|최악|혼났/ },
  { id: 'glad', pattern: /뿌듯|행복|좋았|신났|설렜|설렌|기분 ?좋/ },
  { id: 'tired', plain: '피곤함', pattern: /피곤|졸려|녹초/ },
  { id: 'endure', plain: '버텼다', pattern: /버텼|버팀|버티/ },
  // 배경
  { id: 'commute', pattern: /출근|퇴근|지하철|버스|통근/ },
  { id: 'weather', pattern: /(?:^|[^가-힣])비(?:가|를|(?=[^가-힣]|$))|빗속|빗길|소나기|우산|장마|폭우|(?:^|[^가-힣])눈(?:이)? ?(?:오|옴|왔|내)|더웠|추웠|폭염|한파/ },
];

const ORDER = new Map(CONCEPTS.map((c, i) => [c.id, i]));
const PLAIN = new Map(CONCEPTS.filter((c) => c.plain).map((c) => [c.id, c.plain!]));
const PARENT = new Map(CONCEPTS.filter((c) => c.parent).map((c) => [c.id, c.parent!]));

/** 이 뒤에 오면 하지 않은 일이다 ("러닝 취소", "운동은 쉬는 걸로") */
const NOT_DONE_AFTER = /^[^.!?\n]{0,6}?(?:취소|못 ?했|못 ?함|안 ?했|안 ?함|쉬는 ?걸로|쉬기로|미뤘|빼먹|건너뛰|패스)/;
/** 이 앞에 오면 하지 않은 일이다 ("못 뛰었다", "점심도 못 먹고") */
const NOT_DONE_BEFORE = /(?:못|안) ?$/;

/** 기록의 활동들 — 중심성 순서 (줄임말을 풀어서 본다) */
export function conceptsOf(text: string): string[] {
  const expanded = expandSlang(text);
  const found: string[] = [];
  for (const concept of CONCEPTS) {
    const re = new RegExp(concept.pattern.source, concept.pattern.flags.includes('g') ? concept.pattern.flags : `${concept.pattern.flags}g`);
    for (const m of expanded.matchAll(re)) {
      const start = m.index ?? 0;
      const before = expanded.slice(Math.max(0, start - 3), start);
      const after = expanded.slice(start + m[0].length);
      if (NOT_DONE_BEFORE.test(before) || NOT_DONE_AFTER.test(after)) continue;
      found.push(concept.id);
      break;
    }
  }
  return found;
}

/** 기록에 있는 활동들의 흔한 표현 (낱말 맞추기용) */
export function plainWordsOf(concepts: string[]): string {
  return concepts
    .map((id) => PLAIN.get(id))
    .filter((w): w is string => Boolean(w))
    .join(' ');
}

/** 두 활동이 같은 일로 쳐지는지 — 같거나, 한쪽이 다른 쪽의 넓은 활동이거나 */
export function relatedConcepts(a: string, b: string): boolean {
  return a === b || PARENT.get(a) === b || PARENT.get(b) === a;
}

/** 중심성 순위 (작을수록 중심) */
export function conceptRank(id: string): number {
  return ORDER.get(id) ?? CONCEPTS.length;
}

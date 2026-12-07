/**
 * 번역 묶음 매칭을 재는 기록 60개 (손으로 씀, 개인정보 없음). 긴 기록·여러 일이 섞인 기록·줄임말 기록을 일부러 많이 넣었다.
 * `central`은 사람이 본 이 기록의 중심 활동, `accept`는 그 활동으로 쳐 줄 씨앗 분류(seeds.ts의 CATEGORIES)다.
 * 고른 씨앗의 분류가 accept 안에 있으면 중심 활동이 맞은 것으로 센다 — 매처의 사전과 따로 정한 기준이다.
 */
export interface MatchingRecord {
  text: string;
  central: string;
  accept: string[];
}

const RUN = ['러닝·걷기'];
const GYM = ['헬스·근력'];
const YOGA = ['요가·필라테스·홈트'];
const SPORT = ['수영·자전거·등산·구기'];
const STUDY = ['시험·자격증 공부', '독서·강의·외국어', '학교·과제'];
const SAD = ['힘든 하루', '감정 한 줄'];

export const MATCHING_RECORDS: MatchingRecord[] = [
  // 몸을 쓴 일이 배경(출퇴근·날씨·식사)과 섞인 기록
  { text: '퇴근하고 한강에서 5km 뛰었다. 숨차서 죽는 줄 알았는데 끝까지 완주', central: '달리기', accept: RUN },
  { text: '오운완 하체 조지고 단백질 쉐이크까지 ㄹㅇ 뿌듯', central: '근력 운동', accept: GYM },
  { text: '출근 전에 수영 다녀왔더니 하루 종일 개운했다', central: '수영', accept: SPORT },
  { text: '점심시간에 회사 근처 공원 한 바퀴 걸었음. 날씨 좋았다', central: '걷기', accept: RUN },
  { text: '비 오는데 굳이 헬스장 가서 등 운동함. 사람 없어서 좋았음', central: '근력 운동', accept: GYM },
  { text: '주말에 친구들이랑 산에 올라감. 정상에서 컵라면 먹음', central: '등산', accept: SPORT },
  { text: '퇴근길에 따릉이 타고 집까지 옴. 허벅지 터지는 줄', central: '자전거', accept: SPORT },
  { text: '아침에 요가 30분 하고 출근했다', central: '요가', accept: YOGA },
  { text: 'PT 받았는데 스쿼트만 100개 함. 계단 못 내려감 ㅋㅋ', central: '근력 운동', accept: GYM },
  { text: '필테 가서 코어 털리고 옴', central: '필라테스', accept: YOGA },
  { text: '회사 끝나고 풋살 한 게임 뛰고 치맥', central: '구기', accept: SPORT },
  { text: '만보 걷기 성공. 퇴근할 때 두 정거장 먼저 내려서 걸었다', central: '걷기', accept: RUN },
  { text: '헬스장 등록하고 처음 갔는데 러닝머신 20분 하고 집에 옴', central: '운동', accept: [...GYM, ...RUN] },
  { text: '야근 끝나고 집 와서 홈트 20분. 땀 쫙 빼니까 좀 살 것 같다', central: '홈트', accept: YOGA },

  // 먹고 마시기·놀기 (줄임말 많음)
  { text: '혼밥으로 마라탕 먹음 존맛', central: '외식', accept: ['외식·배달·야식'] },
  { text: '아아 두 잔 수혈하고 겨우 버팀', central: '커피', accept: ['카페·커피·간식'] },
  { text: '카공 4시간 했는데 집중은 1시간', central: '공부', accept: STUDY },
  { text: '넷플 정주행하다 새벽 3시에 잠 ㅋㅋ 갓생은 내일부터', central: '영상', accept: ['취미·게임·영상', '쉼·집콕'] },
  { text: '롤 하다가 다섯 판 내리 짐. 그냥 자야겠다', central: '게임', accept: ['취미·게임·영상'] },
  { text: '집콕하면서 하루 종일 뒹굴뒹굴', central: '쉼', accept: ['쉼·집콕'] },
  { text: '꿀잠 10시간 잤다 개운', central: '잠', accept: ['잠·늦잠·낮잠'] },
  { text: '새벽까지 잠이 안 와서 뒤척이다 출근함', central: '못 잠', accept: ['못 잔 날'] },
  { text: '친구랑 오랜만에 만나서 떡볶이 먹고 코노 감', central: '친구', accept: ['친구'] },
  { text: '남친이랑 영화 보고 파스타 먹음', central: '데이트', accept: ['연애·데이트'] },
  { text: '엄마랑 한 시간 통화했다. 반찬 보내준대', central: '가족', accept: ['가족'] },
  { text: '조카 봐주느라 하루 순삭', central: '아이 돌봄', accept: ['육아', '가족'] },
  { text: '애기가 새벽에 세 번 깨서 비몽사몽으로 출근', central: '아이 돌봄', accept: ['육아', '못 잔 날'] },
  { text: '댕댕이 산책 두 번 시킴', central: '반려동물', accept: ['반려동물'] },
  { text: '냥이가 키보드 위에서 잠들어서 일 못 함 ㅋㅋ', central: '반려동물', accept: ['반려동물'] },
  { text: '칼퇴하고 친구랑 곱창 먹으면서 수다', central: '친구', accept: ['친구'] },

  // 일·공부
  { text: '분기 보고서 마감이라 하루 종일 엑셀만 봤다. 겨우 제출함', central: '마감', accept: ['야근·마감', '회의·발표·보고', '일·직장 일상'] },
  { text: '아침부터 회의 4개 연속. 점심도 못 먹고 퇴근', central: '회의', accept: ['회의·발표·보고'] },
  { text: '팀장님이 퇴근 10분 전에 일 줘서 9시까지 야근함', central: '야근', accept: ['야근·마감'] },
  { text: '발표 망칠까 봐 떨었는데 생각보다 잘 끝남', central: '발표', accept: ['회의·발표·보고'] },
  { text: '재택하면서 밀린 메일 처리하고 회의 두 개', central: '재택 근무', accept: ['일·직장 일상', '회의·발표·보고'] },
  { text: '토익 단어 100개 외우고 모의고사 1회 풀었다', central: '공부', accept: STUDY },
  { text: '기말 과제 마감 직전에 겨우 제출 ㅠㅠ', central: '과제', accept: ['학교·과제'] },
  { text: '알바 마감조 끝나고 편의점 들렀다가 귀가', central: '알바', accept: ['알바·자영업'] },
  { text: '면접 보고 나오는데 다리 풀림. 결과는 다음 주', central: '면접', accept: ['취업·면접·이직'] },
  { text: '서류 또 떨어짐. 그래도 자소서 하나 더 씀', central: '취업 준비', accept: ['취업·면접·이직'] },

  // 집안일
  { text: '주말 대청소. 이불 빨래까지 다 하고 뻗음', central: '청소', accept: ['청소·정리', '빨래·설거지·집안일'] },
  { text: '미루던 냉장고 정리함. 유통기한 지난 소스만 일곱 개 나옴', central: '정리', accept: ['청소·정리'] },
  { text: '설거지 산더미 해치우고 분리수거까지 완료', central: '설거지', accept: ['빨래·설거지·집안일'] },
  { text: '오랜만에 집밥 해 먹음. 된장찌개 성공적', central: '요리', accept: ['집밥·요리'] },
  { text: '마트 가서 장 보고 일주일치 반찬 만듦', central: '요리', accept: ['집밥·요리', '빨래·설거지·집안일', '쇼핑·돈'] },

  // 몸·마음
  { text: '감기 때문에 병원 가서 주사 맞고 하루 종일 누워 있었음', central: '아픔', accept: ['아픔·병원'] },
  { text: '치과 스케일링 받고 옴. 무서웠다', central: '병원', accept: ['아픔·병원'] },
  { text: '두통 때문에 약 먹고 일찍 잠', central: '아픔', accept: ['아픔·병원'] },
  { text: '현타 와서 아무것도 하기 싫은 날', central: '지침', accept: [...SAD, '쉼·집콕'] },
  { text: '하루 종일 멘붕. 되는 일이 하나도 없음', central: '힘든 날', accept: SAD },
  { text: '면접 떨어졌다는 연락 받고 화장실에서 좀 울었다', central: '울음', accept: [...SAD, '취업·면접·이직'] },
  { text: '길 가다 만 원 주움 ㅋㅋ 개이득', central: '좋은 일', accept: ['좋은 일'] },
  { text: '택배로 주문한 키보드 도착. 타건감 미쳤다', central: '택배', accept: ['쇼핑·돈'] },

  // 그 밖
  { text: '지하철 놓쳐서 지각할 뻔. 뛰어서 겨우 세이프', central: '지각할 뻔', accept: ['출근·통근', '실수·분실·소동'] },
  { text: '버스에 우산 두고 내림 ㅠㅠ', central: '분실', accept: ['실수·분실·소동'] },
  { text: '갑자기 소나기 쏟아져서 쫄딱 젖음', central: '비', accept: ['날씨'] },
  { text: '당일치기로 바다 보고 옴. 바람 미쳤음', central: '나들이', accept: ['이동·여행·나들이'] },
  { text: '기타 코드 F 드디어 잡음', central: '기타 연습', accept: ['취미·만들기'] },
  { text: '자기 전에 일기 씀. 세 줄이지만', central: '기록', accept: ['글쓰기·기록'] },
  { text: '물 2리터 마시기 성공. 스트레칭도 함', central: '자기관리', accept: ['자기관리', ...YOGA] },
];

/**
 * 따로 떼어 둔 기록 30개 — 사전(concepts.ts)을 다 고친 뒤에 써서, 이 기록을 보며 사전을 고치지 않았다.
 * 위 60개는 사전을 만들며 본 기록이라 일치율이 높게 나올 수밖에 없어서, 처음 보는 기록에서의 일치율을 따로 잰다.
 */
export const HELDOUT_RECORDS: MatchingRecord[] = [
  { text: '새벽 5시 기상해서 한강 따라 10km 달리고 출근함. 오늘 하루는 길었다', central: '달리기', accept: RUN },
  { text: '점심 굶고 회의 들어갔다가 저녁에 친구 만나서 삼겹살로 보상받음', central: '친구', accept: ['친구', '회의·발표·보고'] },
  { text: '요즘 러닝 크루 들어가서 매주 목요일마다 뛰는 중', central: '달리기', accept: RUN },
  { text: '등원시키고 출근하고 하원시키고 하루 끝', central: '아이 돌봄', accept: ['육아'] },
  { text: '퇴근하고 수영 강습. 자유형 숨쉬기가 아직도 어렵다', central: '수영', accept: SPORT },
  { text: '오늘 데드리프트 개인 기록 갱신. 손바닥에 굳은살', central: '근력 운동', accept: GYM },
  { text: '주말 내내 밀린 드라마 몰아봄', central: '영상', accept: ['취미·게임·영상', '쉼·집콕'] },
  { text: '배달 떡볶이 시켜 먹고 바로 기절', central: '배달', accept: ['외식·배달·야식'] },
  { text: '출근길 지하철에서 졸다가 한 정거장 지나침', central: '출근길 소동', accept: ['출근·통근', '실수·분실·소동'] },
  { text: '오늘 야간 근무라 낮에 자고 밤에 일함', central: '밤 근무', accept: ['야근·마감', '일·직장 일상', '알바·자영업'] },
  { text: '고양이 병원 데려갔는데 예방접종만 하고 옴', central: '반려동물', accept: ['반려동물'] },
  { text: '아들 학예회 보러 반차 쓰고 학교 감', central: '아이', accept: ['육아'] },
  { text: '할머니 댁 가서 김장 도와드림. 허리 아픔', central: '가족', accept: ['가족'] },
  { text: '자격증 시험 접수만 해 놓고 공부는 안 함 ㅋㅋ', central: '공부', accept: STUDY },
  { text: '코딩 테스트 문제 3개 풀었는데 하나만 맞음', central: '공부', accept: [...STUDY, '취업·면접·이직'] },
  { text: '오랜만에 대학 동기들 만나서 새벽까지 수다', central: '친구', accept: ['친구'] },
  { text: '빨래 개고 화장실 청소하고 오후엔 낮잠', central: '집안일', accept: ['청소·정리', '빨래·설거지·집안일'] },
  { text: '비 와서 하루 종일 집에서 뜨개질함', central: '뜨개질', accept: ['취미·만들기'] },
  { text: '월요병 심하게 와서 커피 세 잔 마시고 버팀', central: '커피', accept: ['카페·커피·간식'] },
  { text: '생일이라 친구들이 깜짝 파티 해줌. 감동', central: '친구', accept: ['친구', '좋은 일'] },
  { text: '다이어트 3일차. 저녁은 샐러드로 버팀', central: '자기관리', accept: ['자기관리'] },
  { text: '허리 아파서 정형외과 가서 물리치료 받음', central: '병원', accept: ['아픔·병원'] },
  { text: '밤새 과제하다가 아침 9시 수업 들어감', central: '과제', accept: ['학교·과제', '못 잔 날'] },
  { text: '전 직장 동료랑 커피 한잔하면서 이직 고민 상담', central: '이직 고민', accept: ['취업·면접·이직', '카페·커피·간식', '친구'] },
  { text: '인터넷으로 산 신발 사이즈 안 맞아서 반품 신청', central: '쇼핑', accept: ['쇼핑·돈'] },
  { text: '지갑 놓고 나와서 점심값 동기한테 빌림', central: '분실', accept: ['실수·분실·소동'] },
  { text: '부산 여행 1일차. 바다 보면서 회 먹음', central: '여행', accept: ['이동·여행·나들이'] },
  { text: '아침부터 저녁까지 강의 6개 듣고 녹초', central: '강의', accept: [...STUDY] },
  { text: '피곤해서 그냥 일찍 잠', central: '잠', accept: ['잠·늦잠·낮잠', '감정 한 줄'] },
  { text: '오늘은 별일 없이 평범했다', central: '평범한 날', accept: ['감정 한 줄', '쉼·집콕'] },
];

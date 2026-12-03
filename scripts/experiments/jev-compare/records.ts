import type { StatKey } from '../../../packages/shared/src/index.js';

export interface ExperimentRecord {
  id: string;
  category: string;
  rawText: string;
  /** 'reused' = 문서·테스트에 이미 있는 예시 */
  source: 'reused' | 'new';
  /**
   * 사람이 읽었을 때 분명히 올라야 할 능력치 (실험 작업자 판단, 정답지 아님).
   * 세 방식이 기록 내용을 알아들었는지 거칠게 보는 데만 쓴다.
   */
  expected: StatKey[];
}

export const RECORDS: ExperimentRecord[] = [
  {
    id: 'r01',
    category: '운동',
    rawText: '퇴근하고 한강에서 5km 뛰었다. 숨차서 죽는 줄 알았는데 끝까지 완주!',
    source: 'new',
    expected: ['health', 'will', 'fatigue'],
  },
  {
    id: 'r02',
    category: '공부',
    rawText: '토익 공부 3시간 했다. 리스닝은 아직도 어렵다',
    source: 'new',
    expected: ['intellect', 'will', 'fatigue'],
  },
  {
    id: 'r03',
    category: '업무',
    rawText: '분기 보고서 마감이라 하루 종일 엑셀만 봤다. 겨우 제출함',
    source: 'new',
    expected: ['intellect', 'will', 'fatigue'],
  },
  {
    id: 'r04',
    category: '업무(야근)',
    rawText: '야근하고 늦게 잤어요',
    source: 'reused',
    expected: ['will', 'fatigue'],
  },
  {
    id: 'r05',
    category: '휴식',
    rawText: '오늘은 그냥 푹 쉬고 산책했어요',
    source: 'reused',
    expected: ['recovery', 'health'],
  },
  {
    id: 'r06',
    category: '수면',
    rawText: '주말이라 알람 끄고 12시간 잤다',
    source: 'new',
    expected: ['recovery'],
  },
  {
    id: 'r07',
    category: '친구',
    rawText: '친구랑 카페에서 수다 떨었어요',
    source: 'reused',
    expected: ['social', 'emotion'],
  },
  {
    id: 'r08',
    category: '가족',
    rawText: '엄마 생신이라 오랜만에 온 가족이 모여서 저녁 먹었다',
    source: 'new',
    expected: ['social', 'emotion'],
  },
  {
    id: 'r09',
    category: '취미(모임)',
    rawText: '보드게임 동호회 정모에 처음 나가서 모르는 사람들이랑 4시간 놀았다',
    source: 'new',
    expected: ['social', 'emotion'],
  },
  {
    id: 'r10',
    category: '취미(대회)',
    rawText: '동네 배드민턴 대회 나갔다가 1회전에서 탈락함. 그래도 재밌었다',
    source: 'new',
    expected: ['health', 'emotion', 'will'],
  },
  {
    id: 'r11',
    category: '감정적인 날',
    rawText: '면접 떨어졌다는 연락 받고 화장실에서 좀 울었다. 그래도 저녁은 챙겨 먹음',
    source: 'new',
    expected: ['emotion', 'will', 'recovery'],
  },
  {
    id: 'r12',
    category: '아무것도 안 한 날',
    rawText: '아무것도 안 했다. 하루 종일 누워서 폰만 봄',
    source: 'new',
    expected: ['recovery'],
  },
  {
    id: 'r13',
    category: '여러 활동(문서 대표 예시)',
    rawText: '비 맞으면서 출근하고 회의 3개, 저녁엔 헬스장 갔어요',
    source: 'reused',
    expected: ['health', 'will', 'fatigue'],
  },
  {
    id: 'r14',
    category: '여러 활동',
    rawText: '아침엔 요가, 오후엔 도서관에서 책 읽고, 저녁엔 동생이랑 떡볶이 먹었다',
    source: 'new',
    expected: ['health', 'intellect', 'social'],
  },
  {
    id: 'r15',
    category: '아주 짧은 한 줄',
    rawText: '출근함',
    source: 'new',
    expected: ['will'],
  },
  {
    id: 'r16',
    category: '아주 짧은 한 줄',
    rawText: '버텼다.',
    source: 'new',
    expected: ['will'],
  },
  {
    id: 'r17',
    category: '음성 받아쓰기',
    rawText:
      '오늘아침에 일어나서 출근하는데 지하철이 너무막혀서 지각할뻔햇고 점심은 국밥먹엇고 오후에 팀장님이랑 면담햇는데 생각보다 괜찬았음',
    source: 'new',
    expected: ['will', 'social'],
  },
  {
    id: 'r18',
    category: '신조어·줄임말',
    rawText: '오운완 하체 조지고 단백질 쉐이크까지 ㄹㅇ 뿌듯',
    source: 'new',
    expected: ['health', 'will', 'fatigue'],
  },
  {
    id: 'r19',
    category: '신조어·줄임말',
    rawText: '퇴근하고 넷플 정주행하다 새벽 3시 ㅋㅋ 갓생은 내일부터',
    source: 'new',
    expected: ['emotion', 'recovery'],
  },
  {
    id: 'r20',
    category: '행운(줄임말)',
    rawText: '길 가다 만 원 주움 ㅋㅋ 편의점 복권도 5천 원 당첨',
    source: 'new',
    expected: ['luck', 'emotion'],
  },
];

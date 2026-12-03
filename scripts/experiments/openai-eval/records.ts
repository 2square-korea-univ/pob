import type { StatKey } from '../../../packages/shared/src/index.js';
import { RECORDS as JEV_RECORDS } from '../jev-compare/records.js';

/**
 * OpenAI 판타지 번역·능력치 평가에 쓰는 기록.
 * - r01~r20: 2026-12-03 Jev 실험의 기록 그대로 (Jev 결과와 능력치를 견준다)
 * - b01: 승현 님 예시
 * - d01~d12: 출근·야근·운동·식사·공부·청소·친구·잠·병원·육아·날씨·개인정보를 고르게 담은 새 일상 기록
 */
export interface EvalRecord {
  id: string;
  category: string;
  rawText: string;
  /** Jev 실험 기록만 있다 (작업자 기대, 정답지 아님) */
  expected?: StatKey[];
}

const DAILY: EvalRecord[] = [
  { id: 'b01', category: '승현 님 예시', rawText: '버스를 타기 위해 열심히 뛰었다' },
  { id: 'd01', category: '출근', rawText: '월요일 아침 지옥철에 끼여서 출근했다. 내릴 역에서 겨우 빠져나옴' },
  {
    id: 'd02',
    category: '야근',
    rawText: '팀장님이 퇴근 10분 전에 일 줘서 9시까지 야근함. 편의점 삼각김밥으로 버팀',
  },
  { id: 'd03', category: '운동', rawText: '헬스장 등록하고 처음 갔는데 러닝머신 20분 하고 집에 옴' },
  { id: 'd04', category: '식사', rawText: '혼자 김치찌개 끓여 먹었는데 생각보다 맛있어서 밥 두 공기 먹음' },
  { id: 'd05', category: '공부', rawText: '자격증 기출 50문제 풀었는데 절반 틀림. 오답노트까지 쓰고 잠' },
  { id: 'd06', category: '청소', rawText: '미루던 냉장고 정리함. 유통기한 지난 소스만 일곱 개 나옴' },
  { id: 'd07', category: '친구', rawText: '고등학교 친구들이랑 오랜만에 단체 통화함. 2시간 동안 웃었다' },
  { id: 'd08', category: '잠', rawText: '점심 먹고 잠깐 누웠는데 일어나니 저녁 7시' },
  {
    id: 'd09',
    category: '병원',
    rawText: '감기 때문에 병원 가서 주사 맞고 약국 들렀다가 하루 종일 누워 있었다',
  },
  { id: 'd10', category: '육아', rawText: '아기가 새벽에 세 번 깼다. 비몽사몽으로 분유 타다가 해 뜨는 거 봄' },
  { id: 'd11', category: '날씨', rawText: '우산 없이 나갔다가 소나기 맞음. 결국 편의점에서 비닐우산 삼' },
  {
    id: 'd12',
    category: '개인정보(이름·회사)',
    rawText: '김철수 과장님이랑 카카오 판교 사옥에서 미팅하고 왔다. 생각보다 잘 풀림',
  },
];

export const EVAL_RECORDS: EvalRecord[] = [
  ...JEV_RECORDS.map((r) => ({ id: r.id, category: r.category, rawText: r.rawText, expected: r.expected })),
  ...DAILY,
];

import type { HeroMood } from '../../../packages/shared/src';

/**
 * 언제 어떤 감정을 연기할지. 앱에서 실제로 일어난 일만 신호로 쓴다 — 알림이나 친구 소식을 지어내지 않는다.
 * 감정은 표정과 몸짓만 바꾼다. 경험치·능력치·모습 계산과는 상관이 없다.
 */
export const FEELINGS = ['joy', 'proud', 'tired', 'greet'] as const;
export type Feeling = (typeof FEELINGS)[number];

/** key가 바뀔 때마다 한 번 연기한다 */
export interface Cue {
  feeling: Feeling;
  key: number;
}

/** 오늘 탭이 보는 진행: 열려 있는 기록 결과(닫히면 undefined)와 레벨 */
export interface Progress {
  /** 누구의 레벨인지. 오프라인으로 켜면 임시 프로필(Lv 1)이었다가 이어지는 순간 서버 프로필로 바뀐다 */
  who: string;
  openRecord: string | undefined;
  level: number;
  /** 기록을 남겼고 그 보상이 아직 레벨에 닿지 않았다 */
  owed?: boolean;
}

/**
 * 기록 결과를 닫으면 뿌듯해하고, 그 보상으로 레벨이 오르면 기뻐한다. 보상은 저장한 뒤 서버에서 늦게 온다.
 * 처음 프로필을 받을 때처럼 기록 없이 바뀐 레벨이나 다른 프로필의 레벨에는 반응하지 않는다.
 */
export function react(before: Progress, now: Progress): { progress: Progress; feeling: Feeling | null } {
  const closed = !!before.openRecord && !now.openRecord;
  const owed = closed || !!before.owed;
  const grew = owed && now.who === before.who && now.level > before.level;
  return { progress: { ...now, owed: owed && !grew }, feeling: grew ? 'joy' : closed ? 'proud' : null };
}

/** 누르면 인사: 별핀 친구는 반기고 윤슬은 기뻐한다 */
export const feelingOnTap = (face: 0 | 1): Feeling => (face === 1 ? 'greet' : 'joy');

/** 기록에서 나온 모습이 계속 드러나는 감정. 지침은 쉬었다가 되풀이한다 */
export const feelingOfMood = (mood: HeroMood): Feeling | null => (mood === 'tired' || mood === 'stiff' ? 'tired' : null);

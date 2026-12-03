/**
 * 시안 F 화면들이 같이 쓰는 목업 데이터 — 서버에 아직 없는 것만.
 * 숙련도는 기록 결과(러닝 숙련도 Lv 8 +120), 캐릭터(숙련도 표), 광장(러닝 Lv8, 통기타 Lv3에 맞춰 골랐어요),
 * 계획(활동 고르기)이 함께 본다. 숙련도 판정(Jev)이 들어오면 이 파일을 API로 바꾼다.
 */
import type { StatKey } from '../../packages/shared/src';

export interface SkillMock {
  id: string;
  name: string;
  level: number;
  /** 다음 레벨까지 채운 비율 0~1 */
  progress: number;
  /** 이번 주 얻은 숙련도 (0이면 "쉬는 중") */
  weekGain: number;
  /** 이 취미가 주로 올리는 능력치 */
  stat: StatKey;
  /** 오늘 레벨 업 했는지 */
  leveledUpToday?: boolean;
}

/** 시안 character.html "숙련도 기록에서 자란 취미 4개" */
export const SKILLS: SkillMock[] = [
  { id: 'running', name: '러닝', level: 8, progress: 0.1, weekGain: 200, stat: 'health', leveledUpToday: true },
  { id: 'guitar', name: '통기타', level: 3, progress: 0.55, weekGain: 20, stat: 'emotion' },
  { id: 'cooking', name: '요리', level: 4, progress: 0.3, weekGain: 0, stat: 'recovery' },
  { id: 'english', name: '영어 회화', level: 2, progress: 0.4, weekGain: 35, stat: 'intellect' },
];

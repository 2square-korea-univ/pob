/**
 * 기록 결과의 숙련도 줄 — 숙련도 판정(Jev)이 아직 없어서 목업이다.
 * 공용 목업 SKILLS(src/data/fMock.ts)에서 이 기록에 맞는 취미 하나를 고르고, 오늘 오른 값은 여기 숫자를 쓴다.
 * 판정이 들어오면 이 파일을 서버 응답으로 바꾼다. 맞는 취미가 없으면 줄을 그리지 않는다(없는 성장을 지어내지 않게).
 */
import { SKILLS, SkillMock } from '@/data/fMock';

const MATCH: readonly { id: string; re: RegExp }[] = [
  { id: 'running', re: /뛰었|뛰고|달렸|달리기|러닝|조깅|마라톤|\d+(?:\.\d+)?\s*(?:km|킬로)/ },
  { id: 'guitar', re: /기타|통기타/ },
  { id: 'cooking', re: /요리|레시피|만들어 먹|해 먹/ },
  { id: 'english', re: /영어|회화/ },
];

/** 시안 result.html: 러닝 +120. 나머지는 SKILLS의 주간 값에 맞춘 자리 숫자. */
const GAIN_TODAY: Record<string, number> = { running: 120, guitar: 20, cooking: 15, english: 35 };

export interface SkillToday {
  skill: SkillMock;
  gain: number;
}

export function skillForLine(rawText: string | undefined): SkillToday | null {
  if (!rawText) return null;
  const hit = MATCH.find((m) => m.re.test(rawText));
  const skill = hit ? SKILLS.find((s) => s.id === hit.id) : undefined;
  return skill ? { skill, gain: GAIN_TODAY[skill.id] ?? 0 } : null;
}

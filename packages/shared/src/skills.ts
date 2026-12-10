import { shiftIsoDate } from './date';
import { HOBBIES, hobbiesInText, hobbyOf, isHobbyId, type HobbyId } from './hobbies';
import { PLAN_ACT_TAG_PREFIX, isPlanActKey, type PlanActKey } from './plan';
import { STARTER_RECORD_TAG } from './starterRecord';
import type { StatKey } from './types';
import type { EntryKind } from './undone';

/**
 * 숙련도 — 기록에서 자라는 취미별 레벨 (docs/GAME_SYSTEM.md 21절). 능력치와 함께 성장의 두 기둥이다.
 *
 * 기록 한 건이 쌓는 숙련 경험치(SkillGain)는 기록을 만들 때 한 번 정해 그 기록에 남긴다. 사용자의 숙련도는
 * 저장한 기록의 숙련 경험치를 더한 값이라 따로 저장하지 않는다 — 서버(프로필·광장·퀘스트)와 앱(캐릭터·계획·광장)이
 * 같은 기록에서 같은 함수(skillBook)로 센다. 경험치는 더해지기만 해서 레벨은 깎이지 않는다.
 * 원문은 담지 않는다 — 취미 id와 숫자만.
 */

/** 숫자는 여기서만 고친다 */
export const SKILL_RULES = {
  /** 기록 한 줄이 기르는 취미 수 (원문에 나온 차례로) — 취미를 늘어놓은 한 줄이 여럿을 한꺼번에 올리지 않게 */
  perRecord: 2,
  /** 취미 기록 한 번의 기본 숙련 경험치 */
  base: 30,
  /** 거리·시간·횟수를 적었다 ("5km", "30분", "세 곡") */
  measure: 10,
  /** 애쓴 말 ("끝까지", "처음으로", "연습") */
  effort: 5,
  /** 길게 적었다 — 진솔하게 남긴 기록 */
  long: 5,
  longChars: 30,
  /** 같은 날 같은 취미의 몇 번째 기록인지에 따라 곱한다 (셋째부터는 마지막 값) */
  dayFactors: [1, 0.5, 0.2],
  /** Lv 1 → 2에 드는 숙련 경험치, 그 뒤 레벨마다 더 드는 만큼 — 처음엔 빨리, 뒤로 갈수록 천천히 */
  firstLevelXp: 60,
  levelStep: 30,
  /** "이번 주"(오늘 포함) — 이 안에 자라지 않았으면 "쉬는 중" */
  weekDays: 7,
} as const;

/** 계획 활동 → 숙련도. 계획대로 했다고 답한 기록(plan:<활동> 꼬리표)은 제목을 고쳤어도 그 취미로 센다 */
export const PLAN_ACT_HOBBY: Readonly<Partial<Record<PlanActKey, HobbyId>>> = {
  run: 'running',
  walk: 'walking',
  stretch: 'yoga',
  guitar: 'guitar',
  cook: 'cooking',
};

/** 이 계획 활동이 기르는 숙련도의 지금 레벨 — 계획 활동 고르기에 "러닝 Lv 3". 그 숙련도가 없으면 null */
export function planActSkillLevel(act: PlanActKey, skills: readonly Pick<Skill, 'hobbyId' | 'level'>[]): number | null {
  const hobby = PLAN_ACT_HOBBY[act];
  return (hobby && skills.find((s) => s.hobbyId === hobby)?.level) || null;
}

// ── 기록 한 건 ─────────────────────────────────────────────────

/** 기록 한 건이 기른 숙련도 (adventure.skillGains) */
export interface SkillGain {
  hobbyId: HobbyId;
  /** 이 기록이 더한 숙련 경험치 (같은 날 같은 취미면 줄인 값) */
  xp: number;
  /** 이 기록까지 모은 그 취미의 숙련 경험치 (이 기록 포함) — 기록 결과는 그때의 레벨로 그린다 */
  totalXp: number;
}

/** 숙련도를 세는 기록 — 저장한 기록만 (보상은 저장할 때 들어간다) */
export interface SkillRecord {
  date: string;
  skillGains?: readonly SkillGain[];
}

/**
 * 기록 한 건이 기르는 취미 (원문에 나온 차례, 최대 perRecord개). 예시 기록은 기르지 않는다.
 * kind는 결정기가 정한 기록 종류 — 한 일이 없는 종류("스쿼시 치러 갑니다")는 기르지 않는다 (docs/GAME_SYSTEM.md 23절)
 */
export function hobbiesOfRecord(rawText: string, tags: readonly string[] = [], kind?: EntryKind): HobbyId[] {
  if (tags.includes(STARTER_RECORD_TAG)) return [];
  const found = hobbiesInText(rawText, kind);
  for (const tag of tags) {
    if (!tag.startsWith(PLAN_ACT_TAG_PREFIX)) continue;
    const act = tag.slice(PLAN_ACT_TAG_PREFIX.length);
    const hobby = isPlanActKey(act) ? PLAN_ACT_HOBBY[act] : undefined;
    if (hobby && !found.includes(hobby)) found.push(hobby);
  }
  return found.slice(0, SKILL_RULES.perRecord);
}

const MEASURE =
  /\d+(?:\.\d+)?\s*(?:km|킬로|미터|분|시간|곡|페이지|쪽|장|권|세트|바퀴|라운드)|(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s?(?:시간|바퀴|곡|권|세트|페이지|장)/i;
const EFFORT = /빡세게|빡셌|열심히|끝까지|완주|처음으로|드디어|오래|꾸준히|도전|연습|기록\s?(?:경신|단축)/;

/** 취미 기록 한 번의 숙련 경험치 (줄이기 전) — 기본 + 잰 것 + 애쓴 말 + 길이 */
export function skillXpOf(rawText: string): number {
  return (
    SKILL_RULES.base +
    (MEASURE.test(rawText) ? SKILL_RULES.measure : 0) +
    (EFFORT.test(rawText) ? SKILL_RULES.effort : 0) +
    (rawText.trim().length >= SKILL_RULES.longChars ? SKILL_RULES.long : 0)
  );
}

/**
 * 새 기록이 기르는 숙련도. saved는 이 사용자가 이미 저장한 기록이다 — 그 기록들로 같은 날 몇 번째인지와
 * 이 기록까지의 합을 센다. 취미가 없는 기록(출근·야근·잠·식사·청소)은 빈 배열이다 — 그런 날은 능력치만 오른다.
 */
export function skillGainsFor(
  record: { rawText: string; tags?: readonly string[]; date: string; kind?: EntryKind },
  saved: readonly SkillRecord[],
): SkillGain[] {
  const hobbies = hobbiesOfRecord(record.rawText, record.tags, record.kind);
  if (hobbies.length === 0) return [];
  const base = skillXpOf(record.rawText);
  const factors = SKILL_RULES.dayFactors;
  return hobbies.map((hobbyId) => {
    let total = 0;
    let sameDay = 0;
    for (const r of saved) {
      for (const g of r.skillGains ?? []) {
        if (g.hobbyId !== hobbyId) continue;
        total += g.xp;
        if (r.date === record.date) sameDay += 1;
      }
    }
    const xp = Math.max(1, Math.round(base * factors[Math.min(sameDay, factors.length - 1)]));
    return { hobbyId, xp, totalXp: total + xp };
  });
}

// ── 레벨 ──────────────────────────────────────────────────────

export interface SkillLevel {
  level: number;
  /** 지금 레벨 안에서 모은 숙련 경험치 */
  levelXp: number;
  /** 다음 레벨까지 이 레벨에 드는 숙련 경험치 */
  nextLevelXp: number;
}

/** 모은 숙련 경험치 → 레벨. Lv n → n+1에 firstLevelXp + levelStep × (n − 1)이 든다 */
export function skillLevelOf(totalXp: number): SkillLevel {
  let level = 1;
  let rest = Math.max(0, Math.floor(totalXp));
  let need: number = SKILL_RULES.firstLevelXp;
  while (rest >= need) {
    rest -= need;
    level += 1;
    need = SKILL_RULES.firstLevelXp + SKILL_RULES.levelStep * (level - 1);
  }
  return { level, levelXp: rest, nextLevelXp: need };
}

/** 기록 결과의 숙련도 줄 — 그 기록 때의 레벨, 레벨 업인지, 처음 자란 취미인지 */
export interface SkillGainView extends SkillLevel {
  hobbyId: HobbyId;
  name: string;
  xp: number;
  leveledUp: boolean;
  /** 이 기록으로 처음 생긴 숙련도 */
  isNew: boolean;
  stat: StatKey;
}

export function skillGainView(gain: SkillGain): SkillGainView {
  const now = skillLevelOf(gain.totalXp);
  const before = skillLevelOf(gain.totalXp - gain.xp);
  const hobby = hobbyOf(gain.hobbyId);
  return {
    hobbyId: gain.hobbyId,
    name: hobby.name,
    xp: gain.xp,
    ...now,
    leveledUp: now.level > before.level,
    isNew: gain.totalXp <= gain.xp,
    stat: hobby.stat,
  };
}

// ── 사용자의 숙련도 ────────────────────────────────────────────

/** 숙련도 한 칸 (profile.skills) */
export interface Skill extends SkillLevel {
  hobbyId: HobbyId;
  name: string;
  /** 모은 숙련 경험치 */
  xp: number;
  /** 최근 weekDays일(오늘 포함)에 얻은 것. 0이면 "쉬는 중" — 깎이지 않는다 */
  weekXp: number;
  todayXp: number;
  leveledUpToday: boolean;
  /** 마지막으로 자란 날 (yyyy-mm-dd) */
  lastOn: string;
}

/** 같은 경험치·같은 날이면 사전 차례로 — 화면 차례가 흔들리지 않게 */
const HOBBY_ORDER = new Map<string, number>(HOBBIES.map((h, i) => [h.id, i]));

/** 저장한 기록 → 숙련도 (많이 자란 차례). 서버·앱이 같은 기록이면 같은 값을 낸다 */
export function skillBook(saved: readonly SkillRecord[], today: string): Skill[] {
  const weekFrom = shiftIsoDate(today, -(SKILL_RULES.weekDays - 1));
  const by = new Map<HobbyId, { xp: number; weekXp: number; todayXp: number; lastOn: string }>();
  for (const record of saved) {
    for (const gain of record.skillGains ?? []) {
      if (!isHobbyId(gain.hobbyId)) continue;
      const s = by.get(gain.hobbyId) ?? { xp: 0, weekXp: 0, todayXp: 0, lastOn: '' };
      s.xp += gain.xp;
      if (record.date >= weekFrom && record.date <= today) s.weekXp += gain.xp;
      if (record.date === today) s.todayXp += gain.xp;
      if (record.date > s.lastOn) s.lastOn = record.date;
      by.set(gain.hobbyId, s);
    }
  }
  return [...by.entries()]
    .map(([hobbyId, s]): Skill => {
      const level = skillLevelOf(s.xp);
      return {
        hobbyId,
        name: hobbyOf(hobbyId).name,
        ...level,
        xp: s.xp,
        weekXp: s.weekXp,
        todayXp: s.todayXp,
        leveledUpToday: s.todayXp > 0 && skillLevelOf(s.xp - s.todayXp).level < level.level,
        lastOn: s.lastOn,
      };
    })
    .sort((a, b) => b.xp - a.xp || b.lastOn.localeCompare(a.lastOn) || (HOBBY_ORDER.get(a.hobbyId) ?? 0) - (HOBBY_ORDER.get(b.hobbyId) ?? 0));
}

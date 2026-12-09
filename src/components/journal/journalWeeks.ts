/**
 * 일지 데이터 — 기록(heroRecords: 원문·시각)과 모험(adventures: 경험치·공개 범위)을 entryId로 잇고 주 단위로 묶는다.
 * 줄마다 "그날의 윤슬"은 그 기록까지의 기록으로 다시 계산한다 (docs/design/F-port-plan.md 3장).
 * 순수 함수 — 화면 밖에서도 돌려 볼 수 있게 RN에 기대지 않는다.
 */
import { recordXpOf } from '../../../packages/shared/src';
import { dayNumber, formatDayShort } from '@/components/sheet/recordText';
import {
  classifyRecord,
  computeHeroMood,
  FATIGUE_RULES,
  HERO_MOOD_RULES,
  HeroMood,
  HeroRecord,
  isStarterRecord,
} from '@/services/heroMood';
import type { AdventureResult } from '@/types';
import { parseIsoDateLocal } from '@/utils/date';

export interface JournalRow {
  record: HeroRecord;
  /** 이 기록까지로 계산한 그날의 모습 */
  mood: HeroMood;
  /** 새 계정에 심어 둔 예시 기록 — 모습 계산에서 빠지므로 모습 대신 "예시 기록"으로 보인다 */
  example: boolean;
  /** 저장·공유된 모험 (경험치·공개 범위가 여기서 온다) */
  adventure?: AdventureResult;
  /** 만들었지만 아직 저장하지 않은 모험 */
  pendingId?: string;
  isToday: boolean;
}

export interface JournalWeek {
  /** 그 주 월요일 (yyyy-mm-dd) */
  key: string;
  /** 0 = 이번 주, 1 = 지난주 … */
  weeksAgo: number;
  title: string;
  /** 머리 오른쪽 한 줄: "4일, 경험치 +333" / "11월 27일부터 3일" */
  meta: string;
  /** meta 안에서 숫자로 강조할 부분 ("+333") — 없으면 null */
  metaFigure: string | null;
  days: number;
  xp: number;
  /** 최근순 */
  rows: JournalRow[];
}

function mondayOf(isoDate: string): number {
  const n = dayNumber(isoDate);
  const weekday = parseIsoDateLocal(isoDate).getDay(); // 0 = 일
  return n - ((weekday + 6) % 7);
}

function isoFromDayNumber(n: number): string {
  const d = new Date(n * 86_400_000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function chronological(a: HeroRecord, b: HeroRecord): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  const ca = a.createdAt ?? '';
  const cb = b.createdAt ?? '';
  if (ca !== cb) return ca < cb ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function weekTitle(weeksAgo: number, mondayIso: string): string {
  if (weeksAgo === 0) return '이번 주';
  if (weeksAgo === 1) return '지난주';
  if (weeksAgo <= 4) return `${weeksAgo}주 전`;
  return `${formatDayShort(mondayIso)} 주`;
}

/** 규칙이 보는 가장 긴 창 (피로도 10일) — 그보다 오래된 기록은 그날 모습에 영향이 없다 */
const LOOKBACK_DAYS = Math.max(
  FATIGUE_RULES.windowDays,
  HERO_MOOD_RULES.steadyWindowDays,
  HERO_MOOD_RULES.workWindowDays,
  HERO_MOOD_RULES.heartyWindowDays,
  HERO_MOOD_RULES.noExerciseDays,
);

export function buildJournal({
  records,
  adventures,
  pending,
  today,
}: {
  records: readonly HeroRecord[];
  adventures: readonly AdventureResult[];
  pending: AdventureResult | null;
  today: string;
}): JournalWeek[] {
  // 분류는 한 번만 (줄마다 모습을 다시 계산해도 키워드를 다시 돌리지 않게)
  const sorted = records
    .filter((r) => dayNumber(r.date) <= dayNumber(today))
    .map((r) => ({ ...r, signals: r.signals ?? classifyRecord(r) }))
    .sort(chronological);

  const byEntry = new Map(adventures.map((a) => [a.entryId, a]));

  const rows: JournalRow[] = [];
  let start = 0;
  sorted.forEach((record, i) => {
    const day = dayNumber(record.date);
    while (dayNumber(sorted[start].date) < day - LOOKBACK_DAYS) start += 1;
    const isToday = record.date === today;
    // 그 기록 직후의 모습 — 피로도도 그 기록을 쓴 시각으로 잰다 (now를 넘기지 않으면 마지막 기록 직후)
    const mood = computeHeroMood({ records: sorted.slice(start, i + 1), today: record.date }).mood;
    const adventure = byEntry.get(record.id);
    rows.push({
      record,
      mood,
      example: isStarterRecord(record),
      adventure,
      pendingId: !adventure && pending?.entryId === record.id ? pending.id : undefined,
      isToday,
    });
  });

  const thisMonday = mondayOf(today);
  const weeks = new Map<number, JournalRow[]>();
  for (const row of rows) {
    const monday = mondayOf(row.record.date);
    weeks.set(monday, [...(weeks.get(monday) ?? []), row]);
  }

  return [...weeks.entries()]
    .sort(([a], [b]) => b - a)
    .map(([monday, weekRows]) => {
      const weeksAgo = Math.round((thisMonday - monday) / 7);
      const dates = [...new Set(weekRows.map((r) => r.record.date))].sort();
      const days = dates.length;
      // 실제로 오른 경험치만 — 예시 기록의 경험치는 프로필에 들어간 적이 없어 합에서 뺀다 (줄에는 예시로 보인다)
      const xp = weekRows.reduce((sum, r) => sum + (r.adventure && !r.example ? recordXpOf(r.adventure) : 0), 0);
      const mondayIso = isoFromDayNumber(monday);
      const thisWeek = weeksAgo === 0;
      return {
        key: mondayIso,
        weeksAgo,
        title: weekTitle(weeksAgo, mondayIso),
        meta: thisWeek ? (xp > 0 ? `${days}일, 경험치 ` : `${days}일 기록`) : `${formatDayShort(dates[0])}부터 ${days}일`,
        metaFigure: thisWeek && xp > 0 ? `+${xp}` : null,
        days,
        xp,
        rows: [...weekRows].reverse(),
      };
    });
}

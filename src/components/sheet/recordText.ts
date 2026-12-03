/**
 * 기록을 화면 글로 옮기는 순수 함수들 — 캐릭터("이렇게 된 이유", 모습 아래 한 줄)와 일지(줄마다 시각)가 같이 쓴다.
 * 원문(rawText)은 소유자 화면에서만 쓴다. 공유 카드·광장으로 내보내는 글에는 쓰지 않는다.
 * 카피 톤: 사실만 담담히. 진단·비교·낙인 없이, 지친 모습도 "돌아오는 길"과 함께.
 */
import {
  HERO_MOOD_COPY,
  HERO_MOOD_RULES,
  HeroMood,
  HeroMoodResult,
  HeroRecord,
} from '@/services/heroMood';
import { parseIsoDateLocal } from '@/utils/date';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const;
const COUNT_WORDS = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열'] as const;

/** yyyy-mm-dd → 일 번호 (서머타임에 흔들리지 않게 UTC로 센다) */
export function dayNumber(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

/** 1~10은 "두 번"처럼 한글로, 그 위는 숫자로 */
export function countWord(n: number): string {
  return n >= 1 && n < COUNT_WORDS.length ? COUNT_WORDS[n] : String(n);
}

/** 하루·이틀·사흘, 그 위는 "n일" */
export function daysWord(n: number): string {
  return ['', '하루', '이틀', '사흘'][n] ?? `${n}일`;
}

/** 1,389 처럼 세 자리마다 쉼표 (Hermes Intl 차이를 피하려고 직접) */
export function formatNumber(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** "12월 2일 수요일" */
export function formatDayLong(isoDate: string): string {
  const d = parseIsoDateLocal(isoDate);
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${WEEKDAYS[d.getDay()]}요일`;
}

/** "12월 2일" */
export function formatDayShort(isoDate: string): string {
  const d = parseIsoDateLocal(isoDate);
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
}

/** "오후 9:12" — createdAt이 없거나 읽을 수 없으면 null */
export function formatClock(createdAt?: string): string | null {
  if (!createdAt) return null;
  const t = new Date(createdAt);
  if (Number.isNaN(t.getTime())) return null;
  const h = t.getHours();
  const half = h < 12 ? '오전' : '오후';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${half} ${h12}:${String(t.getMinutes()).padStart(2, '0')}`;
}

/** 기록 시각: 오늘이면 "오늘 오후 9:12", 아니면 "12월 2일 수요일 오후 11:40" (시안 일지·이유 카드) */
export function formatRecordWhen(record: HeroRecord, today: string): string {
  const day = record.date === today ? '오늘' : formatDayLong(record.date);
  const clock = formatClock(record.createdAt);
  return clock ? `${day} ${clock}` : day;
}

/** 여러 날을 한 줄로: "12월 1일과 2일", "11월 28일부터 오늘까지" */
export function formatDateRange(dates: readonly string[], today: string): string {
  const unique = [...new Set(dates)].sort();
  if (unique.length === 0) return '';
  const label = (iso: string) => (iso === today ? '오늘' : formatDayShort(iso));
  if (unique.length === 1) return label(unique[0]);
  const first = unique[0];
  const last = unique[unique.length - 1];
  if (unique.length === 2) {
    const [fy, fm] = first.split('-');
    const [ly, lm, ld] = last.split('-');
    // 같은 달이면 뒤 날짜는 "2일"만 ("12월 1일과 2일")
    const tail = last === today ? '오늘' : fy === ly && fm === lm ? `${Number(ld)}일` : formatDayShort(last);
    return `${label(first)}과 ${tail}`;
  }
  return `${label(first)}부터 ${label(last)}까지`;
}

/** 오늘·어제·그저께·n일 전 */
function dayWord(isoDate: string, today: string): string {
  const ago = dayNumber(today) - dayNumber(isoDate);
  if (ago <= 0) return '오늘';
  if (ago === 1) return '어제';
  if (ago === 2) return '그저께';
  return `${ago}일 전`;
}

const PLACE = /(한강|공원|산책로|운동장|헬스장|체육관|수영장|둘레길)/;

/**
 * 운동 기록에서 짧은 이름 하나: "한강 5km", "걸은 20분", "러닝".
 * 지금은 키워드로 뽑는다 — Jev가 활동을 나눠 주면 그 결과로 바꾼다.
 */
export function exerciseBit(text: string): string {
  const place = text.match(PLACE)?.[1];
  const km = text.match(/(\d+(?:\.\d+)?)\s*(?:km|킬로)/i)?.[1];
  if (km) return place ? `${place} ${km}km` : `${km}km`;
  const minutes = text.match(/(\d+)\s*분/)?.[1];
  const walked = /걷|걸었|걸어|산책/.test(text);
  if (minutes) return walked ? `걸은 ${minutes}분` : `운동 ${minutes}분`;
  if (/산책/.test(text)) return '산책';
  if (walked) return '걷기';
  if (/뛰|러닝|조깅/.test(text)) return '러닝';
  if (/요가/.test(text)) return '요가';
  if (/수영/.test(text)) return '수영';
  if (/자전거/.test(text)) return '자전거';
  if (/스트레칭/.test(text)) return '스트레칭';
  return '운동';
}

/** 최근순 근거 기록 중 가장 최근 것 */
function latest(evidence: readonly HeroRecord[]): HeroRecord | undefined {
  return evidence[0];
}

function evidenceDays(evidence: readonly HeroRecord[]): number {
  return new Set(evidence.map((r) => r.date)).size;
}

/**
 * 모습 아래 한 줄 이유 (캐릭터 화면 모습 태그 옆): "오늘 한강 5km 덕분이에요".
 * 근거가 없는 모습(기록 없음·피로도·기본)은 돌아오는 길을 쓴다.
 */
export function moodReasonLine(result: HeroMoodResult, today: string): string {
  const r = HERO_MOOD_RULES;
  const top = latest(result.evidence);
  switch (result.rule) {
    case 'recover':
    case 'steady-active':
      return top ? `${dayWord(top.date, today)} ${exerciseBit(top.rawText ?? '')} 덕분이에요` : HERO_MOOD_COPY[result.mood].wayBack;
    case 'overwork':
      return allLateWork(result.evidence) ? '야근이 이어졌어요' : '일한 날이 이어졌어요';
    case 'hearty':
      return `${daysWord(r.heartyDays)} 든든하게 먹었어요`;
    case 'no-exercise':
      return `${r.noExerciseDays}일째 몸 쓸 일이 적었어요`;
    case 'away':
      return result.facts.daysSinceLast !== null
        ? `${result.facts.daysSinceLast}일 동안 푹 쉬었어요`
        : HERO_MOOD_COPY[result.mood].wayBack;
    default:
      return HERO_MOOD_COPY[result.mood].wayBack;
  }
}

function allLateWork(evidence: readonly HeroRecord[]): boolean {
  return evidence.length > 0 && evidence.every((e) => /야근/.test(e.rawText ?? ''));
}

/** 근거 기록 여러 개를 한 줄로 (원문을 옮기지 않고 사실만) */
function summarize(result: HeroMoodResult): string {
  const r = HERO_MOOD_RULES;
  const n = result.evidence.length;
  switch (result.rule) {
    case 'overwork':
      return allLateWork(result.evidence)
        ? `야근을 ${countWord(n)} 번 기록했어요`
        : `일한 기록이 ${countWord(n)} 번 이어졌어요`;
    case 'high-fatigue':
      return '많이 움직인 날이 이어졌어요';
    case 'hearty':
      return `든든하게 먹은 날이 ${daysWord(evidenceDays(result.evidence))} 이어졌어요`;
    case 'no-exercise':
      return `${r.noExerciseDays}일 동안 운동 기록이 없었어요`;
    case 'steady-active':
      return `최근 일주일 운동을 ${countWord(result.facts.exercise7)} 번 기록했어요`;
    case 'recover':
      return `오늘 운동을 ${countWord(n)} 번 기록했어요`;
    case 'away':
      return result.facts.daysSinceLast !== null ? `${result.facts.daysSinceLast}일 동안 푹 쉬었어요` : '한동안 푹 쉬었어요';
    case 'no-records':
      return '아직 남긴 기록이 없어요';
    case 'default':
      return '무리한 날 없이 지내고 있어요';
  }
}

export interface TrailStep {
  key: string;
  mood: HeroMood;
  /** "12월 1일과 2일", "오늘 오후 9:12" — 없으면 빈 문자열 */
  when: string;
  text: string;
  /** 원문을 그대로 옮긴 줄인지 (따옴표로 감싼다) */
  quoted: boolean;
  /** 지금 모습으로 이어진 마지막 줄 (굵은 글자) */
  now: boolean;
  /** 오늘 기록이 든 줄 (연두 태그 — 연두는 오늘 것에만) */
  today: boolean;
}

function groupStep(result: HeroMoodResult, today: string, now: boolean): TrailStep {
  const dates = formatDateRange(
    result.evidence.map((e) => e.date),
    today,
  );
  return {
    key: `${now ? 'now' : 'was'}-${result.rule}`,
    mood: result.mood,
    // 오래 쉰 모습은 그 기록 때문이 아니라 그 뒤로 비어 있어서 — "11월 25일 뒤로"
    when: result.rule === 'away' && dates ? `${dates} 뒤로` : dates,
    text: summarize(result),
    quoted: false,
    now,
    today: result.evidence.some((e) => e.date === today),
  };
}

/**
 * "이렇게 된 이유" 길 (docs/design/F-port-plan.md 3장 "화면이 쓰는 법").
 * - 개운한 회복: 지쳐 있던 이유(previous.evidence) → 오늘 운동(evidence) 두 줄.
 * - 그 밖: 근거가 한 줄이면 원문 그대로, 여러 줄이면 한 줄로 묶는다.
 */
export function moodTrail(result: HeroMoodResult, today: string): TrailStep[] {
  const steps: TrailStep[] = [];
  if (result.rule === 'recover' && result.previous) steps.push(groupStep(result.previous, today, false));

  const top = latest(result.evidence);
  const quoteOne =
    top?.rawText && result.rule !== 'away' && (result.evidence.length === 1 || result.rule === 'recover');
  if (top && quoteOne) {
    steps.push({
      key: `now-${top.id}`,
      mood: result.mood,
      when: formatRecordWhen(top, today),
      text: top.rawText ?? '',
      quoted: true,
      now: true,
      today: top.date === today,
    });
  } else {
    steps.push(groupStep(result, today, true));
  }
  return steps;
}

/** 원문 한 줄을 시안처럼 둥근 따옴표로 */
export function quote(text: string): string {
  return `“${text}”`;
}

/** 여섯 모습이 언제 되는지 — 숫자는 HERO_MOOD_RULES에서만 가져온다. 겹치면 위에서부터. */
export function moodConditions(): { mood: HeroMood; when: string }[] {
  const r = HERO_MOOD_RULES;
  return [
    { mood: 'rest', when: `아직 기록이 없거나, 마지막 기록 뒤 ${r.awayAfterDays}일 넘게 지났을 때` },
    { mood: 'recover', when: '지쳐 있음·찌뿌둥·든든하고 느긋일 때 오늘 운동을 기록하면, 그날 하루' },
    {
      mood: 'tired',
      when: `최근 ${r.workWindowDays}일 기록 중 일한 기록이 절반을 넘을 때, 또는 피로도가 ${r.tiredFatigue} 이상일 때`,
    },
    { mood: 'full', when: `최근 ${r.heartyWindowDays}일 모두 든든하게 먹었다고 썼을 때` },
    {
      mood: 'stiff',
      when: `최근 ${r.steadyWindowDays}일 중 ${r.steadyDays}일 이상 기록했는데, ${r.noExerciseDays}일 동안 운동 기록이 없을 때`,
    },
    {
      mood: 'lively',
      when: `꾸준히 기록하며 일주일에 운동을 ${r.livelyExercise}번 이상 했을 때, 그리고 위에 걸리지 않는 평소`,
    },
  ];
}

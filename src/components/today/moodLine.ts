import { HERO_MOOD_COPY, HeroMoodResult } from '@/services/heroMood';
import { parseIsoDateLocal } from '@/utils/date';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const;

/** 'yyyy-mm-dd' → '12월 3일 목요일' (오늘 화면 위쪽) */
export function formatTodayHeading(isoDate: string): string {
  const d = parseIsoDateLocal(isoDate);
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${WEEKDAYS[d.getDay()]}요일`;
}

function daysBetween(from: string, to: string): number {
  return Math.round((parseIsoDateLocal(to).getTime() - parseIsoDateLocal(from).getTime()) / 86_400_000);
}

function dayWord(date: string, today: string): string {
  const n = daysBetween(date, today);
  if (n <= 0) return '오늘';
  if (n === 1) return '어제';
  if (n === 2) return '그저께';
  return `${n}일 전`;
}

const MOVES: readonly [RegExp, string][] = [
  [/뛰었|뛰고|달렸|달리기|러닝|조깅|마라톤/, '뛴'],
  [/걸었|걷기|걸어|산책/, '걸은'],
  [/자전거|라이딩/, '자전거 탄'],
  [/수영/, '수영한'],
  [/스트레칭|요가|필라테스/, '몸 푼'],
];
const AMOUNT = /(\d+(?:\.\d+)?)\s*(km|킬로|분|시간)/;

/** 운동 기록 한 줄 → '걸은 20분', '뛴 5km', '움직인' */
function movedPhrase(text: string): string {
  const verb = MOVES.find(([re]) => re.test(text))?.[1] ?? '움직인';
  const amount = text.match(AMOUNT);
  if (!amount) return verb;
  return `${verb} ${amount[1]}${amount[2] === '킬로' ? 'km' : amount[2]}`;
}

/**
 * 모습 태그 옆 한 줄.
 * - 꾸준히 움직여서 활기(steady-active), 오늘 운동으로 개운한 회복(recover): 가장 최근 근거 기록으로
 *   "어제 걸은 20분 덕분이에요" / "오늘 뛴 5km 덕분이에요".
 * - 그 밖의 모습(푹 쉬는 중·지쳐 있음·찌뿌둥·든든하고 느긋, 근거 없는 활기): 돌아오는 길(wayBack).
 *   지친 까닭을 짚는 대신 돌아오는 길을 보여 준다 — 시안 흐름 녹화(f-flow.mp4)의 지쳐 있음 화면과 같다.
 * 원문 조각(동사·거리)을 쓰므로 소유자 화면에서만 쓴다.
 */
export function moodReasonLine(result: HeroMoodResult, today: string): string {
  const copy = HERO_MOOD_COPY[result.mood];
  if (result.rule !== 'steady-active' && result.rule !== 'recover') return copy.wayBack;
  const latest = result.evidence[0];
  if (!latest) return copy.wayBack;
  return `${dayWord(latest.date, today)} ${movedPhrase(latest.rawText ?? '')} 덕분이에요`;
}

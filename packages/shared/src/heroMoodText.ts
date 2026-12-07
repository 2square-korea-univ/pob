import { sleptIn } from './fatigue';
import { classifyRecord, HERO_MOOD_COPY, HeroMoodResult } from './heroMood';

/**
 * 모습 태그 옆 이유 한 줄 — 오늘 화면과 캐릭터 화면이 같이 쓴다.
 * 원문 조각(활동·거리·장소)을 쓰므로 소유자 화면에서만 쓴다. 공유 카드·광장으로 내보내지 않는다.
 */

function dayNumber(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

/** 오늘·어제·그저께·n일 전 */
export function relativeDayWord(isoDate: string, today: string): string {
  const ago = dayNumber(today) - dayNumber(isoDate);
  if (ago <= 0) return '오늘';
  if (ago === 1) return '어제';
  if (ago === 2) return '그저께';
  return `${ago}일 전`;
}

/** [알아보는 말, 양 앞에 붙는 꾸밈말, 양이 없을 때 이름] */
const MOVES: readonly [RegExp, string, string][] = [
  [/뛰었|뛰고|달렸|달리기|러닝|조깅|마라톤/, '뛴', '러닝'],
  [/산책/, '걸은', '산책'],
  [/걸었|걷기|걸어|걷고/, '걸은', '걷기'],
  [/자전거|라이딩/, '자전거 탄', '자전거'],
  [/수영/, '수영한', '수영'],
  [/요가/, '몸 푼', '요가'],
  [/스트레칭|필라테스/, '몸 푼', '스트레칭'],
];
const PLACE = /(한강|공원|산책로|운동장|헬스장|체육관|수영장|둘레길)/;
const KM = /(\d+(?:\.\d+)?)\s*(?:km|킬로)/i;
const TIME = /(\d+(?:\.\d+)?)\s*(분|시간)/;

/**
 * 운동 기록 한 줄 → 짧은 이름: "한강 5km", "뛴 5km", "걸은 20분", "운동 30분", "산책", "운동".
 * 지금은 키워드로 뽑는다 — Jev가 활동을 나눠 주면 그 결과로 바꾼다.
 */
export function exercisePhrase(text: string): string {
  const move = MOVES.find(([re]) => re.test(text));
  const km = text.match(KM)?.[1];
  if (km) {
    const place = text.match(PLACE)?.[1];
    if (place) return `${place} ${km}km`;
    return move ? `${move[1]} ${km}km` : `${km}km`;
  }
  const time = text.match(TIME);
  if (time) return `${move ? move[1] : '운동'} ${time[1]}${time[2]}`;
  return move ? move[2] : '운동';
}

/**
 * 쉰 기록 한 줄 → 짧은 이름: "낮잠", "푹 잔", "푹 쉰" ("오늘 푹 잔 덕분이에요").
 * 원문을 옮기지 않고 무엇으로 쉬었는지만 말한다.
 */
export function restPhrase(text: string): string {
  if (/낮잠/.test(text)) return '낮잠';
  if (sleptIn(text)) return '푹 잔'; // "못 잤다"·밤샘은 잔 것이 아니다 (피로도와 같은 판정)
  return '푹 쉰';
}

/**
 * 모습 태그 옆 한 줄.
 * - 꾸준히 움직여서 활기(steady-active), 오늘 운동이나 쉼으로 개운한 회복(recover): 가장 최근 근거 기록으로
 *   "어제 걸은 20분 덕분이에요" / "오늘 한강 5km 덕분이에요" / "오늘 푹 잔 덕분이에요".
 * - 그 밖의 모습(푹 쉬는 중·지쳐 있음·찌뿌둥·든든하고 느긋, 근거 없는 활기): 돌아오는 길(wayBack).
 *   지친 까닭(야근·피로도 등)을 짚지 않고 돌아오는 길만 보여 준다.
 */
export function moodReasonLine(result: HeroMoodResult, today: string): string {
  const copy = HERO_MOOD_COPY[result.mood];
  if (result.rule !== 'steady-active' && result.rule !== 'recover') return copy.wayBack;
  const latest = result.evidence[0];
  if (!latest) return copy.wayBack;
  const text = latest.rawText ?? '';
  const kinds = (latest.signals ?? classifyRecord(latest)).kinds;
  const phrase = kinds.includes('exercise') ? exercisePhrase(text) : restPhrase(text);
  return `${relativeDayWord(latest.date, today)} ${phrase} 덕분이에요`;
}

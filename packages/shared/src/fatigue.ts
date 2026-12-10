import { activityText, extractActivities } from './adventureEngine';
import type { HeroRecord } from './heroMood';
import { isStarterRecord } from './starterRecord';
import { deedTextOf } from './undone';
import { themedLoot } from './themes';
import type { LootSlot, TitleSlot } from './themes/slots';
import type { ThemeText } from './themes/types';
import type { AdventureResult } from './types';

/**
 * 피로도 — 최근 기록과 지금 시각으로 정하는 보조 지표 (0~100, docs/GAME_SYSTEM.md 19절).
 *
 * - 벌이 아니라 애쓴 흔적이다. 경험치·능력치·별가루를 깎지 않고, 높아도 경고하지 않는다.
 * - 저장하지 않는다. 같은 기록과 같은 시각이면 언제나 같은 값이라, 서버(profile.fatigue)·앱(윤슬 모습)·
 *   오프라인이 이 함수 하나를 쓴다.
 * - 애쓴 기록(야근·업무·밤샘·힘든 운동·회의·공부·출퇴근·스스로 쓴 고단함)은 올리고,
 *   잠·쉼·몸 돌봄·가벼운 몸풀기와 지나간 시간은 내린다.
 * - 스타터 예시 기록은 세지 않는다 (모습 계산과 같다).
 */

/** 숫자는 여기서만 고친다. 표는 docs/GAME_SYSTEM.md 19절 */
export const FATIGUE_RULES = {
  /** 아무 기록 없이 이만큼 지나면 반으로 (시간). 밤사이에도, 하루 안에서도 조금씩 내려간다 */
  halfLifeHours: 36,
  /** 이보다 오래된 기록은 보지 않는다 (날). 10일이면 남은 몫이 1%도 안 된다 */
  windowDays: 10,
  /** 기록 하나가 올리는 최대 — 기록 하나로는 지쳐 있음(70)이 되지 않는다 */
  recordMax: 45,
  /** 기록 하나가 더하는 몫. 한 기록에 여럿이면 더한다 (recordMax까지) */
  load: {
    overtime: 38, // 야근·잔업·당직
    allNighter: 30, // 밤샘·철야
    hardExercise: 16, // 마라톤·등산·10km 넘게·두 시간 넘게·빡세게
    work: 14, // 업무·마감·근무·보고서
    shortSleep: 14, // 못 잤다·잠을 설쳤다·늦게 잤다
    meeting: 8,
    study: 8,
    worn: 8, // 피곤·지쳤·힘들 (스스로 쓴 고단함)
    exercise: 6, // 운동·러닝·헬스
    commute: 4,
  },
  /** 잠·쉼·돌봄: 그때까지 쌓인 피로도에 곱한다 (셋 중 가장 센 것 하나) */
  relief: {
    sleep: 0.5,
    rest: 0.7, // 쉬었다·낮잠·뒹굴
    care: 0.8, // 목욕·마사지·명상
  },
  /** 산책·스트레칭·요가 같은 가벼운 몸풀기: 이만큼 뺀다 */
  light: 6,
  /** 피로도가 from 이상이면 회복 드랍(회복 칸 전리품·칭호)이 chance만큼, maxAt에서 maxChance까지 오른다 */
  recoveryDrop: { from: 60, chance: 0.15, maxAt: 90, maxChance: 0.3 },
} as const;

// ── 기록 하나가 하는 일 ───────────────────────────────────────

/** 기록 하나가 피로도에 하는 일 */
export interface FatigueEffect {
  /** 더하는 몫 (0~recordMax) */
  load: number;
  /** 그때까지 쌓인 피로도에 곱하는 값 (잠 0.5 · 쉼 0.7 · 돌봄 0.8, 없으면 1) */
  relief: number;
  /** 가벼운 몸풀기로 빼는 값 */
  light: number;
}

const OVERTIME = /야근|잔업|당직|특근|(?:새벽|밤늦게|늦게)까지 ?(?:일|근무|작업|업무)/;
const WORK = /업무|마감|프로젝트|일이 많|일했|근무|보고서|일하고|일하느라/;
const ALL_NIGHTER = /밤샜|밤새|밤샘|밤을 ?새|철야|날밤|한숨도 못/;
const SHORT_SLEEP =
  /못 ?잤|못 ?자(?:고|서|는)|잠을 ?(?:설쳤|설치|못)|잠 ?못 ?(?:잤|잠|들|자)|잠이 ?안 ?(?:와|왔|옴|오)|늦게 ?잤|새벽에 ?잤|새벽 ?\d ?시(?:에|쯤|넘어|가 넘어)? ?(?:잤|잠들)/;
const MEETING = /회의|미팅|발표|면접/;
const STUDY = /공부|강의|과제|시험|스터디|자격증|인강/;
const WORN = /피곤|지쳤|지친|지쳐|녹초|기진|고단|힘들|뻗었|진이 ?빠|기운이 ?없|방전/;
/** "안 피곤했다", "힘들지 않았다", "덜 지쳤다" — 지침의 반대 뜻은 지우고 본다 */
const WORN_NOT = /(?:안|덜)\s*(?:피곤|힘들|지치|지쳤|지쳐|지친|고단)|(?:피곤하|힘들|지치|고단하)지\s*(?:않|안)/g;
const HARD_EXERCISE =
  /마라톤|하프 ?코스|풀코스|철인|등산|산행|크로스핏|인터벌|하체|빡세|빡센|빡쎄|빡시|(?:[2-9]|두|세|네)\s*시간\s*(?:동안\s*)?(?:운동|뛰|달리|등산|헬스|수영|자전거|라이딩)/;
const EXERCISE =
  /헬스|운동|러닝|달리기|뛰었|뛰고|달렸|조깅|수영|자전거|라이딩|홈트|스쿼트|클라이밍|줄넘기|배드민턴|테니스|축구|농구|풋살|피티|\d+(?:\.\d+)?\s*(?:km|킬로)/i;
const LIGHT = /산책|걷기|걸었|걸어|스트레칭|요가|필라테스|폼롤러|가볍게 (?:뛰|달리|운동|몸)/;
const KM = /(\d+(?:\.\d+)?)\s*(?:km|킬로)/i;
/** 이만큼 넘게 달리거나 타면 힘든 운동 */
const HARD_KM = 10;
/** 밤잠 (잠·쉼의 반대 뜻은 엔진이 먼저 지운다). 낮잠은 따로 */
const SLEEP = /잤|푹 ?자|일찍 ?자|잠들었|늦잠|꿀잠|숙면|잠을 ?푹|푹 ?잠/;
const NAP = /낮잠\s*(?:을\s*)?(?:잤|자고|자|잠)?/g;
const REST = /쉬었|쉬고|쉬는 날|푹 ?쉬|휴식|집콕|낮잠|아무 ?것도 안|누워|침대|뒹굴|멍 ?때|늘어져|빈둥/;
const CARE = /목욕|반신욕|사우나|찜질|마사지|명상|족욕|스파|온천/;

function isHardExercise(text: string): boolean {
  const km = text.match(KM);
  return HARD_EXERCISE.test(text) || (km !== null && Number(km[1]) >= HARD_KM);
}

/**
 * 기록 하나가 피로도에 하는 일 — 키워드로 본다 (모습 분류 classifyRecord와 같은 자리, 나중에 Jev).
 * 원문이 없고 미리 나뉜 signals만 있으면 그 분류로 본다.
 */
export function fatigueEffect(record: HeroRecord): FatigueEffect {
  const L = FATIGUE_RULES.load;
  const R = FATIGUE_RULES.relief;
  // 안 한 일 마디("운동 가야 하는데 귀찮아")·결정기가 한 일이 없다고 본 기록은 애쓴 것도 쉰 것도 아니다 (undone.ts)
  const text = record.rawText ? deedTextOf(record.rawText, record.kind) : record.rawText;
  if (!text) {
    const kinds = record.signals?.kinds ?? [];
    return {
      load: (kinds.includes('work') ? L.work : 0) + (kinds.includes('exercise') ? L.exercise : 0),
      relief: kinds.includes('rest') ? R.rest : 1,
      light: 0,
    };
  }
  const tags = record.tags ?? [];
  const commute = extractActivities(text, tags).some((h) => h.id === 'commute');
  const allNighter = ALL_NIGHTER.test(text);
  const shortSleep = !allNighter && SHORT_SLEEP.test(text);
  const hard = isHardExercise(text);
  // "가볍게 뛰었다", "요가"는 몸풀기 — 피로도를 조금 내린다
  const lightOnly = !hard && LIGHT.test(text) && (!EXERCISE.test(text) || /가볍게/.test(text));
  const moved = !lightOnly && (hard || EXERCISE.test(text) || tags.includes('workout'));
  // 계획 칩('work'·'sleep'·'rest') — "일"·"잠" 계획을 그대로 했어로 남긴 기록도 쓴 기록처럼 센다 (plan.ts)
  const worked = WORK.test(text) || tags.includes('work');

  const load = Math.min(
    FATIGUE_RULES.recordMax,
    (OVERTIME.test(text) ? L.overtime : worked ? L.work : 0) +
      (allNighter ? L.allNighter : shortSleep ? L.shortSleep : 0) +
      (hard ? L.hardExercise : moved ? L.exercise : 0) +
      (MEETING.test(text) ? L.meeting : 0) +
      (STUDY.test(text) ? L.study : 0) +
      (commute ? L.commute : 0) +
      (WORN.test(text.replace(WORN_NOT, ' ')) ? L.worn : 0),
  );

  const restText = activityText('rest', text);
  const relief =
    sleptIn(text) || tags.includes('sleep')
      ? R.sleep
      : REST.test(restText) || tags.includes('rest')
        ? R.rest
        : CARE.test(text)
          ? R.care
          : 1;
  return { load, relief, light: lightOnly ? FATIGUE_RULES.light : 0 };
}

/** 밤잠을 잤다는 기록인지 — 반대 뜻("못 잤다")·밤샘·잠 설침은 아니다. 낮잠은 따로 */
export function sleptIn(text: string): boolean {
  if (ALL_NIGHTER.test(text) || SHORT_SLEEP.test(text)) return false;
  return SLEEP.test(activityText('rest', text).replace(NAP, ' '));
}

/**
 * 일·야근·밤샘·잠 설침이 든 기록 — 쉼이 섞여도("야근하고 바로 잤다", "못 자고 누워 있었다")
 * 돌아오는 길로 세지 않고, 회복 칭호도 주지 않는다. 모습 규칙(개운한 회복)과 회복 칭호가 같은 판정을 쓴다.
 */
function strained(record: HeroRecord): boolean {
  const text = deedTextOf(record.rawText ?? '', record.kind);
  return (
    OVERTIME.test(text) || WORK.test(text) || ALL_NIGHTER.test(text) || SHORT_SLEEP.test(text) || !!record.tags?.includes('work')
  );
}

/** 잠·쉼·돌봄·몸풀기가 든 기록인지 (회복 칭호를 줄 수 있는 기록). 일·야근·밤샘·잠 설침이 섞이면 아니다 */
export function isRestfulRecord(record: HeroRecord): boolean {
  if (record.rawText && strained(record)) return false;
  const effect = fatigueEffect(record);
  return effect.relief < 1 || effect.light > 0;
}

/**
 * 자거나 쉬어서 지쳐 있음에서 돌아오는 기록인지 — 잠·쉼·돌봄이 피로도를 실제로 내리는 기록.
 * 일·야근·밤샘·잠 설침이 섞이면 아니다 (모습이 "돌아왔다"는데 피로도는 오르는 일이 없게).
 */
export function isRestRecovery(record: HeroRecord): boolean {
  if (record.rawText && strained(record)) return false;
  return fatigueEffect(record).relief < 1;
}

// ── 시각 ────────────────────────────────────────────────────

/** 피로도를 잴 시각: ISO 문자열, 밀리초, 또는 Date */
export type FatigueClock = string | number | Date;

const HOUR_MS = 3_600_000;
/** 시각이 없는(또는 날짜와 맞지 않는) 기록은 그날 이 시에 쓴 것으로 — 기록은 대개 저녁에 쓴다 */
const EVENING_HOUR = 21;
/** 시각을 넘기지 않으면 기준일의 이 시까지 (계획 미리보기의 "내일 아침") */
const MORNING_HOUR = 8;

function dayNumber(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

/** 로컬 날짜의 그 시 (기기·서버의 시간대) */
function localInstant(isoDate: string, hour: number): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(y, m - 1, d, hour).getTime();
}

function clockMs(clock: FatigueClock): number {
  return clock instanceof Date ? clock.getTime() : typeof clock === 'number' ? clock : Date.parse(clock);
}

/**
 * 기록을 쓴 시각. createdAt이 그 날짜와 맞지 않으면(나중에 날짜를 붙인 기록) 그날 저녁으로 친다 —
 * 지난 날짜로 몰아 넣은 기록이 모두 "방금"으로 겹치지 않게.
 */
function recordInstant(record: HeroRecord): number {
  const evening = localInstant(record.date, EVENING_HOUR);
  const created = record.createdAt ? Date.parse(record.createdAt) : NaN;
  if (Number.isNaN(created)) return evening;
  return Math.abs(created - localInstant(record.date, 12)) <= 36 * HOUR_MS ? created : evening;
}

function counted(records: readonly HeroRecord[], today: string): HeroRecord[] {
  const todayNum = dayNumber(today);
  return records.filter((r) => {
    const ago = todayNum - dayNumber(r.date);
    return !isStarterRecord(r) && ago >= 0 && ago < FATIGUE_RULES.windowDays;
  });
}

/**
 * 피로도를 잴 시각 (밀리초). now를 주면 그대로, 없으면 기준일 아침 8시와 마지막 기록 중 늦은 때 —
 * 일지 줄마다의 모습은 "그 기록 직후", 계획의 내일 미리보기는 "내일 아침"이 된다. 앱 화면은 지금 시각을 넘긴다.
 */
export function fatigueClock(records: readonly HeroRecord[], today: string, now?: FatigueClock): number {
  if (now !== undefined) return clockMs(now);
  const latest = Math.max(-Infinity, ...counted(records, today).map(recordInstant));
  return Math.max(latest, localInstant(today, MORNING_HOUR));
}

export interface FatigueInput {
  records: readonly HeroRecord[];
  /** 기준일 (로컬 yyyy-mm-dd) — 앞날짜 기록과 windowDays보다 오래된 기록은 세지 않는다 */
  today: string;
  /** 지금 시각. 없으면 fatigueClock() */
  now?: FatigueClock;
}

/**
 * 최근 기록으로 지금 피로도(0~100 정수)를 정한다. 순수 함수 — 입력을 바꾸지 않는다.
 * 기록을 쓴 차례대로: 지난 시간만큼 줄이고(반감 36시간) → 잠·쉼이면 곱해 줄이고 → 몸풀기면 빼고 → 애쓴 몫을 더한다.
 * 같은 기록에 일과 잠이 함께 있으면("야근하고 바로 잤다") 그 전까지 쌓인 몫만 줄고 오늘 애쓴 몫은 남는다.
 */
export function computeFatigue({ records, today, now }: FatigueInput): number {
  const nowMs = fatigueClock(records, today, now);
  const items = counted(records, today)
    .map((record) => ({ record, at: Math.min(recordInstant(record), nowMs) })) // 기기 시계가 조금 늦어도 방금 기록은 센다
    .sort(
      (a, b) =>
        a.at - b.at ||
        (a.record.createdAt ?? '').localeCompare(b.record.createdAt ?? '') ||
        a.record.id.localeCompare(b.record.id),
    );
  const decay = (from: number, to: number) => Math.pow(0.5, Math.max(0, to - from) / HOUR_MS / FATIGUE_RULES.halfLifeHours);

  let fatigue = 0;
  let last = items[0]?.at ?? nowMs;
  for (const { record, at } of items) {
    const effect = fatigueEffect(record);
    fatigue = Math.max(0, fatigue * decay(last, at) * effect.relief - effect.light);
    fatigue = Math.min(100, fatigue + effect.load);
    last = at;
  }
  return Math.max(0, Math.min(100, Math.round(fatigue * decay(last, nowMs))));
}

// ── 회복 드랍 (피로도가 높을 때 회복 전리품·칭호) ──────────────────

/** 회복 드랍이 주는 전리품 칸 — 노말 "달빛 담요", 상태창·하루강호는 그 테마의 같은 칸 */
export const RECOVERY_LOOT_SLOT: LootSlot = 'rest';
/** 회복 드랍이 주는 칭호 칸 */
export const RECOVERY_TITLE_SLOT: TitleSlot = 'rest';

/** 피로도에 따른 회복 드랍 확률 (60 아래 0, 60에서 0.15, 90 넘으면 0.3) */
export function recoveryDropChance(fatigue: number): number {
  const D = FATIGUE_RULES.recoveryDrop;
  if (fatigue < D.from) return 0;
  const t = Math.min(1, (fatigue - D.from) / (D.maxAt - D.from));
  return D.chance + t * (D.maxChance - D.chance);
}

/**
 * 기록 id → 0~1 주사위 (같은 id는 늘 같은 값, FNV-1a). Math.random 대신 쓴다 —
 * 늦게 오는 이야기·다시 받은 응답에도 같은 드랍이고, 테스트가 흔들리지 않는다.
 */
export function recoveryRoll(seed: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) / 4294967296;
}

/** 이 기록에 회복 드랍이 떨어지는지 */
export function hasRecoveryDrop(fatigue: number, roll: number): boolean {
  return roll < recoveryDropChance(fatigue);
}

/**
 * 회복 드랍을 결과에 얹는다. 보상(경험치·별가루·능력치)은 건드리지 않는다.
 * - 전리품: 회복 칸 하나를 더한다 (이미 있거나 네 개가 차 있으면 그대로). 칸 안의 것만 — 지어내지 않는다.
 * - 칭호: 잠·쉼·몸풀기가 든 기록이나 뚜렷한 활동이 없는 기록('recorded')이면 회복 칭호로.
 *   야근한 날을 "푹 잔 날"로 부르지 않으려고 그 밖의 기록(일·야근이 섞인 잠 포함)은 칭호를 바꾸지 않는다.
 */
export function withRecoveryDrop<T extends Pick<AdventureResult, 'loot' | 'titleSlot' | 'titleBadge'>>(
  result: T,
  theme: ThemeText,
  record: HeroRecord,
): T {
  const loot =
    result.loot.some((l) => l.id === RECOVERY_LOOT_SLOT) || result.loot.length >= 4
      ? result.loot
      : [...result.loot, themedLoot(RECOVERY_LOOT_SLOT, 1, theme)];
  const retitle = isRestfulRecord(record) || result.titleSlot === 'recorded';
  return retitle
    ? { ...result, loot, titleSlot: RECOVERY_TITLE_SLOT, titleBadge: theme.titles[RECOVERY_TITLE_SLOT] }
    : { ...result, loot };
}

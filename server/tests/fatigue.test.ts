import { describe, expect, it } from 'vitest';

import {
  FATIGUE_RULES,
  HERO_MOOD_RULES,
  HeroRecord,
  NORMAL_THEME,
  RECOVERY_LOOT_SLOT,
  RECOVERY_TITLE_SLOT,
  STARTER_RECORD_TAG,
  computeFatigue,
  computeHeroMood,
  computeHeroMoodChange,
  fatigueClock,
  fatigueEffect,
  generateAdventureFromEntry,
  getThemeText,
  hasRecoveryDrop,
  isRestfulRecord,
  moodReasonLine,
  recoveryDropChance,
  recoveryRoll,
  restPhrase,
  themedLoot,
  withFirstRecordLoot,
  withRecoveryDrop,
} from '../../packages/shared/src/index.js';

/**
 * 피로도 (docs/GAME_SYSTEM.md 19절) — 기록과 시각만으로 정해지는 보조 지표와, 그것이 바꾸는 두 가지:
 * 윤슬 모습(지쳐 있음 70↑, 활기 60 미만)과 회복 드랍(회복 칸 전리품·칭호가 조금 더 잘 나옴).
 * 시각은 모두 +09:00으로 적어 기기 시간대와 상관없이 같은 값이 나오게 한다. 다만 기기 시간대의 시각
 * (날짜만 있는 기록의 "그날 저녁 21시", 시각을 안 넘길 때의 "아침 8시")과 견주는 검사는 기기 시각(localAt)으로 적는다 —
 * +09:00으로 적으면 UTC·미주 기기에서 그 시각과 앞뒤가 바뀐다.
 */

const at = (date: string, hm: string) => `${date}T${hm}:00+09:00`;
/** 기기 시간대의 그 시각 */
const localAt = (date: string, hm: string) => {
  const [y, m, d] = date.split('-').map(Number);
  const [h, min] = hm.split(':').map(Number);
  return new Date(y, m - 1, d, h, min).toISOString();
};
/** 같은 기록을 기기 시각으로 (시·분은 그대로) */
const inLocalTime = (records: HeroRecord[]) =>
  records.map((r) => ({ ...r, createdAt: localAt(r.date, r.createdAt!.slice(11, 16)) }));
let seq = 0;
function rec(date: string, hm: string, rawText: string, extra: Partial<HeroRecord> = {}): HeroRecord {
  seq += 1;
  return { id: `f${seq}`, date, createdAt: at(date, hm), rawText, ...extra };
}

const fatigueAt = (records: HeroRecord[], today: string, hm: string, date = today) =>
  computeFatigue({ records, today, now: at(date, hm) });
const moodAt = (records: HeroRecord[], today: string, hm: string) =>
  computeHeroMood({ records, today, now: at(today, hm) });

/** 12월 1·2·3일 밤 야근 */
const OVERTIME = [
  rec('2026-12-01', '22:00', '오늘도 야근, 집에 오니 11시 반'),
  rec('2026-12-02', '22:30', '야근하고 편의점 김밥으로 저녁'),
  rec('2026-12-03', '22:10', '또 야근. 마감이 코앞'),
];

describe('fatigueEffect (기록 하나가 하는 일)', () => {
  it('애쓴 기록은 올리고, 기록 하나는 최대 45까지 — 기록 하나로 지쳐 있음(70)에 닿지 않는다', () => {
    expect(fatigueEffect(rec('2026-12-01', '22:00', '야근')).load).toBe(FATIGUE_RULES.load.overtime);
    expect(fatigueEffect(rec('2026-12-01', '22:00', '출근해서 회의 4개, 야근까지 하고 너무 지쳤다')).load).toBe(
      FATIGUE_RULES.recordMax,
    );
    expect(FATIGUE_RULES.recordMax).toBeLessThan(HERO_MOOD_RULES.tiredFatigue);
    expect(fatigueEffect(rec('2026-12-01', '22:00', '하프 마라톤 완주')).load).toBe(FATIGUE_RULES.load.hardExercise);
    expect(fatigueEffect(rec('2026-12-01', '22:00', '20km 자전거')).load).toBe(FATIGUE_RULES.load.hardExercise);
    expect(fatigueEffect(rec('2026-12-01', '22:00', '시험 공부하느라 밤샜다')).load).toBe(
      FATIGUE_RULES.load.study + FATIGUE_RULES.load.allNighter,
    );
  });

  it('잠은 반으로, 쉼·낮잠은 0.7, 목욕·명상은 0.8, 산책·요가는 조금 뺀다', () => {
    expect(fatigueEffect(rec('2026-12-01', '09:00', '12시간 푹 잤다'))).toMatchObject({ load: 0, relief: 0.5 });
    expect(fatigueEffect(rec('2026-12-01', '15:00', '낮잠 잤다')).relief).toBe(0.7);
    expect(fatigueEffect(rec('2026-12-01', '15:00', '집에서 뒹굴뒹굴 쉬었다')).relief).toBe(0.7);
    expect(fatigueEffect(rec('2026-12-01', '21:00', '반신욕')).relief).toBe(0.8);
    expect(fatigueEffect(rec('2026-12-01', '21:00', '산책 20분'))).toMatchObject({ load: 0, light: FATIGUE_RULES.light });
    expect(fatigueEffect(rec('2026-12-01', '21:00', '가볍게 뛰었다'))).toMatchObject({ load: 0, light: FATIGUE_RULES.light });
  });

  it('못 잔 잠은 쉼이 아니라 애쓴 몫이다 (엔진의 반대 뜻 규칙과 같게)', () => {
    for (const text of ['못 잤다', '잠을 설쳤다', '새벽 3시에 잤다', '쉬고 싶다', '못 자고 출근']) {
      expect(fatigueEffect(rec('2026-12-01', '09:00', text)).relief, text).toBe(1);
    }
    expect(fatigueEffect(rec('2026-12-01', '09:00', '못 잤다')).load).toBe(FATIGUE_RULES.load.shortSleep);
  });

  it('지침의 반대 뜻("안 피곤했다", "힘들지 않았다")은 애쓴 몫이 아니다', () => {
    for (const text of ['하나도 안 피곤했다', '생각보다 힘들지 않았다', '어제보다 덜 지쳤다']) {
      expect(fatigueEffect(rec('2026-12-01', '21:00', text)).load, text).toBe(0);
    }
    expect(fatigueEffect(rec('2026-12-01', '21:00', '오늘 너무 피곤했다')).load).toBe(FATIGUE_RULES.load.worn);
  });

  it('아무 일도 아닌 기록은 아무것도 하지 않는다', () => {
    for (const text of ['친구랑 수다', '영화 보고 왔다', '카페에서 라떼']) {
      expect(fatigueEffect(rec('2026-12-01', '21:00', text)), text).toEqual({ load: 0, relief: 1, light: 0 });
    }
  });

  it('원문 없이 미리 나뉜 signals만 있으면 그 분류로 본다 (Jev 자리)', () => {
    const work: HeroRecord = { id: 's', date: '2026-12-01', signals: { kinds: ['work'], hearty: false } };
    expect(fatigueEffect(work).load).toBe(FATIGUE_RULES.load.work);
    const rest: HeroRecord = { id: 's', date: '2026-12-01', signals: { kinds: ['rest'], hearty: false } };
    expect(fatigueEffect(rest).relief).toBe(FATIGUE_RULES.relief.rest);
  });
});

describe('computeFatigue (최근 기록 + 지금 시각 → 0~100)', () => {
  it('기록이 없으면 0', () => {
    expect(computeFatigue({ records: [], today: '2026-12-03', now: at('2026-12-03', '12:00') })).toBe(0);
  });

  it('야근 1회: 오르지만 지쳐 있음(70)까지는 아니다', () => {
    const f = fatigueAt(OVERTIME.slice(0, 1), '2026-12-01', '22:05');
    expect(f).toBeGreaterThanOrEqual(30);
    expect(f).toBeLessThan(HERO_MOOD_RULES.tiredFatigue);
  });

  it('하루 사이에도 저절로 내려간다 (밤사이, 그리고 다음 날 저녁까지 더)', () => {
    const night = fatigueAt(OVERTIME.slice(0, 1), '2026-12-01', '22:05');
    const morning = fatigueAt(OVERTIME.slice(0, 1), '2026-12-02', '08:00');
    const evening = fatigueAt(OVERTIME.slice(0, 1), '2026-12-02', '22:00');
    expect(morning).toBeLessThan(night);
    expect(evening).toBeLessThan(morning);
    // 반감 36시간: 24시간 뒤면 2^(-2/3) ≈ 0.63
    expect(evening).toBe(Math.round(FATIGUE_RULES.load.overtime * Math.pow(0.5, 24 / 36)));
  });

  it('야근 3일 연속: 날마다 쌓여 셋째 날 밤 70을 넘는다', () => {
    const one = fatigueAt(OVERTIME.slice(0, 1), '2026-12-01', '22:05');
    const two = fatigueAt(OVERTIME.slice(0, 2), '2026-12-02', '22:35');
    const three = fatigueAt(OVERTIME, '2026-12-03', '22:15');
    expect(two).toBeGreaterThan(one);
    expect(three).toBeGreaterThan(two);
    expect(three).toBeGreaterThanOrEqual(HERO_MOOD_RULES.tiredFatigue);
  });

  it('잠 뒤: 푹 자면 그때까지 쌓인 피로도가 반으로', () => {
    const before = fatigueAt(OVERTIME, '2026-12-04', '09:00');
    const after = fatigueAt([...OVERTIME, rec('2026-12-04', '09:00', '12시간 푹 잤다')], '2026-12-04', '09:00');
    expect(Math.abs(after - before / 2)).toBeLessThanOrEqual(1);
  });

  it('운동 뒤: 보통 운동은 조금 오르고, 가벼운 몸풀기는 내린다', () => {
    const base = fatigueAt(OVERTIME, '2026-12-04', '20:00');
    const ran = fatigueAt([...OVERTIME, rec('2026-12-04', '20:00', '퇴근하고 한강에서 5km 뛰었다')], '2026-12-04', '20:00');
    const walked = fatigueAt([...OVERTIME, rec('2026-12-04', '20:00', '동네 산책 30분')], '2026-12-04', '20:00');
    expect(ran).toBe(base + FATIGUE_RULES.load.exercise + FATIGUE_RULES.load.commute);
    expect(walked).toBe(base - FATIGUE_RULES.light);
  });

  it('며칠 쉼: 기록이 없어도, 쉰 기록이면 더 빨리 내려간다', () => {
    const peak = fatigueAt(OVERTIME, '2026-12-03', '22:15');
    const quiet = fatigueAt(OVERTIME, '2026-12-06', '15:00');
    const rested = fatigueAt(
      [
        ...OVERTIME,
        rec('2026-12-04', '15:00', '집에서 아무것도 안 하고 쉬었다'),
        rec('2026-12-05', '15:00', '낮잠 자고 뒹굴뒹굴'),
        rec('2026-12-06', '15:00', '푹 쉬었다'),
      ],
      '2026-12-06',
      '15:00',
    );
    expect(quiet).toBeLessThan(peak / 2);
    expect(rested).toBeLessThan(quiet);
    expect(rested).toBeLessThan(15);
  });

  it('"야근하고 바로 잤다": 그 전까지 쌓인 몫은 줄고, 오늘 애쓴 몫은 남는다', () => {
    const two = OVERTIME.slice(0, 2);
    const plain = fatigueAt([...two, rec('2026-12-03', '22:10', '야근')], '2026-12-03', '22:15');
    const slept = fatigueAt([...two, rec('2026-12-03', '22:10', '야근하고 바로 잤다')], '2026-12-03', '22:15');
    expect(slept).toBeLessThan(plain);
    expect(slept).toBeGreaterThanOrEqual(FATIGUE_RULES.load.overtime - 1);
  });

  it('스타터 예시 기록·앞날짜 기록·10일 넘은 기록은 세지 않는다', () => {
    const starter = rec('2026-12-03', '21:00', '야근', { tags: [STARTER_RECORD_TAG] });
    expect(fatigueAt([starter], '2026-12-03', '21:30')).toBe(0);
    expect(fatigueAt([rec('2026-12-04', '21:00', '야근')], '2026-12-03', '21:30')).toBe(0);
    expect(fatigueAt([rec('2026-11-20', '21:00', '야근')], '2026-12-03', '21:30')).toBe(0);
  });

  it('0~100 정수이고, 입력을 바꾸지 않는다', () => {
    const many = Array.from({ length: 8 }, (_, i) => rec('2026-12-03', `1${i}:00`, '야근하고 못 잤다'));
    const snapshot = JSON.stringify(many);
    expect(fatigueAt(many, '2026-12-03', '17:00')).toBe(100);
    expect(fatigueAt(many, '2026-12-03', '19:00')).toBeLessThan(100);
    expect(JSON.stringify(many)).toBe(snapshot);
  });

  it('날짜와 맞지 않는 시각(나중에 날짜를 붙인 기록)은 그날 저녁으로 친다 — "방금"으로 겹치지 않게', () => {
    const real = inLocalTime(OVERTIME);
    const backdated = OVERTIME.map((r) => ({ ...r, createdAt: localAt('2026-12-08', '10:00') }));
    const now = localAt('2026-12-03', '23:00');
    const fixed = computeFatigue({ records: backdated, today: '2026-12-03', now });
    expect(Math.abs(fixed - computeFatigue({ records: real, today: '2026-12-03', now }))).toBeLessThanOrEqual(3);
    expect(fixed).toBeGreaterThan(0);
  });

  it('기기 시계가 조금 늦어도 방금 쓴 기록은 센다', () => {
    const justNow = rec('2026-12-03', '22:10', '야근');
    expect(fatigueAt([justNow], '2026-12-03', '22:08')).toBe(FATIGUE_RULES.load.overtime);
  });

  it('시각을 넘기지 않으면 기준일 아침 8시와 마지막 기록 중 늦은 때', () => {
    const last = rec('2026-12-03', '22:10', '야근', { createdAt: localAt('2026-12-03', '22:10') });
    expect(fatigueClock([last], '2026-12-03')).toBe(Date.parse(localAt('2026-12-03', '22:10')));
    expect(fatigueClock([last], '2026-12-04')).toBe(new Date(2026, 11, 4, 8).getTime());
  });
});

describe('윤슬 모습과 피로도 (HERO_MOOD_RULES)', () => {
  it('야근 한 번으로는 지쳐 있음이 아니다 — 피로도 조건을 켠 뒤에도', () => {
    const r = moodAt(OVERTIME.slice(0, 1), '2026-12-01', '22:05');
    expect(r.mood).not.toBe('tired');
    expect(r.facts.fatigue).toBeGreaterThan(0);
  });

  it('업무가 아닌 애씀이 쌓여도(밤샘 공부 사흘) 피로도로 지쳐 있음', () => {
    const study = [
      rec('2026-12-01', '03:00', '시험 공부하느라 밤샜다'),
      rec('2026-12-02', '03:00', '과제 때문에 또 밤샘'),
      rec('2026-12-03', '04:00', '시험 공부 밤새고 피곤'),
    ];
    const r = moodAt(study, '2026-12-03', '10:00');
    expect(r).toMatchObject({ mood: 'tired', rule: 'high-fatigue' });
    expect(r.facts.fatigue).toBeGreaterThanOrEqual(HERO_MOOD_RULES.tiredFatigue);
    expect(r.evidence.map((e) => e.id)).toEqual(study.map((s) => s.id).reverse());
  });

  it('야근 사흘 → 지쳐 있음 → 다음 날 아침 푹 자면 개운한 회복', () => {
    expect(moodAt(OVERTIME, '2026-12-03', '22:15').mood).toBe('tired');
    const slept = rec('2026-12-04', '09:00', '12시간 푹 잤다');
    const change = computeHeroMoodChange({ records: OVERTIME, today: '2026-12-04', now: at('2026-12-04', '09:05') }, slept);
    expect(change).toMatchObject({ changed: true, from: { mood: 'tired' }, to: { mood: 'recover', rule: 'recover' } });
    expect(change.to.previous?.mood).toBe('tired');
    expect(change.to.evidence.map((e) => e.id)).toEqual([slept.id]);
    expect(change.to.facts.fatigue).toBeLessThan(change.from.facts.fatigue);
    expect(moodReasonLine(change.to, '2026-12-04')).toBe('오늘 푹 잔 덕분이에요');
  });

  it('야근 사흘 → 다음 날 저녁 운동해도 개운한 회복 (운동은 피로도가 조금 올라도)', () => {
    const run = rec('2026-12-04', '20:00', '퇴근하고 한강에서 5km 뛰었다');
    const r = moodAt([...OVERTIME, run], '2026-12-04', '20:05');
    expect(r).toMatchObject({ mood: 'recover', rule: 'recover' });
    expect(moodReasonLine(r, '2026-12-04')).toBe('오늘 한강 5km 덕분이에요');
    // 자고 나면 활기로 돌아온다 — 다음 날 아침 피로도가 70 아래
    const next = moodAt([...OVERTIME, run], '2026-12-05', '08:00');
    expect(next.mood).not.toBe('tired');
    expect(next.mood).not.toBe('recover');
  });

  it('쉼으로 돌아오는 길은 지쳐 있을 때만 — 찌뿌둥은 쉬어서 풀리지 않는다', () => {
    const steady = [
      rec('2026-11-29', '21:00', '독서'),
      rec('2026-11-30', '21:00', '카페'),
      rec('2026-12-01', '21:00', '친구랑 수다'),
      rec('2026-12-02', '21:00', '청소'),
    ];
    expect(moodAt(steady, '2026-12-03', '08:00').mood).toBe('stiff');
    expect(moodAt([...steady, rec('2026-12-03', '15:00', '낮잠 잤다')], '2026-12-03', '15:05').mood).toBe('stiff');
    expect(moodAt([...steady, rec('2026-12-03', '15:00', '스트레칭 10분')], '2026-12-03', '15:05').mood).toBe('recover');
  });

  it('일한 기록에 붙은 잠("야근하고 바로 잤다")은 돌아오는 길로 세지 않는다', () => {
    const r = moodAt([...OVERTIME.slice(0, 2), rec('2026-12-03', '22:10', '야근하고 바로 잤다')], '2026-12-03', '22:15');
    expect(r.mood).toBe('tired');
  });

  it('못 잔 기록은 쉬었다고 써도 돌아오는 길이 아니다 — 모습은 돌아왔는데 피로도는 오르는 일이 없게', () => {
    for (const text of ['한숨도 못 잤다 그래도 쉬었다', '못 자고 뒹굴었다', '잠을 못 잤지만 누워서 쉬었다']) {
      const r = moodAt([...OVERTIME, rec('2026-12-04', '09:00', text)], '2026-12-04', '09:05');
      expect(r.mood, text).toBe('tired');
    }
    // 이유 줄도 못 잔 기록을 "푹 잔"으로 부르지 않는다
    expect(restPhrase('못 자고 누워서 쉬었다')).toBe('푹 쉰');
    expect(restPhrase('한숨도 못 잤다 그래도 쉬었다')).toBe('푹 쉰');
    expect(restPhrase('12시간 푹 잤다')).toBe('푹 잔');
    expect(restPhrase('소파에서 낮잠')).toBe('낮잠');
  });

  it('활기는 피로도 60 미만일 때만 — 꾸준히 운동해도 애쓴 날이 겹치면 평소 활기(default)', () => {
    const active = [
      rec('2026-11-30', '20:00', '5km 뛰었다'),
      rec('2026-12-01', '20:00', '헬스'),
      rec('2026-12-02', '20:00', '5km 뛰었다'),
      rec('2026-12-03', '20:00', '요가'),
    ];
    const calm = moodAt(active, '2026-12-03', '20:05');
    expect(calm).toMatchObject({ mood: 'lively', rule: 'steady-active' });
    expect(calm.facts.fatigue).toBeLessThan(HERO_MOOD_RULES.livelyFatigueBelow);
    const busy = computeHeroMood({ records: active, today: '2026-12-03', now: at('2026-12-03', '20:05'), fatigue: 65 });
    expect(busy.rule).toBe('default');
  });

  it('일지처럼 시각을 넘기지 않으면 그 기록 직후의 모습이다', () => {
    const records = inLocalTime(OVERTIME);
    const r = computeHeroMood({ records, today: '2026-12-03' });
    expect(r.facts.fatigue).toBe(computeFatigue({ records, today: '2026-12-03', now: localAt('2026-12-03', '22:10') }));
  });
});

describe('회복 드랍 (피로도가 높을 때 회복 칸 전리품·칭호)', () => {
  const theme = getThemeText('normal');

  it('60 아래는 0, 60에서 0.15, 90 넘으면 0.3 — 살짝만 오른다', () => {
    expect(recoveryDropChance(0)).toBe(0);
    expect(recoveryDropChance(59)).toBe(0);
    expect(recoveryDropChance(60)).toBeCloseTo(0.15);
    expect(recoveryDropChance(75)).toBeCloseTo(0.225);
    expect(recoveryDropChance(90)).toBeCloseTo(0.3);
    expect(recoveryDropChance(100)).toBeCloseTo(0.3);
  });

  it('주사위는 기록 id로 늘 같은 값이고 0~1에 고루 퍼진다', () => {
    expect(recoveryRoll('entry-1')).toBe(recoveryRoll('entry-1'));
    const rolls = Array.from({ length: 2000 }, (_, i) => recoveryRoll(`entry-${i}`));
    expect(Math.min(...rolls)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...rolls)).toBeLessThan(1);
    const share = rolls.filter((r) => r < 0.3).length / rolls.length;
    expect(share).toBeGreaterThan(0.25);
    expect(share).toBeLessThan(0.35);
    expect(hasRecoveryDrop(80, 0.1)).toBe(true);
    expect(hasRecoveryDrop(80, 0.5)).toBe(false);
    expect(hasRecoveryDrop(40, 0)).toBe(false);
  });

  it('회복 칸 전리품을 하나 더한다 — 칸 안의 것만, 이미 있거나 넷이 차 있으면 그대로', () => {
    const record = rec('2026-12-03', '22:10', '또 야근. 마감이 코앞');
    const adventure = generateAdventureFromEntry(
      { id: 'e', date: '2026-12-03', rawText: record.rawText!, moodTags: [], activityTags: [], attachments: [], visibility: 'private', createdAt: record.createdAt! },
      { streakDays: 0 },
      theme,
    );
    const dropped = withRecoveryDrop(adventure, theme, record);
    expect(dropped.loot.map((l) => l.id)).toEqual([...adventure.loot.map((l) => l.id), RECOVERY_LOOT_SLOT]);
    expect(dropped.loot.at(-1)).toEqual(themedLoot(RECOVERY_LOOT_SLOT, 1, theme));
    // 보상 숫자는 그대로
    expect(dropped.xpGained).toBe(adventure.xpGained);
    expect(dropped.currencyGained).toBe(adventure.currencyGained);
    expect(dropped.statDeltas).toEqual(adventure.statDeltas);
    // 야근한 날을 "푹 잔 날"로 부르지 않는다
    expect(dropped.titleSlot).toBe(adventure.titleSlot);

    const full = { ...adventure, loot: (['rain', 'meeting', 'meal', 'workout'] as const).map((s) => themedLoot(s, 1, theme)) };
    expect(withRecoveryDrop(full, theme, record).loot).toEqual(full.loot);
    const has = { ...adventure, loot: [themedLoot(RECOVERY_LOOT_SLOT, 2, theme)] };
    expect(withRecoveryDrop(has, theme, record).loot).toEqual(has.loot);
  });

  it('쉰 기록이나 뚜렷한 활동이 없는 기록이면 칭호도 회복 칭호로 — 그 기록의 테마 문구', () => {
    for (const themeId of ['normal', 'hunter', 'murim'] as const) {
      const t = getThemeText(themeId);
      const nap = rec('2026-12-03', '15:00', '퇴근하고 소파에서 낮잠');
      const result = { loot: [], titleSlot: 'commute' as const, titleBadge: t.titles.commute };
      expect(isRestfulRecord(nap)).toBe(true);
      expect(withRecoveryDrop(result, t, nap)).toMatchObject({
        titleSlot: RECOVERY_TITLE_SLOT,
        titleBadge: t.titles[RECOVERY_TITLE_SLOT],
      });
      const plain = rec('2026-12-03', '15:00', '그냥 버틴 하루');
      expect(withRecoveryDrop({ ...result, titleSlot: 'recorded', titleBadge: t.titles.recorded }, t, plain).titleSlot).toBe(
        RECOVERY_TITLE_SLOT,
      );
    }
  });

  it('일·야근·밤샘이 섞인 잠·쉼은 칭호를 바꾸지 않는다 — 야근한 날을 "푹 잔 날"로 부르지 않게', () => {
    const t = getThemeText('normal');
    const result = { loot: [] as ReturnType<typeof themedLoot>[], titleSlot: 'commute' as const, titleBadge: t.titles.commute };
    for (const text of ['야근하고 바로 잤다', '잠깐 쉬고 다시 야근', '야근 후 반신욕', '한숨도 못 자고 누워 있었다']) {
      const r = rec('2026-12-03', '23:00', text);
      expect(isRestfulRecord(r), text).toBe(false);
      expect(withRecoveryDrop(result, t, r), text).toMatchObject({ titleSlot: 'commute' });
      // 전리품은 그대로 얹는다
      expect(withRecoveryDrop(result, t, r).loot.map((l) => l.id), text).toEqual([RECOVERY_LOOT_SLOT]);
    }
  });

  it('첫 기록 전리품 보장 뒤에 얹어도 보장은 그대로다', () => {
    const record = rec('2026-12-03', '21:00', '오늘 한 줄');
    const first = { loot: withFirstRecordLoot([], NORMAL_THEME), titleSlot: 'recorded' as const, titleBadge: '' };
    const dropped = withRecoveryDrop(first, NORMAL_THEME, record);
    expect(dropped.loot.map((l) => l.id)).toEqual(['done', RECOVERY_LOOT_SLOT]);
  });
});

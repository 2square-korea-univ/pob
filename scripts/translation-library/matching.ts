/**
 * 번역 묶음 매칭 재기 — 기록 60개(matchingRecords.ts)를 묶음에 넣어, 고른 씨앗의 분류가 기록의 중심 활동과 맞는지 센다.
 * OpenAI를 부르지 않는다.
 *
 *   tsx scripts/translation-library/matching.ts --work <폴더> --label before|after [--impl <library.ts 경로>]
 *
 * --impl은 다른 매처(예: 고치기 전 library.ts를 같은 폴더에 복사한 것)로 재고 싶을 때 쓴다.
 *
 * 한 기록을 고정 난수로 DRAWS번 뽑아(점수가 비슷한 씨앗 사이에서 무작위로 고르므로) 평균을 낸다.
 * 결과는 <작업 폴더>/matching-<label>.json — render.ts가 전후 표를 만든다.
 */
import path from 'node:path';

import { pathToFileURL } from 'node:url';

import type { TranslationLibrary } from '../../server/src/llm/library/library.js';
import { arg, REPO_ROOT, workDir, writeJson } from './common.js';
import { HELDOUT_RECORDS, MATCHING_RECORDS, type MatchingRecord } from './matchingRecords.js';

const WORK = workDir();
const LABEL = arg('label') ?? 'after';
const DRAWS = 5;

/** 재현되는 난수 (mulberry32) */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface MatchingDraw {
  seed: string;
  category: string;
  mode: 'full' | 'brief';
  title: string;
  narrative: string[];
  hit: boolean;
}

export interface MatchingSet {
  records: (MatchingRecord & { picks: (MatchingDraw | null)[] })[];
  /** 뽑기 전체에서의 비율 */
  hitRate: number;
  wrongRate: number;
  mockRate: number;
}

export interface MatchingResult {
  label: string;
  draws: number;
  /** 사전을 만들며 본 기록 60개 */
  tuned: MatchingSet;
  /** 사전을 다 고친 뒤에 쓴 기록 30개 */
  heldout: MatchingSet;
}

const impl = arg('impl');
const mod = (await import(
  impl ? pathToFileURL(path.resolve(impl)).href : '../../server/src/llm/library/library.js'
)) as { loadTranslationLibrary: (dir: string, theme: string) => TranslationLibrary | null };
const library = mod.loadTranslationLibrary(path.join(REPO_ROOT, 'server/translations'), 'normal');
if (!library) throw new Error('normal 묶음이 없습니다');
const lib = library;

function measure(set: MatchingRecord[], salt: number): MatchingSet {
  let hits = 0;
  let wrong = 0;
  let mock = 0;
  const records = set.map((record, i) => {
    const picks = Array.from({ length: DRAWS }, (_, d): MatchingDraw | null => {
      const pick = lib.pick({ rawText: record.text }, seeded(salt + 1000 * (i + 1) + d));
      if (!pick) {
        mock++;
        return null;
      }
      const hit = record.accept.includes(pick.entry.category);
      if (hit) hits++;
      else wrong++;
      return {
        seed: pick.entry.seed,
        category: pick.entry.category,
        mode: pick.mode,
        title: pick.entry.title,
        narrative: pick.narrative,
        hit,
      };
    });
    return { ...record, picks };
  });
  const total = set.length * DRAWS;
  return { records, hitRate: hits / total, wrongRate: wrong / total, mockRate: mock / total };
}

const result: MatchingResult = {
  label: LABEL,
  draws: DRAWS,
  tuned: measure(MATCHING_RECORDS, 0),
  heldout: measure(HELDOUT_RECORDS, 500_000),
};
writeJson(path.join(WORK, `matching-${LABEL}.json`), result);

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
for (const [name, set] of [
  ['사전을 만들며 본 기록', result.tuned],
  ['따로 떼어 둔 기록', result.heldout],
] as const) {
  console.log(`== ${name}`);
  for (const r of set.records) {
    const first = r.picks[0];
    const mark = first ? (first.hit ? 'O' : 'X') : '-';
    console.log(`${mark} ${r.text.slice(0, 34).padEnd(34)} | ${r.central} → ${first ? `${first.seed} (${first.category}, ${first.mode})` : 'mock'}`);
  }
  console.log(
    `${LABEL} ${name} ${set.records.length}개 × ${DRAWS}번: 중심 활동 맞음 ${pct(set.hitRate)}, 다른 활동 ${pct(set.wrongRate)}, mock ${pct(set.mockRate)}`,
  );
}

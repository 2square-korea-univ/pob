/**
 * 세 방식(키워드·Claude·Jev)의 결과를 모아 일치도·지연·비용·확신도를 계산한다. 네트워크 호출 없음.
 *
 *   server/node_modules/.bin/tsx scripts/experiments/jev-compare/analyze.ts
 *
 * 출력: analysis.json(수치 전부), tables.md(보고서에 붙이는 표)
 */
import { existsSync, writeFileSync } from 'node:fs';

import type { StatKey } from '../../../packages/shared/src/index.js';
import {
  emptyVector,
  outPath,
  readJson,
  readJsonIfExists,
  STAT_KEYS,
  STAT_LABELS_KO,
  StatVector,
  writeJson,
} from './common.js';
import { ExperimentRecord, RECORDS } from './records.js';

// ── 원자료 읽기 ──────────────────────────────────────────────

interface JevAnswer {
  score: number;
  probabilities: Record<string, number>;
  confidence: number;
}
interface JevFile {
  response: { model: string; answers: Record<StatKey, JevAnswer>; usage?: { input_tokens: number; cost: number } };
  latencyMs: number;
  responseHeaders: Record<string, string>;
}
interface ClaudeFile {
  wallMs: number;
  cli: { duration_api_ms?: number; total_cost_usd?: number; modelUsage?: Record<string, unknown> } | null;
  schemaValid: boolean;
  rawStatDeltas: { key: StatKey; delta: number }[] | null;
  appStatDeltas: { key: StatKey; delta: number }[] | null;
}
interface KeywordRow {
  record: ExperimentRecord;
  elapsedMs: number;
  statDeltas: { key: StatKey; delta: number }[];
}
interface LedgerEntry {
  lang: string;
  repeatTag?: string;
  id: string;
  httpStatus: number | null;
  costMicro: number | null;
  latencyMs: number;
}

function loadJev(dir: string, id: string): JevFile | undefined {
  return readJsonIfExists<JevFile>(outPath(dir, `${id}.json`));
}

function deltasToVector(deltas: { key: StatKey; delta: number }[] | null, clip: boolean): StatVector {
  const v = emptyVector();
  for (const d of deltas ?? []) {
    v[d.key] += clip ? Math.max(0, Math.min(5, d.delta)) : d.delta;
  }
  return v;
}

function jevVector(file: JevFile): StatVector {
  const v = emptyVector();
  for (const k of STAT_KEYS) v[k] = file.response.answers[k].score;
  return v;
}

// ── 통계 도우미 ──────────────────────────────────────────────

function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN;
}

function percentile(xs: number[], p: number): number {
  const s = [...xs].sort((a, b) => a - b);
  if (!s.length) return NaN;
  const idx = (s.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return s[lo] + (s[hi] - s[lo]) * (idx - lo);
}

function pearson(xs: number[], ys: number[]): number {
  const mx = mean(xs);
  const my = mean(ys);
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < xs.length; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    dx += (xs[i] - mx) ** 2;
    dy += (ys[i] - my) ** 2;
  }
  return num / Math.sqrt(dx * dy);
}

/** 동순위는 평균 순위로 */
function ranks(xs: number[]): number[] {
  const order = xs.map((x, i) => ({ x, i })).sort((a, b) => a.x - b.x);
  const r = new Array<number>(xs.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j + 1 < order.length && order[j + 1].x === order[i].x) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) r[order[k].i] = avg;
    i = j + 1;
  }
  return r;
}

function spearman(xs: number[], ys: number[]): number {
  return pearson(ranks(xs), ranks(ys));
}

function raisedSet(v: StatVector, threshold: number): Set<StatKey> {
  return new Set(STAT_KEYS.filter((k) => v[k] >= threshold));
}

function jaccard(a: Set<StatKey>, b: Set<StatKey>): number {
  const union = new Set([...a, ...b]);
  if (union.size === 0) return 1;
  let inter = 0;
  for (const k of a) if (b.has(k)) inter++;
  return inter / union.size;
}

/** 피로도를 뺀 가장 큰 능력치 (동점이면 STAT_KEYS 순서) */
function topStat(v: StatVector): StatKey {
  return STAT_KEYS.filter((k) => k !== 'fatigue').reduce((best, k) => (v[k] > v[best] ? k : best));
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;
const round3 = (n: number) => Math.round(n * 1000) / 1000;

// ── 앱에 넣는다면: Jev 점수 → statDeltas 규칙 ─────────────────

/**
 * 제안 규칙: 점수 1.5 이상(반올림 2단계 이상)인 능력치를 올리고, 증가량은 반올림한 단계.
 * 2개가 안 되면 0.5 이상 중 큰 순서로 채운다. 최대 5개. (프롬프트의 "statDeltas 2~5개"와 맞춤)
 */
function jevToAppDeltas(v: StatVector): Partial<StatVector> {
  const sorted = [...STAT_KEYS].sort((a, b) => v[b] - v[a]);
  const picked = sorted.filter((k) => v[k] >= 1.5).slice(0, 5);
  for (const k of sorted) {
    if (picked.length >= 2) break;
    if (!picked.includes(k) && v[k] >= 0.5) picked.push(k);
  }
  return Object.fromEntries(picked.map((k) => [k, Math.max(1, Math.round(v[k]))]));
}

function fmtDeltas(d: Partial<StatVector>): string {
  const parts = STAT_KEYS.filter((k) => d[k] !== undefined && d[k] !== 0).map(
    (k) => `${STAT_LABELS_KO[k]}${(d[k] ?? 0) > 0 ? '+' : ''}${d[k]}`,
  );
  return parts.length ? parts.join(' ') : '—';
}

function fmtRaw(deltas: { key: StatKey; delta: number }[] | null): string {
  if (!deltas) return '(실패)';
  const v: Partial<StatVector> = {};
  for (const d of deltas) v[d.key] = (v[d.key] ?? 0) + d.delta;
  return fmtDeltas(v);
}

// ── 본 분석 ─────────────────────────────────────────────────

const keyword = readJson<KeywordRow[]>(outPath('keyword.json'));
const ledger = readJson<LedgerEntry[]>(outPath('treg-ledger.json'));

interface Row {
  record: ExperimentRecord;
  keyword: StatVector;
  claudeRaw: { key: StatKey; delta: number }[] | null;
  claudeApp: { key: StatKey; delta: number }[] | null;
  claude: StatVector; // 음수는 0, 5 초과는 5로 자른 값 ("얼마나 올리나" 비교용)
  claudeWallMs: number;
  claudeApiMs: number | null;
  claudeCostUsd: number | null;
  en?: JevFile;
  ko?: JevFile;
}

const rows: Row[] = RECORDS.map((record) => {
  const kw = keyword.find((k) => k.record.id === record.id);
  const cl = readJson<ClaudeFile>(outPath('claude', `${record.id}.json`));
  return {
    record,
    keyword: deltasToVector(kw?.statDeltas ?? [], false),
    claudeRaw: cl.rawStatDeltas,
    claudeApp: cl.appStatDeltas,
    claude: deltasToVector(cl.rawStatDeltas, true),
    claudeWallMs: cl.wallMs,
    claudeApiMs: cl.cli?.duration_api_ms ?? null,
    claudeCostUsd: cl.cli?.total_cost_usd ?? null,
    en: loadJev('jev-en', record.id),
    ko: loadJev('jev-ko', record.id),
  };
});

type Method = 'keyword' | 'claude' | 'jevEn' | 'jevKo';
function vectorOf(row: Row, m: Method): StatVector | undefined {
  if (m === 'keyword') return row.keyword;
  if (m === 'claude') return row.claude;
  if (m === 'jevEn') return row.en ? jevVector(row.en) : undefined;
  return row.ko ? jevVector(row.ko) : undefined;
}
/** "올렸다"로 볼 기준: Jev는 연속 점수라 문턱이 필요하다 */
function threshold(m: Method, jevThreshold: number): number {
  return m === 'jevEn' || m === 'jevKo' ? jevThreshold : 0.5;
}

function pairStats(a: Method, b: Method, jevThreshold = 1.5) {
  const xs: number[] = [];
  const ys: number[] = [];
  const jac: number[] = [];
  let topSame = 0;
  let n = 0;
  for (const row of rows) {
    const va = vectorOf(row, a);
    const vb = vectorOf(row, b);
    if (!va || !vb) continue;
    n++;
    for (const k of STAT_KEYS) {
      xs.push(va[k]);
      ys.push(vb[k]);
    }
    jac.push(jaccard(raisedSet(va, threshold(a, jevThreshold)), raisedSet(vb, threshold(b, jevThreshold))));
    if (topStat(va) === topStat(vb)) topSame++;
  }
  return {
    records: n,
    pearson: round3(pearson(xs, ys)),
    spearman: round3(spearman(xs, ys)),
    meanAbsDiff: round2(mean(xs.map((x, i) => Math.abs(x - ys[i])))),
    meanJaccard: round2(mean(jac)),
    topStatAgreement: `${topSame}/${n}`,
  };
}

const pairs: [Method, Method][] = [
  ['jevEn', 'claude'],
  ['jevKo', 'claude'],
  ['keyword', 'claude'],
  ['jevEn', 'keyword'],
  ['jevEn', 'jevKo'],
];
const agreement = Object.fromEntries(
  pairs.map(([a, b]) => [`${a}~${b}`, { at1_5: pairStats(a, b, 1.5), at0_5: pairStats(a, b, 0.5) }]),
);

/** 작업자가 기대한 주요 능력치를 각 방식이 올렸는지 */
function expectedRecall(m: Method, jevThreshold: number) {
  let hit = 0;
  let total = 0;
  const misses: string[] = [];
  for (const row of rows) {
    const v = vectorOf(row, m);
    if (!v) continue;
    for (const k of row.record.expected) {
      total++;
      if (v[k] >= threshold(m, jevThreshold)) hit++;
      else misses.push(`${row.record.id}:${STAT_LABELS_KO[k]}`);
    }
  }
  return { hit, total, rate: round2(hit / total), misses };
}
const recall = {
  keyword: expectedRecall('keyword', 0.5),
  claude: expectedRecall('claude', 0.5),
  jevEn_at1_5: expectedRecall('jevEn', 1.5),
  jevEn_at0_5: expectedRecall('jevEn', 0.5),
  jevKo_at1_5: expectedRecall('jevKo', 1.5),
  jevKo_at0_5: expectedRecall('jevKo', 0.5),
};

// ── 지연·비용 ────────────────────────────────────────────────

function latencySummary(xs: number[]) {
  return { n: xs.length, p50: Math.round(percentile(xs, 0.5)), p95: Math.round(percentile(xs, 0.95)), mean: Math.round(mean(xs)) };
}
const okCalls = ledger.filter((e) => e.httpStatus === 200);
const latency = {
  jevEn: latencySummary(okCalls.filter((e) => e.lang === 'en' && !e.repeatTag).map((e) => e.latencyMs)),
  jevKo: latencySummary(okCalls.filter((e) => e.lang === 'ko').map((e) => e.latencyMs)),
  jevAll: latencySummary(okCalls.map((e) => e.latencyMs)),
  claudeWall: latencySummary(rows.map((r) => r.claudeWallMs)),
  claudeApi: latencySummary(rows.map((r) => r.claudeApiMs ?? NaN).filter(Number.isFinite)),
  keywordMs: round3(mean(keyword.map((k) => k.elapsedMs))),
};
const sumMicro = (es: LedgerEntry[]) => es.reduce((s, e) => s + (e.costMicro ?? 0), 0);
const cost = {
  tregCalls: ledger.length,
  tregCallsOk: okCalls.length,
  tregTotalMicro: sumMicro(ledger),
  tregEnMeanMicro: round1(mean(okCalls.filter((e) => e.lang === 'en').map((e) => e.costMicro ?? 0))),
  tregKoMeanMicro: round1(mean(okCalls.filter((e) => e.lang === 'ko').map((e) => e.costMicro ?? 0))),
  claudeCliTotalUsd: round3(rows.reduce((s, r) => s + (r.claudeCostUsd ?? 0), 0)),
  claudeCliMeanUsd: round3(mean(rows.map((r) => r.claudeCostUsd ?? 0))),
};

// ── 확신도 ──────────────────────────────────────────────────

interface QuestionPoint {
  id: string;
  lang: 'en' | 'ko';
  stat: StatKey;
  score: number;
  confidence: number;
  claude: number;
  absDiff: number;
}
const points: QuestionPoint[] = [];
for (const row of rows) {
  for (const [lang, file] of [
    ['en', row.en],
    ['ko', row.ko],
  ] as const) {
    if (!file) continue;
    for (const k of STAT_KEYS) {
      const a = file.response.answers[k];
      points.push({
        id: row.record.id,
        lang,
        stat: k,
        score: a.score,
        confidence: a.confidence,
        claude: row.claude[k],
        absDiff: Math.abs(a.score - row.claude[k]),
      });
    }
  }
}
const confidenceBuckets = [0, 0.5, 0.6, 0.7, 0.8, 0.9, 1.01].slice(0, -1).map((lo, i, arr) => {
  const hi = i + 1 < arr.length ? arr[i + 1] : 1.01;
  const inBucket = points.filter((p) => p.lang === 'en' && p.confidence >= lo && p.confidence < hi);
  return {
    range: `${lo.toFixed(1)}–${hi > 1 ? '1.0' : hi.toFixed(1)}`,
    questions: inBucket.length,
    meanAbsDiffVsClaude: round2(mean(inBucket.map((p) => p.absDiff))),
    bigDisagreement: inBucket.filter((p) => p.absDiff >= 2).length,
  };
});

/**
 * 기록 단위 라우팅 규칙 후보: "점수 minScore 이상인 능력치 중 하나라도 확신도가 t 미만이면
 * 그 기록은 Claude로 넘긴다". minScore 0.5 = 반영될 수 있는 능력치 전부, 1.5 = 앱 규칙으로 실제 올리는 능력치만.
 */
function routing(lang: 'en' | 'ko', t: number, minScore: number) {
  const recs = rows.filter((r) => (lang === 'en' ? r.en : r.ko));
  const routed: string[] = [];
  const keptDiff: number[] = [];
  const routedDiff: number[] = [];
  for (const row of recs) {
    const file = (lang === 'en' ? row.en : row.ko) as JevFile;
    const low = STAT_KEYS.some((k) => {
      const a = file.response.answers[k];
      return a.score >= minScore && a.confidence < t;
    });
    const diffs = STAT_KEYS.map((k) => Math.abs(file.response.answers[k].score - row.claude[k]));
    if (low) {
      routed.push(row.record.id);
      routedDiff.push(mean(diffs));
    } else {
      keptDiff.push(mean(diffs));
    }
  }
  return {
    threshold: t,
    minScore,
    routed: routed.length,
    of: recs.length,
    routedIds: routed,
    keptMeanAbsDiff: round2(mean(keptDiff)),
    routedMeanAbsDiff: round2(mean(routedDiff)),
  };
}
const routingTable = {
  en: [0.4, 0.5, 0.6, 0.7].map((t) => routing('en', t, 0.5)),
  ko: [0.4, 0.5, 0.6, 0.7].map((t) => routing('ko', t, 0.5)),
  enApplied: [0.3, 0.4, 0.5, 0.6].map((t) => routing('en', t, 1.5)),
  koApplied: [0.3, 0.4, 0.5, 0.6].map((t) => routing('ko', t, 1.5)),
};
const lowConfidence = points
  .filter((p) => p.confidence < 0.6 && p.score >= 0.5)
  .sort((a, b) => a.confidence - b.confidence);

// ── EN/KO, 재현성, Claude 이상값 ─────────────────────────────

const enKo = (() => {
  const both = rows.filter((r) => r.en && r.ko);
  const perStat = STAT_KEYS.map((k) => ({
    stat: k,
    meanAbsDiff: round2(mean(both.map((r) => Math.abs(r.en!.response.answers[k].score - r.ko!.response.answers[k].score)))),
  }));
  const confEn = mean(both.flatMap((r) => STAT_KEYS.map((k) => r.en!.response.answers[k].confidence)));
  const confKo = mean(both.flatMap((r) => STAT_KEYS.map((k) => r.ko!.response.answers[k].confidence)));
  const bigShifts = both.flatMap((r) =>
    STAT_KEYS.filter((k) => Math.abs(r.en!.response.answers[k].score - r.ko!.response.answers[k].score) >= 1).map(
      (k) => ({
        id: r.record.id,
        stat: k,
        en: round1(r.en!.response.answers[k].score),
        ko: round1(r.ko!.response.answers[k].score),
        claude: r.claude[k],
      }),
    ),
  );
  return { records: both.length, meanConfidenceEn: round2(confEn), meanConfidenceKo: round2(confKo), perStat, bigShifts };
})();

const repeat = ['r16', 'r19']
  .map((id) => {
    const a = loadJev('jev-en', id);
    const b = loadJev('jev-en-rep1', id);
    if (!a || !b) return null;
    const maxScoreDiff = Math.max(...STAT_KEYS.map((k) => Math.abs(a.response.answers[k].score - b.response.answers[k].score)));
    const maxConfDiff = Math.max(
      ...STAT_KEYS.map((k) => Math.abs(a.response.answers[k].confidence - b.response.answers[k].confidence)),
    );
    return { id, maxScoreDiff: round3(maxScoreDiff), maxConfidenceDiff: round3(maxConfDiff) };
  })
  .filter(Boolean);

const claudeAnomalies = rows.flatMap((r) =>
  (r.claudeRaw ?? [])
    .filter((d) => d.delta < 1 || d.delta > 5)
    .map((d) => ({
      id: r.record.id,
      stat: d.key,
      llmDelta: d.delta,
      storedDelta: r.claudeApp?.find((x) => x.key === d.key)?.delta ?? null,
    })),
);

const analysis = {
  generatedAt: new Date().toISOString(),
  jevModel: rows.find((r) => r.en)?.en?.response.model,
  agreement,
  expectedRecall: recall,
  latency,
  cost,
  confidenceBuckets,
  routing: routingTable,
  lowConfidence: lowConfidence.map((p) => ({ ...p, score: round2(p.score), absDiff: round2(p.absDiff) })),
  enKo,
  repeat,
  claudeAnomalies,
};
writeJson(outPath('analysis.json'), analysis);

// ── 보고서용 표 ─────────────────────────────────────────────

const md: string[] = [];
md.push('## 요약 표 (기록별 능력치 증감)', '');
md.push(
  '| id | 분류 | 기록 | 키워드 엔진 | Claude (LLM 원값) | Jev EN → 앱 규칙 | Jev KO → 앱 규칙 | 작업자 기대 |',
  '|---|---|---|---|---|---|---|---|',
);
for (const row of rows) {
  const en = row.en ? fmtDeltas(jevToAppDeltas(jevVector(row.en))) : '—';
  const ko = row.ko ? fmtDeltas(jevToAppDeltas(jevVector(row.ko))) : '(안 돌림)';
  md.push(
    `| ${row.record.id} | ${row.record.category} | ${row.record.rawText} | ${fmtDeltas(row.keyword)} | ${fmtRaw(row.claudeRaw)} | ${en} | ${ko} | ${row.record.expected.map((k) => STAT_LABELS_KO[k]).join(', ')} |`,
  );
}
md.push('');

md.push('## 기록별 상세 (Jev 점수·확신도·단계별 확률)', '');
md.push(
  '점수는 Jev가 돌려준 기대값(단계 0~5에 확률을 곱해 더한 값)이다. 단계별 확률은 0/1/2/3/4/5단계 순서의 백분율. Claude 열은 LLM 원값(괄호 안은 서버가 실제 저장하는 값이 다를 때).',
  '',
);
for (const row of rows) {
  md.push(`### ${row.record.id} · ${row.record.category} — "${row.record.rawText}"`, '');
  md.push(
    '| 능력치 | 키워드 | Claude | Jev EN 점수 | EN 확신도 | EN 단계확률(%) | Jev KO 점수 | KO 확신도 | KO 단계확률(%) |',
    '|---|---|---|---|---|---|---|---|---|',
  );
  const stored = new Map((row.claudeApp ?? []).map((d) => [d.key, d.delta]));
  const raw = new Map<StatKey, number>();
  for (const d of row.claudeRaw ?? []) raw.set(d.key, (raw.get(d.key) ?? 0) + d.delta);
  for (const k of STAT_KEYS) {
    const probs = (f?: JevFile) =>
      f ? [0, 1, 2, 3, 4, 5].map((i) => Math.round((f.response.answers[k].probabilities[String(i)] ?? 0) * 100)).join('/') : '—';
    const sc = (f?: JevFile) => (f ? round1(f.response.answers[k].score).toFixed(1) : '—');
    const cf = (f?: JevFile) => (f ? f.response.answers[k].confidence.toFixed(2) : '—');
    const rawV = raw.get(k);
    const storedV = stored.get(k);
    const claudeCell =
      rawV === undefined ? '0' : storedV !== undefined && storedV !== rawV ? `${rawV} (저장 ${storedV})` : String(rawV);
    md.push(
      `| ${STAT_LABELS_KO[k]} | ${row.keyword[k] || 0} | ${claudeCell} | ${sc(row.en)} | ${cf(row.en)} | ${probs(row.en)} | ${sc(row.ko)} | ${cf(row.ko)} | ${probs(row.ko)} |`,
    );
  }
  md.push('');
}
writeFileSync(outPath('tables.md'), md.join('\n') + '\n', 'utf8');

console.log(JSON.stringify({ agreement, recall: Object.fromEntries(Object.entries(recall).map(([k, v]) => [k, `${v.hit}/${v.total}`])), latency, cost, routing: routingTable, enKo: { ...enKo, bigShifts: enKo.bigShifts.length }, repeat, claudeAnomalies: claudeAnomalies.length }, null, 1));
if (!existsSync(outPath('jev-ko'))) console.warn('jev-ko 결과가 없습니다');

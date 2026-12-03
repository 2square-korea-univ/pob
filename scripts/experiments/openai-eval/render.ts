/**
 * run.ts 결과 → 휴대폰으로 읽는 비교 페이지(index.html + openai.css)와 보고서용 표(tables.md), summary.json.
 * 과금 없음 (파일만 읽는다).
 *
 *   server/node_modules/.bin/tsx scripts/experiments/openai-eval/render.ts --out <결과 폴더> \
 *     [--translate gpt-6.2-sol,gpt-6.1-terra,gpt-6-luna] [--stats gpt-6.1-terra,gpt-6-luna] [--pilot <폴더>,<폴더>]
 *     [--before <예전 raw 폴더>]
 *
 * 첫 번째 모델이 고른 모델이다. <결과 폴더>/notes.json이 있으면 결론·고른 예시를 그 글로 채운다.
 * --before를 주면 고른 모델의 예전 번역(프롬프트를 고치기 전)을 기록마다 나란히 놓고, 고치기 전·뒤 지표를 견준다.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { StatKey } from '../../../packages/shared/src/index.js';
import { STAT_LABELS } from '../../../packages/shared/src/index.js';
import { lowConfidenceStats, parseJevResponse, scoresToStatDeltas } from '../../../server/src/llm/jev/decider.js';
import { JEV_STAT_KEYS } from '../../../server/src/llm/jev/questions.js';
import { EVAL_RECORDS, type EvalRecord } from './records.js';
import type { TranslationRun } from './run.js';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '../../..');
const JEV_DIR = path.join(REPO_ROOT, 'docs/experiments/jev-vs-claude-2026-12-03/jev-en');

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const OUT = arg('out');
if (!OUT) throw new Error('--out <결과 폴더>가 필요합니다');
const TRANSLATE = (arg('translate') ?? 'gpt-6.2-sol,gpt-6.1-terra,gpt-6-luna').split(',');
const STATS = (arg('stats') ?? 'gpt-6.1-terra,gpt-6-luna').split(',');
const PILOTS = (arg('pilot') ?? '').split(',').filter(Boolean);
const BEFORE = arg('before');
const [CHOSEN_T] = TRANSLATE;
const [CHOSEN_S] = STATS;
const RAW = path.join(OUT, 'raw');

interface Delta {
  key: StatKey;
  label: string;
  delta: number;
}
interface StatRun {
  model: string;
  recordId: string;
  rep: number;
  statDeltas: Delta[] | null;
  record: {
    decidedBy: string;
    fallbackReason?: string;
    costMicro?: number | null;
    latencyMs?: number;
    scoring?: string;
    tokens?: { input: number; cached: number; output: number };
  };
}
interface MockRow {
  recordId: string;
  title: string;
  narrative: string[];
  titleBadge: string;
  statDeltas: Delta[];
  loot: string[];
}
interface Notes {
  lead?: string;
  conclusions?: string[];
  best?: { id: string; model: string; rep: number; why: string }[];
  weak?: { id: string; model: string; rep: number; why: string }[];
  limits?: string[];
}

const readJson = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8')) as T;
const rawFile = (kind: string, model: string, id: string, rep: number) =>
  path.join(RAW, `${kind}__${model}__${id}__${rep}.json`);
const maybe = <T>(file: string): T | null => (existsSync(file) ? readJson<T>(file) : null);

const translations = (model: string, id: string) =>
  [1, 2].map((rep) => maybe<TranslationRun>(rawFile('translate', model, id, rep)));
/** 프롬프트를 고치기 전 고른 모델의 번역 (--before) */
const beforeTranslations = (id: string) =>
  [1, 2].map((rep) =>
    BEFORE ? maybe<TranslationRun>(path.join(BEFORE, `translate__${CHOSEN_T}__${id}__${rep}.json`)) : null,
  );
const stats = (model: string, id: string) => [1, 2].map((rep) => maybe<StatRun>(rawFile('stats', model, id, rep)));
const mock = new Map(readJson<MockRow[]>(path.join(OUT, 'mock.json')).map((m) => [m.recordId, m]));
const notes: Notes = maybe<Notes>(path.join(OUT, 'notes.json')) ?? {};

// ── Jev (2026-12-03 실험 응답 → 지금 앱 규칙) ─────────────────

interface JevResult {
  deltas: Delta[];
  low: StatKey[];
}
function jevFor(id: string): JevResult | null {
  const file = path.join(JEV_DIR, `${id}.json`);
  if (!existsSync(file)) return null;
  const parsed = parseJevResponse(readJson<{ response: unknown }>(file).response);
  return { deltas: scoresToStatDeltas(parsed.scores), low: lowConfidenceStats(parsed.scores) };
}

// ── 지표 ─────────────────────────────────────────────────────

const vec = (d: Delta[] | null | undefined) =>
  Object.fromEntries(JEV_STAT_KEYS.map((k) => [k, d?.find((x) => x.key === k)?.delta ?? 0])) as Record<StatKey, number>;
const keySet = (d: Delta[] | null | undefined) => new Set((d ?? []).map((x) => x.key));
const fmt = (d: Delta[] | null | undefined) =>
  d && d.length ? d.map((x) => `${STAT_LABELS[x.key]}+${x.delta}`).join(' ') : '—';
const same = (a: Delta[] | null | undefined, b: Delta[] | null | undefined) => fmt(a) === fmt(b);

function jaccard(a: Set<string>, b: Set<string>): number {
  const union = new Set([...a, ...b]);
  if (union.size === 0) return 1;
  return [...a].filter((x) => b.has(x)).length / union.size;
}
function topKeys(d: Delta[] | null | undefined): StatKey[] {
  if (!d?.length) return [];
  const max = Math.max(...d.map((x) => x.delta));
  return d.filter((x) => x.delta === max).map((x) => x.key);
}
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const pct = (n: number, d: number) => `${n}/${d}`;

const JEV_IDS = EVAL_RECORDS.filter((r) => jevFor(r.id)).map((r) => r.id);

interface Agreement {
  name: string;
  exact: number;
  jaccard: number;
  mad: number;
  top: number;
  recall: number;
  n: number;
}
function agreement(name: string, pick: (id: string) => Delta[] | null | undefined): Agreement {
  const rows = JEV_IDS.map((id) => ({ id, a: pick(id), j: jevFor(id)!.deltas }));
  const record = (id: string) => EVAL_RECORDS.find((r) => r.id === id)!;
  return {
    name,
    n: rows.length,
    exact: rows.filter((r) => same(r.a, r.j)).length,
    jaccard: avg(rows.map((r) => jaccard(keySet(r.a), keySet(r.j)))),
    mad: avg(rows.map((r) => avg(JEV_STAT_KEYS.map((k) => Math.abs(vec(r.a)[k] - vec(r.j)[k]))))),
    top: rows.filter((r) => topKeys(r.a).some((k) => topKeys(r.j).includes(k))).length,
    recall: avg(
      rows.map((r) => {
        const exp = record(r.id).expected ?? [];
        return exp.length ? exp.filter((k) => keySet(r.a).has(k)).length / exp.length : 1;
      }),
    ),
  };
}

const agreements: Agreement[] = [
  ...STATS.map((m) => agreement(`OpenAI ${m}`, (id) => stats(m, id)[0]?.statDeltas ?? null)),
  agreement('키워드 엔진 (지금 mock)', (id) => mock.get(id)?.statDeltas),
];
const jevSelf = agreement('Jev 자기 자신 (기준)', (id) => jevFor(id)!.deltas);
void jevSelf;

interface StatSummary {
  model: string;
  calls: number;
  decided: number;
  fallbacks: Record<string, number>;
  repSame: number;
  repN: number;
  costAvg: number;
  latencyAvg: number;
  scoring: Record<string, number>;
}
function statSummary(model: string): StatSummary {
  const runs = EVAL_RECORDS.flatMap((r) => stats(model, r.id)).filter((x): x is StatRun => !!x);
  const fallbacks: Record<string, number> = {};
  const scoring: Record<string, number> = {};
  for (const r of runs) {
    if (r.record.fallbackReason) fallbacks[r.record.fallbackReason] = (fallbacks[r.record.fallbackReason] ?? 0) + 1;
    if (r.record.scoring) scoring[r.record.scoring] = (scoring[r.record.scoring] ?? 0) + 1;
  }
  const pairs = EVAL_RECORDS.map((r) => stats(model, r.id)).filter(([a, b]) => a && b);
  return {
    model,
    calls: runs.length,
    decided: runs.filter((r) => r.record.decidedBy === 'openai').length,
    fallbacks,
    repSame: pairs.filter(([a, b]) => same(a!.statDeltas, b!.statDeltas)).length,
    repN: pairs.length,
    costAvg: avg(runs.map((r) => r.record.costMicro ?? 0)),
    latencyAvg: avg(runs.map((r) => r.record.latencyMs ?? 0)),
    scoring,
  };
}

interface TranslateSummary {
  model: string;
  calls: number;
  ok: number;
  failures: string[];
  costAvg: number;
  costTotal: number;
  latencyAvg: number;
  latencyMax: number;
  titleSame: number;
  firstWordSame: number;
  pairs: number;
  titleLenAvg: number;
  titleLenMax: number;
  lineLenMax: number;
  linesOver: number;
  topOpeners: [string, number][];
  literal: number;
  /** 작은 승리의 깃발이 나온 번역 수 */
  commonLoot: number;
}
/** 서사·제목에 현실 낱말이 그대로 남았는지 (번역이 덜 된 정도를 거칠게 본다) */
const LITERAL = /버스|지하철|지옥철|출근|퇴근|회사|헬스장|러닝머신|엑셀|보고서|면접|토익|넷플|편의점|화장실|카페|km|병원|약국|주사|분유|냉장고|김치찌개|오답노트|복권/;
const firstWord = (s: string) => s.replace(/^[“"'‘]/, '').split(/\s+/)[0] ?? '';

const COMMON_LOOT_NAME = '작은 승리의 깃발';

/** 기록 속 숫자 표현 (숫자, 만·천 원, 절반, 한두세 번·개·공기·시간) — 둘 이상이면 "숫자가 여럿인 기록" */
const NUMBER_WORD = /\d+|만 원|천 원|절반|[한두세네] ?(?:번|개|공기|시간)/g;
const MULTI_NUMBER = EVAL_RECORDS.filter((r) => (r.rawText.match(NUMBER_WORD) ?? []).length >= 2);

function translateSummary(
  model: string,
  pick: (id: string) => (TranslationRun | null)[] = (id) => translations(model, id),
): TranslateSummary {
  const runs = EVAL_RECORDS.flatMap((r) => pick(r.id)).filter((x): x is TranslationRun => !!x);
  const ok = runs.filter((r) => r.ok && r.result);
  const pairs = EVAL_RECORDS.map((r) => pick(r.id)).filter(([a, b]) => a?.ok && b?.ok);
  const openers = new Map<string, number>();
  for (const r of ok) {
    const w = firstWord(r.result!.narrative[0]);
    openers.set(w, (openers.get(w) ?? 0) + 1);
  }
  const lines = ok.flatMap((r) => r.result!.narrative);
  return {
    model,
    calls: runs.length,
    ok: ok.length,
    failures: runs.filter((r) => !r.ok).map((r) => `${r.recordId}#${r.rep}: ${r.error}`),
    costAvg: avg(ok.map((r) => r.costMicro ?? 0)),
    costTotal: runs.reduce((s, r) => s + (r.costMicro ?? 0), 0),
    latencyAvg: avg(ok.map((r) => r.trace?.latencyMs ?? 0)),
    latencyMax: Math.max(0, ...ok.map((r) => r.trace?.latencyMs ?? 0)),
    pairs: pairs.length,
    titleSame: pairs.filter(([a, b]) => a!.result!.title === b!.result!.title).length,
    firstWordSame: pairs.filter(([a, b]) => firstWord(a!.result!.narrative[0]) === firstWord(b!.result!.narrative[0])).length,
    titleLenAvg: avg(ok.map((r) => [...r.result!.title].length)),
    titleLenMax: Math.max(0, ...ok.map((r) => [...r.result!.title].length)),
    lineLenMax: Math.max(0, ...lines.map((l) => [...l].length)),
    linesOver: lines.filter((l) => [...l].length > 45).length,
    topOpeners: [...openers.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4),
    literal: ok.filter((r) =>
      LITERAL.test([r.result!.title, ...r.result!.narrative, r.result!.titleBadge, r.result!.shareCardText].join(' ')),
    ).length,
    commonLoot: ok.filter((r) => r.result!.loot.includes(COMMON_LOOT_NAME)).length,
  };
}

const tSummaries = TRANSLATE.map((m) => translateSummary(m));
const beforeSummary = BEFORE ? { ...translateSummary(CHOSEN_T, beforeTranslations), model: `${CHOSEN_T} (고치기 전)` } : null;
const sSummaries = STATS.map(statSummary);

function pilotCost(dir: string): number {
  const raw = path.join(dir, 'raw');
  if (!existsSync(raw)) return 0;
  return readdirSync(raw).reduce((sum, f) => {
    const d = readJson<{ costMicro?: number | null; record?: { costMicro?: number | null } }>(path.join(raw, f));
    return sum + (d.costMicro ?? d.record?.costMicro ?? 0);
  }, 0);
}
const evalCost =
  tSummaries.reduce((s, t) => s + t.costTotal, 0) +
  STATS.reduce(
    (s, m) =>
      s +
      EVAL_RECORDS.flatMap((r) => stats(m, r.id)).reduce((x, r) => x + (r?.record.costMicro ?? 0), 0),
    0,
  );
const pilotsCost = PILOTS.reduce((s, d) => s + pilotCost(d), 0);
const usd = (micro: number, digits = 4) => `$${(micro / 1e6).toFixed(digits)}`;

// ── 표 (markdown) ────────────────────────────────────────────

const md: string[] = [];
md.push('## 번역 모델 비교', '');
md.push('| 모델 | 성공 | 기록당 비용 | 평균 지연 | 같은 기록 두 번: 제목 같음 | 첫 어절 같음 | 제목 평균 글자 | 45자 넘는 문장 | 현실 낱말 남음 | 작은 승리의 깃발 | 자주 쓴 첫 어절 |');
md.push('|---|---|---|---|---|---|---|---|---|---|---|');
for (const t of [...tSummaries, ...(beforeSummary ? [beforeSummary] : [])]) {
  md.push(
    `| ${t.model} | ${pct(t.ok, t.calls)} | ${usd(t.costAvg)} | ${(t.latencyAvg / 1000).toFixed(1)}초 (최대 ${(t.latencyMax / 1000).toFixed(1)}) | ${pct(t.titleSame, t.pairs)} | ${pct(t.firstWordSame, t.pairs)} | ${t.titleLenAvg.toFixed(1)} (최대 ${t.titleLenMax}) | ${t.linesOver} | ${pct(t.literal, t.ok)} | ${pct(t.commonLoot, t.ok)} | ${t.topOpeners.map(([w, n]) => `${w}(${n})`).join(', ')} |`,
  );
}
md.push('');
for (const t of tSummaries) if (t.failures.length) md.push(`- ${t.model} 실패: ${t.failures.join(' / ')}`);
md.push('', '## 능력치: Jev 실험(2026-12-03, 영어판 → 지금 앱 규칙)과의 일치', '');
md.push('| 결정 방식 | 완전히 같음 | 오른 능력치 겹침(자카드) | 능력치당 평균 차이 | 가장 크게 오른 능력치 일치 | 작업자 기대 포함률 |');
md.push('|---|---|---|---|---|---|');
for (const a of agreements) {
  md.push(
    `| ${a.name} | ${pct(a.exact, a.n)} | ${a.jaccard.toFixed(2)} | ${a.mad.toFixed(2)} | ${pct(a.top, a.n)} | ${(a.recall * 100).toFixed(0)}% |`,
  );
}
md.push('', '| 능력치 모델 | 정함 | 넘김 | 같은 기록 두 번 같은 결과 | 기록당 비용 | 평균 지연 | 점수 방식 |');
md.push('|---|---|---|---|---|---|---|');
for (const s of sSummaries) {
  md.push(
    `| ${s.model} | ${pct(s.decided, s.calls)} | ${Object.entries(s.fallbacks).map(([k, v]) => `${k} ${v}`).join(', ') || '없음'} | ${pct(s.repSame, s.repN)} | ${usd(s.costAvg, 5)} | ${(s.latencyAvg / 1000).toFixed(1)}초 | ${Object.entries(s.scoring).map(([k, v]) => `${k} ${v}`).join(', ')} |`,
  );
}
md.push('', '## 기록별 능력치', '');
md.push(`| id | 기록 | OpenAI ${CHOSEN_S} | ${STATS.slice(1).map((m) => `OpenAI ${m}`).join(' | ')} | Jev(12-03) | 키워드 엔진 |`);
md.push(`|---|---|---|${STATS.slice(1).map(() => '---|').join('')}---|---|`);
for (const r of EVAL_RECORDS) {
  const j = jevFor(r.id);
  const cells = STATS.map((m) => {
    const [a, b] = stats(m, r.id);
    const first = a?.statDeltas ? fmt(a.statDeltas) : `넘김(${a?.record.fallbackReason ?? '?'})`;
    return b && !same(a?.statDeltas, b.statDeltas) ? `${first} / 두 번째: ${b.statDeltas ? fmt(b.statDeltas) : `넘김(${b.record.fallbackReason})`}` : first;
  });
  md.push(
    `| ${r.id} | ${r.rawText} | ${cells.join(' | ')} | ${j ? `${fmt(j.deltas)}${j.low.length ? ' (확신도 낮아 넘김)' : ''}` : '—'} | ${fmt(mock.get(r.id)?.statDeltas)} |`,
  );
}
md.push('', '## 비용', '');
md.push(`- 이번 평가(본 실행): ${usd(evalCost, 3)}`);
if (PILOTS.length) md.push(`- 프롬프트 다듬기 예비 실행 ${PILOTS.length}번: ${usd(pilotsCost, 3)}`);
md.push(`- 합계: ${usd(evalCost + pilotsCost, 3)}`);
writeFileSync(path.join(OUT, 'tables.md'), md.join('\n') + '\n', 'utf8');

writeFileSync(
  path.join(OUT, 'summary.json'),
  JSON.stringify(
    {
      translate: tSummaries,
      translateBefore: beforeSummary,
      stats: sSummaries,
      agreements,
      evalCostMicro: evalCost,
      pilotsCostMicro: pilotsCost,
    },
    null,
    2,
  ) + '\n',
  'utf8',
);

// ── HTML ─────────────────────────────────────────────────────

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function chips(d: Delta[] | null | undefined, gain = false): string {
  if (!d?.length) return '<span class="none">없음</span>';
  return d.map((x) => `<span class="chip${gain ? ' chip--gain' : ''}">${esc(STAT_LABELS[x.key])} +${x.delta}</span>`).join('');
}

function story(run: TranslationRun | null, label: string, big = false): string {
  if (!run) return `<div class="story"><p class="story-label">${esc(label)}</p><p class="none">결과 없음</p></div>`;
  if (!run.ok || !run.result) {
    return `<div class="story story--fail"><p class="story-label">${esc(label)}</p><p>실패해서 mock으로 넘어갔어요: ${esc(run.error ?? '')}</p></div>`;
  }
  const r = run.result;
  return `<div class="story${big ? ' story--big' : ''}">
<p class="story-label">${esc(label)}</p>
<p class="story-title">${esc(r.title)}</p>
<ol class="lines">${r.narrative.map((l) => `<li>${esc(l)}</li>`).join('')}</ol>
<dl class="facts"><dt>칭호</dt><dd>${esc(r.titleBadge)}</dd><dt>전리품</dt><dd>${esc(r.loot.join(', '))}</dd><dt>한 줄</dt><dd>${esc(r.subtitle)}</dd><dt>공유 문장</dt><dd>${esc(r.shareCardText)}</dd></dl>
</div>`;
}

function mockStory(m: MockRow | undefined): string {
  if (!m) return '';
  return `<div class="story story--old">
<p class="story-label">옛 mock (키워드 엔진)</p>
<p class="story-title">${esc(m.title)}</p>
<ol class="lines">${m.narrative.map((l) => `<li>${esc(l)}</li>`).join('')}</ol>
<dl class="facts"><dt>칭호</dt><dd>${esc(m.titleBadge)}</dd><dt>전리품</dt><dd>${esc(m.loot.join(', '))}</dd></dl>
</div>`;
}

function statRows(r: EvalRecord): string {
  const rows: string[] = [];
  STATS.forEach((m, i) => {
    const [a, b] = stats(m, r.id);
    const val = a?.statDeltas ? chips(a.statDeltas, i === 0) : `<span class="none">넘김 (${esc(a?.record.fallbackReason ?? '없음')})</span>`;
    const again = b && !same(a?.statDeltas, b.statDeltas) ? `<span class="again">두 번째: ${b.statDeltas ? esc(fmt(b.statDeltas)) : '넘김'}</span>` : '';
    rows.push(`<dt>OpenAI ${esc(m)}${i === 0 ? ' (고름)' : ''}</dt><dd>${val}${again}</dd>`);
  });
  const j = jevFor(r.id);
  if (j) rows.push(`<dt>Jev (12-03 실험)</dt><dd>${chips(j.deltas)}${j.low.length ? '<span class="again">확신도가 낮아 실제로는 넘김</span>' : ''}</dd>`);
  rows.push(`<dt>키워드 엔진</dt><dd>${chips(mock.get(r.id)?.statDeltas)}</dd>`);
  return `<dl class="stats">${rows.join('')}</dl>`;
}

function recordArticle(r: EvalRecord): string {
  const [a, b] = translations(CHOSEN_T, r.id);
  const [oldA, oldB] = beforeTranslations(r.id);
  const before = BEFORE
    ? `<div class="pair">${story(oldA, `${CHOSEN_T} 고치기 전 1번째`)}${story(oldB, `${CHOSEN_T} 고치기 전 2번째`)}</div>`
    : '';
  const others = TRANSLATE.slice(1)
    .map((m) => {
      const [x, y] = translations(m, r.id);
      return `<div class="pair">${story(x, `${m} 1번째`)}${story(y, `${m} 2번째`)}</div>`;
    })
    .join('');
  return `<article class="rec" id="${r.id}" aria-labelledby="${r.id}-h">
<h3 id="${r.id}-h">${esc(r.id)} ${esc(r.category)}</h3>
<blockquote class="log">${esc(r.rawText)}</blockquote>
<div class="pair">${story(a, `${CHOSEN_T} 1번째`, true)}${story(b, `${CHOSEN_T} 2번째 (1번째를 최근 이야기로 넣고)`, true)}</div>
${statRows(r)}
<details><summary>${BEFORE ? '고치기 전 번역, ' : ''}다른 모델과 옛 mock 보기</summary>${before}${others}<div class="pair">${mockStory(mock.get(r.id))}</div></details>
</article>`;
}

function picked(list: Notes['best'], heading: string, id: string): string {
  if (!list?.length) return '';
  return `<h2 id="${id}">${esc(heading)}</h2><ol class="picks">${list
    .map((p) => {
      const run = translations(p.model, p.id)[p.rep - 1];
      const rec = EVAL_RECORDS.find((x) => x.id === p.id)!;
      const r = run?.result;
      return `<li><p class="pick-log">${esc(rec.rawText)}</p>${
        r ? `<p class="pick-title">${esc(r.title)}</p><p>${esc(r.narrative.join(' '))}</p>` : ''
      }<p class="pick-why">${esc(p.model)} ${p.rep}번째. ${esc(p.why)}</p></li>`;
    })
    .join('')}</ol>`;
}

/** 숫자가 둘 이상인 기록 — 고치기 전에는 숫자마다 지어낸 단위를 붙여 뼈대가 흐려졌다 (남은 일 3) */
function multiNumberSection(): string {
  if (!BEFORE || !MULTI_NUMBER.length) return '';
  const line = (run: TranslationRun | null) =>
    run?.ok && run.result ? `<p class="pick-title">${esc(run.result.title)}</p><p>${esc(run.result.narrative.join(' '))}</p>` : '<p class="none">결과 없음</p>';
  return `<h2 id="s-num">숫자가 여럿인 기록: 고치기 전과 뒤</h2>
<p>판타지 단위로 바꾸는 숫자를 한 장면에 하나로 줄였어요. 나머지 숫자는 "직전", "늦게까지"처럼 말로 풀어요.</p>
<ol class="picks">${MULTI_NUMBER.map((r) => {
    const [a, b] = translations(CHOSEN_T, r.id);
    const [x, y] = beforeTranslations(r.id);
    return `<li><p class="pick-log">${esc(r.id)} ${esc(r.rawText)}</p><p class="pick-why">고치기 전</p>${line(x)}${line(y)}<p class="pick-why">고친 뒤</p>${line(a)}${line(b)}</li>`;
  }).join('')}</ol>`;
}

function mdTableToHtml(lines: string[]): string {
  const rows = lines.filter((l) => l.startsWith('|') && !/^\|[-|]+\|$/.test(l));
  const cells = (l: string) => l.slice(1, -1).split(' | ').map((c) => c.trim());
  const [head, ...body] = rows;
  return `<div class="tbl" role="region" aria-label="표, 옆으로 밀어 보기" tabindex="0"><table><thead><tr>${cells(head)
    .map((c) => `<th>${esc(c)}</th>`)
    .join('')}</tr></thead><tbody>${body
    .map((l) => `<tr>${cells(l).map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`)
    .join('')}</tbody></table></div>`;
}
function section(title: string): string[] {
  const start = md.indexOf(title);
  const rest = md.slice(start + 1);
  const end = rest.findIndex((l, i) => i > 1 && l === '');
  return rest.slice(0, end < 0 ? undefined : end).filter(Boolean);
}
const tableBlocks = (title: string) => {
  const lines = section(title);
  // 표가 아닌 줄을 만나면 다음 표를 새로 시작한다
  const groups: string[][] = [[]];
  for (const l of lines) {
    if (l.startsWith('|')) groups[groups.length - 1].push(l);
    else groups.push([]);
  }
  return groups.filter((g) => g.length > 0).map(mdTableToHtml).join('');
};

const toc = [
  ['s1', '결론 먼저'],
  ...(notes.best?.length ? [['s-best', '가장 재밌었던 예시']] : []),
  ...(notes.weak?.length ? [['s-weak', '아쉬운 예시']] : []),
  ...(BEFORE && MULTI_NUMBER.length ? [['s-num', '숫자가 여럿인 기록: 고치기 전과 뒤']] : []),
  ['s2', '기록별 결과'],
  ['s3', '번역 모델 비교'],
  ['s4', '능력치 일치도'],
  ['s5', '비용'],
  ...(notes.limits?.length ? [['s6', '한계']] : []),
  ['s7', '다시 돌리는 법'],
];

const html = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>OpenAI 번역 평가 | 하루던전 디자인</title>
<meta name="description" content="기록 ${EVAL_RECORDS.length}개를 OpenAI 모델 ${TRANSLATE.length}개로 두 번씩 판타지 번역하고, 능력치를 Jev 실험과 견준 평가(2026-12-04).">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Hahmlet:wght@700&family=IBM+Plex+Sans+KR:wght@400;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="openai.css">
</head>
<body>
<header class="bar"><a href="../../index.html#jev">하루던전 디자인 한곳으로</a></header>
<main class="doc">
<h1>판타지 번역을 OpenAI로: 모델 평가</h1>
${notes.lead ? `<p class="lead">${esc(notes.lead)}</p>` : ''}
<nav class="toc" aria-label="차례"><h2>차례</h2><ol>${toc.map(([id, t]) => `<li><a href="#${id}">${esc(t)}</a></li>`).join('')}</ol></nav>
<h2 id="s1">결론 먼저</h2>
<ol class="conclusions">${(notes.conclusions ?? ['notes.json에 결론을 적으면 여기에 나와요.']).map((c) => `<li>${esc(c)}</li>`).join('')}</ol>
${picked(notes.best, '가장 재밌었던 예시', 's-best')}
${picked(notes.weak, '아쉬운 예시', 's-weak')}
${multiNumberSection()}
<h2 id="s2">기록별 결과</h2>
<p>기록마다 고른 모델(${esc(CHOSEN_T)})의 번역 두 개, 능력치, 그 아래 접힌 칸에 다른 모델과 옛 mock 결과가 있어요. 두 번째 번역의 프롬프트에는 첫 번째 번역이 "최근 이야기"로 들어갔어요. 연두색 칩이 이제 앱이 실제로 올리는 능력치예요.</p>
${EVAL_RECORDS.map(recordArticle).join('\n')}
<h2 id="s3">번역 모델 비교</h2>
${tableBlocks('## 번역 모델 비교')}
<h2 id="s4">능력치 일치도</h2>
<p>Jev 열은 2026-12-03 실험에서 받은 Jev 영어판 응답을 지금 앱 규칙(1.5 이상, 반올림 1~5, 최대 5개)으로 바꾼 값이에요. 기록 r01~r20만 Jev 결과가 있어요.</p>
${tableBlocks('## 능력치: Jev 실험(2026-12-03, 영어판 → 지금 앱 규칙)과의 일치')}
<h2 id="s5">비용</h2>
<ul class="costs"><li>이번 평가(본 실행): ${usd(evalCost, 3)}</li>${PILOTS.length ? `<li>프롬프트 다듬기 예비 실행: ${usd(pilotsCost, 3)}</li>` : ''}<li>합계: ${usd(evalCost + pilotsCost, 3)}</li></ul>
${notes.limits?.length ? `<h2 id="s6">한계</h2><ul class="limits">${notes.limits.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}
<h2 id="s7">다시 돌리는 법</h2>
<pre><code>server/node_modules/.bin/tsx scripts/experiments/openai-eval/run.ts --out &lt;폴더&gt; \\
  --translate ${esc(TRANSLATE.join(','))} --stats ${esc(STATS.join(','))} --reps 2 --budget 5
server/node_modules/.bin/tsx scripts/experiments/openai-eval/render.ts --out &lt;폴더&gt;</code></pre>
</main>
<footer class="end"><p>기록은 scripts/experiments/openai-eval/records.ts, Jev 값은 docs/experiments/jev-vs-claude-2026-12-03의 응답 파일, 번역과 능력치는 2026-12-04 OpenAI Responses API 실제 호출 결과예요. 이 폴더는 git에 들어가지 않아요.</p></footer>
</body>
</html>
`;
writeFileSync(path.join(OUT, 'index.html'), html, 'utf8');
console.log(`index.html, tables.md, summary.json 씀 — 평가 ${usd(evalCost)} + 예비 ${usd(pilotsCost)}`);

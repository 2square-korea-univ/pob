/**
 * 번역 묶음 표본 비교 페이지 — 휴대폰으로 읽는 index.html + library.css. 과금 없음 (파일만 읽는다).
 *
 *   server/node_modules/.bin/tsx scripts/translation-library/render.ts --work <작업 폴더> --out <페이지 폴더>
 *
 * 보여 주는 것: 숫자 요약, 사용자 기록(평가 기록 33개) → 서버가 고른 묶음 번역, 같은 기록 세 번,
 * 씨앗 몇 개와 그 변주 전부, 테마(상태창·하루강호) 변주, 걸러진 이유. <작업 폴더>/notes.json이 있으면 좋은·아쉬운 예시를,
 * matching-before.json·matching-after.json(matching.ts)이 있으면 매칭 전후 표를 싣는다.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

import { MockAdventureProvider } from '../../server/src/llm/mockProvider.js';
import { loadTranslationLibrary, type LibraryPick, type TranslationLibrary } from '../../server/src/llm/library/library.js';
import type { LibraryEntry } from '../../server/src/llm/library/types.js';
import { EVAL_RECORDS } from '../experiments/openai-eval/records.js';
import { batchCost } from './batch.js';
import type { MatchingDraw, MatchingResult, MatchingSet } from './matching.js';
import { arg, readJson, REPO_ROOT, type Seed, usd, workDir } from './common.js';

const WORK = workDir();
const OUT = arg('out');
if (!OUT) throw new Error('--out <페이지 폴더>가 필요합니다');
const LIB_DIR = path.join(REPO_ROOT, 'server/translations');

interface BuildSummary {
  theme: string;
  seeds: number;
  responses: number;
  kept: number;
  rejected: number;
  rejectedRate: number;
  reasons: Record<string, number>;
  examples: Record<string, string[]>;
  file: string;
  bytes: number;
  plainBytes: number;
}

interface Notes {
  good?: { log: string; title: string; why: string }[];
  weak?: { log: string; title: string; why: string }[];
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** 같은 입력이면 같은 페이지가 나오게 고정한 난수 */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const summaries: BuildSummary[] = ['normal', 'hunter', 'murim']
  .map((t) => path.join(WORK, `build-${t}.json`))
  .filter((f) => existsSync(f))
  .map((f) => readJson<BuildSummary>(f));
const normalSummary = summaries.find((s) => s.theme === 'normal');
const libraries = new Map<string, TranslationLibrary>();
for (const s of summaries) {
  const lib = loadTranslationLibrary(LIB_DIR, s.theme);
  if (lib) libraries.set(s.theme, lib);
}
const normal = libraries.get('normal');
if (!normal || !normalSummary) throw new Error('normal 묶음이 없습니다 (build 먼저)');
const seeds = readJson<Seed[]>(path.join(WORK, 'seeds.json'));
const notes: Notes = existsSync(path.join(WORK, 'notes.json')) ? readJson<Notes>(path.join(WORK, 'notes.json')) : {};
const costs = batchCost(path.join(WORK, 'out'));
const seedDir = path.join(WORK, 'seed-raw');
const seedRawCost = readdirSync(seedDir).reduce(
  (sum, f) => sum + (readJson<{ costMicro: number | null }>(path.join(seedDir, f)).costMicro ?? 0),
  0,
);
const totalCost = costs.reduce((s, r) => s + r.micro, 0) + seedRawCost;

/** 묶음 항목 전체 (씨앗별 변주 보기용) */
function entriesOf(theme: string): LibraryEntry[] {
  const plain = path.join(LIB_DIR, theme, 'library.jsonl');
  const text = existsSync(plain) ? readFileSync(plain, 'utf8') : gunzipSync(readFileSync(`${plain}.gz`)).toString('utf8');
  return text
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as LibraryEntry);
}

const allEntries = new Map<string, LibraryEntry[]>();
for (const theme of libraries.keys()) allEntries.set(theme, entriesOf(theme));
const bySeed = (theme: string) => {
  const m = new Map<string, LibraryEntry[]>();
  for (const e of allEntries.get(theme) ?? []) {
    if (!m.has(e.seedId)) m.set(e.seedId, []);
    m.get(e.seedId)!.push(e);
  }
  return m;
};
const normalBySeed = bySeed('normal');

function storyCard(entry: Pick<LibraryEntry, 'title' | 'narrative'>, label: string, extra = ''): string {
  return `<div class="story${extra}">
  <p class="story-label">${esc(label)}</p>
  <p class="story-title">「${esc(entry.title)}」</p>
  <ul class="lines">${entry.narrative.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
</div>`;
}

function pickCard(pick: LibraryPick | null, mockTitle: string, mockLines: string[]): string {
  if (!pick) {
    return `<div class="story story--old">
  <p class="story-label">맞는 씨앗 없음 → 키워드 엔진(mock)</p>
  <p class="story-title">「${esc(mockTitle)}」</p>
  <ul class="lines">${mockLines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
</div>`;
  }
  const mode = pick.mode === 'full' ? '통째로' : '제목 + 숫자 없는 한 문장';
  return `<div class="story story--big">
  <p class="story-label">묶음에서 고름, ${mode}</p>
  <p class="story-title">「${esc(pick.entry.title)}」</p>
  <ul class="lines">${pick.narrative.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
  <dl class="facts"><dt>고른 씨앗</dt><dd>${esc(pick.entry.seed)}</dd><dt>변주</dt><dd>${esc(pick.entry.id)}</dd></dl>
</div>`;
}

const mock = new MockAdventureProvider();
async function mockOf(rawText: string) {
  const out = await mock.generate({
    rawText,
    moodTags: [],
    activityTags: [],
    date: '2026-12-07',
    locale: 'ko-KR',
    profile: { displayName: '모험가', level: 1, className: '탐험가', streakDays: 0 },
    stillOverseas: () => true, // 사용자의 기록이 아니라 실험용 문장이다
  });
  return { title: out.title, lines: out.narrative };
}

// ── 사용자 기록 → 고른 번역 ───────────────────────────────────
const random = seeded(20261207);
const userRows: string[] = [];
let matched = 0;
let fullCount = 0;
for (const record of EVAL_RECORDS) {
  const pick = normal.pick({ rawText: record.rawText }, random);
  if (pick) matched++;
  if (pick?.mode === 'full') fullCount++;
  const m = await mockOf(record.rawText);
  userRows.push(`<section class="rec" id="u-${record.id}">
  <p class="rec-label">${esc(record.category)}</p>
  <p class="log">${esc(record.rawText)}</p>
  <div class="pair">${pickCard(pick, m.title, m.lines)}</div>
</section>`);
}

// ── 같은 기록 세 번 ──────────────────────────────────────────
const REPEATS = ['출근함', '버텼다.', '야근 3시간 했다', '낮잠 잤다', '친구랑 저녁 먹었다'];
const repeatRows: string[] = [];
for (const rawText of REPEATS) {
  const recentTitles: string[] = [];
  const cards: string[] = [];
  for (let i = 1; i <= 3; i++) {
    const pick = normal.pick({ rawText, recentTitles }, random);
    if (!pick) {
      const m = await mockOf(rawText);
      cards.push(pickCard(null, m.title, m.lines));
      continue;
    }
    recentTitles.unshift(pick.entry.title);
    cards.push(storyCard({ title: pick.entry.title, narrative: pick.narrative }, `${i}번째, ${pick.mode === 'full' ? '통째로' : '제목 + 한 문장'}, 씨앗 "${pick.entry.seed}"`));
  }
  repeatRows.push(`<section class="rec"><p class="log">${esc(rawText)}</p><div class="trio">${cards.join('')}</div></section>`);
}

// ── 씨앗과 변주 ─────────────────────────────────────────────
const categories = [...new Set(seeds.map((s) => s.category))];
const showcase = categories
  .filter((_, i) => i % 4 === 0)
  .map((c) => seeds.find((s) => s.category === c && (normalBySeed.get(s.id)?.length ?? 0) >= 6))
  .filter((s): s is Seed => !!s);
const seedRows = showcase.map((seed) => {
  const variants = (normalBySeed.get(seed.id) ?? []).sort((a, b) => a.id.localeCompare(b.id));
  return `<section class="rec" id="${seed.id}">
  <p class="rec-label">${esc(seed.category)}</p>
  <p class="story-label">변주 ${variants.length}개, 핵심 낱말 ${esc(seed.keywords.join(' / '))}</p>
  <p class="log">${esc(seed.text)}</p>
  <div class="grid">${variants.map((v) => storyCard(v, v.id.split('-').pop()!)).join('')}</div>
</section>`;
});

// ── 테마 변주 ───────────────────────────────────────────────
const themeRows: string[] = [];
const hunterBySeed = bySeed('hunter');
const murimBySeed = bySeed('murim');
for (const seedId of [...hunterBySeed.keys()].filter((id) => murimBySeed.has(id)).filter((_, i) => i % 40 === 0).slice(0, 6)) {
  const seed = seeds.find((s) => s.id === seedId)!;
  const cards = [
    ...(normalBySeed.get(seedId) ?? []).slice(0, 1).map((e) => storyCard(e, '노말')),
    ...(hunterBySeed.get(seedId) ?? []).slice(0, 1).map((e) => storyCard(e, '상태창 (hunter)')),
    ...(murimBySeed.get(seedId) ?? []).slice(0, 1).map((e) => storyCard(e, '하루강호 (murim)')),
  ];
  themeRows.push(`<section class="rec"><p class="log">${esc(seed.text)}</p><div class="trio">${cards.join('')}</div></section>`);
}

// ── 걸러진 것 ───────────────────────────────────────────────
const filterTables = summaries.map((s) => {
  const rows = Object.entries(s.reasons)
    .sort((a, b) => b[1] - a[1])
    .map(
      ([reason, n]) =>
        `<tr><td>${esc(reason)}</td><td>${n}</td><td>${(s.examples[reason] ?? []).slice(0, 3).map(esc).join('<br>')}</td></tr>`,
    )
    .join('');
  return `<h3 class="sub">${esc(s.theme)}: 응답 ${s.responses}개 중 ${s.rejected}개 걸러짐 (${(s.rejectedRate * 100).toFixed(1)}%)</h3>
<div class="tbl"><table><thead><tr><th>이유</th><th>수</th><th>예 (씨앗 → 걸린 낱말)</th></tr></thead><tbody>${rows}</tbody></table></div>`;
});

// ── 매칭 전후 (중심 활동) ────────────────────────────────────
const matchingFile = (label: string) => path.join(WORK, `matching-${label}.json`);
const before = existsSync(matchingFile('before')) ? readJson<MatchingResult>(matchingFile('before')) : null;
const after = existsSync(matchingFile('after')) ? readJson<MatchingResult>(matchingFile('after')) : null;
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

function drawCard(draw: MatchingDraw | null, when: '전' | '후'): string {
  if (!draw) {
    return `<div class="story story--old"><p class="story-label">${when}, 맞는 씨앗 없음</p><p class="story-title">mock (키워드 엔진 문장)</p></div>`;
  }
  const verdict = draw.hit ? '중심 활동 맞음' : '다른 활동';
  const mode = draw.mode === 'full' ? '통째로' : '제목 + 한 문장';
  const story =
    when === '후'
      ? `<p class="story-title">「${esc(draw.title)}」</p><ul class="lines">${draw.narrative.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`
      : '';
  return `<div class="story${when === '전' ? ' story--old' : ''}"><p class="story-label">${when}, ${verdict}, ${mode}</p>${story}
  <dl class="facts"><dt>고른 씨앗</dt><dd>${esc(draw.seed)}</dd><dt>씨앗 분류</dt><dd>${esc(draw.category)}</dd></dl></div>`;
}

function matchingRows(b: MatchingSet, a: MatchingSet): string {
  return a.records
    .map((rec, i) => {
      const old = b.records[i]?.text === rec.text ? b.records[i].picks[0] : null;
      return `<section class="rec"><p class="rec-label">중심 활동: ${esc(rec.central)}</p><p class="log">${esc(rec.text)}</p>
<div class="pair">${drawCard(old, '전')}${drawCard(rec.picks[0], '후')}</div></section>`;
    })
    .join('\n');
}

const matchingSection =
  before && after
    ? `<h2 id="matching">매칭 전후: 중심 활동</h2>
<p>여러 일이 섞인 긴 기록이나 줄임말 기록이 짧은 씨앗 하나에 걸리던 것을 고쳤어요. 이제 기록에서 중심 활동을 먼저 고르고(몸을 쓴 일이 출퇴근 같은 배경보다, 그날의 일이 기분보다 앞서요), 그 활동이 있는 씨앗만 봐요. 줄임말·신조어(오운완, 하체, 필테, 카공, ㄹㅇ 등)는 사전으로 풀어요. 맞는 씨앗이 없으면 지금처럼 mock이에요.</p>
<p>기록마다 ${after.draws}번 뽑아서, 고른 씨앗의 분류가 그 기록의 중심 활동으로 쳐 줄 분류인지 셌어요. 분류는 씨앗을 만들 때 붙은 것이라 매처의 사전과 따로예요. 60개는 사전을 만들며 본 기록이라 높게 나올 수밖에 없어서, 사전을 다 고친 뒤에 쓴 30개를 따로 쟀어요.</p>
<div class="tbl tbl--tight"><table><thead><tr><th>기록</th><th>맞음</th><th>다른 활동</th><th>mock</th></tr></thead><tbody>
<tr><td>본 기록 ${after.tuned.records.length}개, 전</td><td>${pct(before.tuned.hitRate)}</td><td>${pct(before.tuned.wrongRate)}</td><td>${pct(before.tuned.mockRate)}</td></tr>
<tr><td>본 기록 ${after.tuned.records.length}개, 후</td><td><strong>${pct(after.tuned.hitRate)}</strong></td><td>${pct(after.tuned.wrongRate)}</td><td>${pct(after.tuned.mockRate)}</td></tr>
<tr><td>따로 둔 ${after.heldout.records.length}개, 전</td><td>${pct(before.heldout.hitRate)}</td><td>${pct(before.heldout.wrongRate)}</td><td>${pct(before.heldout.mockRate)}</td></tr>
<tr><td>따로 둔 ${after.heldout.records.length}개, 후</td><td><strong>${pct(after.heldout.hitRate)}</strong></td><td>${pct(after.heldout.wrongRate)}</td><td>${pct(after.heldout.mockRate)}</td></tr>
</tbody></table></div>
<details><summary>사전을 만들며 본 기록 ${after.tuned.records.length}개, 기록별로</summary>${matchingRows(before.tuned, after.tuned)}</details>
<details><summary>따로 둔 기록 ${after.heldout.records.length}개, 기록별로</summary>${matchingRows(before.heldout, after.heldout)}</details>`
    : '';

const noteList = (items: Notes['good']) =>
  (items ?? [])
    .map(
      (n) =>
        `<li><p class="pick-log">${esc(n.log)}</p><p class="pick-title">「${esc(n.title)}」</p><p class="pick-why">${esc(n.why)}</p></li>`,
    )
    .join('');

const themesLine = summaries
  .filter((s) => s.theme !== 'normal')
  .map((s) => `${s.theme}는 씨앗 ${s.seeds}개에 번역 ${s.kept}개`)
  .join(', ');

const html = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>번역 묶음 표본</title>
<meta name="description" content="OpenAI가 안 될 때 서버가 쓰는 미리 만든 판타지 번역 묶음의 표본과 숫자, 걸러진 이유.">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Hahmlet:wght@500;600&family=IBM+Plex+Sans+KR:wght@400;700&display=swap">
<link rel="stylesheet" href="library.css">
</head>
<body>
<header class="bar"><a href="../index.html">← 허브로</a></header>
<main class="doc">
<h1>미리 만든 판타지 번역 묶음</h1>
<p class="lead">OpenAI 크레딧이 끝나도(2026-12-14) 번역이 키워드 엔진 문장으로 돌아가지 않게, 남은 크레딧으로 흔한 일상 기록의 번역을 미리 만들어 두었어요. 서버는 OpenAI가 안 될 때 사용자 기록에 가장 가까운 씨앗을 찾아, 그 사람이 최근에 받지 않은 변주를 줘요.</p>
<nav class="toc"><h2>차례</h2><ol>
<li><a href="#numbers">숫자</a></li>
${notes.good?.length ? '<li><a href="#good">좋은 예시와 아쉬운 예시</a></li>' : ''}
${matchingSection ? '<li><a href="#matching">매칭 전후: 중심 활동</a></li>' : ''}
<li><a href="#users">사용자 기록 → 고른 번역</a></li>
<li><a href="#repeat">같은 기록 세 번</a></li>
<li><a href="#seeds">씨앗과 변주</a></li>
${themeRows.length ? '<li><a href="#themes">테마 변주 (상태창·하루강호)</a></li>' : ''}
<li><a href="#filter">걸러진 것</a></li>
</ol></nav>

<h2 id="numbers">숫자</h2>
<ul class="costs">
<li>씨앗 기록 <strong>${normalSummary.seeds}개</strong> (분류 ${categories.length}개, gpt-6.1-terra로 만들고 겹침·개인정보 거름)</li>
<li>노말 번역 <strong>${normalSummary.kept}개</strong>, 씨앗당 평균 ${(normalSummary.kept / normalSummary.seeds).toFixed(1)}개 (gpt-6.2-sol, 서버와 같은 프롬프트, Batch API)</li>
<li>걸러진 비율 <strong>${(normalSummary.rejectedRate * 100).toFixed(1)}%</strong> (${normalSummary.rejected}/${normalSummary.responses})</li>
${themesLine ? `<li>테마 몫: ${esc(themesLine)}</li>` : ''}
<li>묶음 파일 <code>${esc(normalSummary.file)}</code> ${(normalSummary.bytes / 1e6).toFixed(2)}MB (풀면 ${(normalSummary.plainBytes / 1e6).toFixed(2)}MB)</li>
<li>쓴 돈 <strong>${usd(totalCost)}</strong> (토큰 × Batch 가격(입력 $1, 출력 $5 / 100만 토큰)과 씨앗 생성 표준 가격으로 계산)</li>
<li>평가 기록 ${EVAL_RECORDS.length}개 중 묶음에서 고른 것 ${matched}개 (통째로 ${fullCount}, 짧게 ${matched - fullCount}), 나머지는 mock</li>
${
  before && after
    ? `<li>중심 활동이 맞은 비율: 본 기록 ${after.tuned.records.length}개 ${pct(before.tuned.hitRate)} → <strong>${pct(after.tuned.hitRate)}</strong>, 따로 둔 ${after.heldout.records.length}개 ${pct(before.heldout.hitRate)} → <strong>${pct(after.heldout.hitRate)}</strong></li>`
    : ''
}
</ul>

${
  notes.good?.length
    ? `<h2 id="good">좋은 예시와 아쉬운 예시</h2><h3 class="sub">좋은 예시</h3><ul class="picks">${noteList(notes.good)}</ul><h3 class="sub">아쉬운 예시</h3><ul class="picks">${noteList(notes.weak)}</ul>`
    : ''
}

${matchingSection}

<h2 id="users">사용자 기록 → 고른 번역</h2>
<p>OpenAI 평가에 쓴 기록 ${EVAL_RECORDS.length}개를 사용자 기록으로 넣었을 때 서버가 고르는 번역이에요. 씨앗의 핵심 낱말이 다 들어 있고 숫자가 맞으면 통째로 쓰고, 아니면 제목과 숫자 없는 서사 한 문장만 써요. 맞는 씨앗이 없으면 지금처럼 키워드 엔진 문장이에요.</p>
${userRows.join('\n')}

<h2 id="repeat">같은 기록 세 번</h2>
<p>한 사용자가 같은 기록을 세 번 보낸 경우예요. 최근에 받은 제목은 피해서 고르니 세 번 다 달라요.</p>
${repeatRows.join('\n')}

<h2 id="seeds">씨앗과 변주</h2>
<p>분류마다 하나씩 고른 씨앗과, 그 씨앗으로 만든 변주 전부예요. 앞 넷은 장면 여는 방식·재료만 다르게, 뒤 넷은 앞의 번역을 "최근 이야기"로 넣어 겹치지 않게 만들었어요.</p>
${seedRows.join('\n')}

${themeRows.length ? `<h2 id="themes">테마 변주 (상태창·하루강호)</h2><p>같은 씨앗 일부를 기획 초안의 세계관 블록으로 번역한 것이에요. 서버는 아직 노말만 써요.</p>${themeRows.join('\n')}` : ''}

<h2 id="filter">걸러진 것</h2>
<p>서버 번역기의 검사(길이·형식, 원문 민감 표현 누출)에 더해, 묶음은 다른 사람 기록에도 쓰이니 번역문 자체의 의료·회사·돈 낱말, 닳은 표현('왕국의 ○○' 등), 현실 낱말 남음, 아라비아 숫자를 더 봤어요.</p>
${filterTables.join('\n')}
</main>
<footer class="end">만든 스크립트: <code>scripts/translation-library/</code> (seeds → batch → build → render). 원본 배치 결과는 이 폴더의 <code>work/</code>에 있고 git 밖이에요.</footer>
</body>
</html>
`;

writeFileSync(path.join(OUT, 'index.html'), html, 'utf8');
console.log(`${path.join(OUT, 'index.html')} · 평가 기록 ${EVAL_RECORDS.length}개 중 묶음 ${matched} (통째로 ${fullCount})`);

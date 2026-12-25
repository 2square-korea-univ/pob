/**
 * 씨앗 기록의 판타지 번역을 OpenAI Batch API로 만든다 — 실제 호출(과금)이다.
 * 요청 본문은 서버 번역기(OpenAiAdventureProvider.buildRequest)가 만드는 것과 똑같다: 같은 프롬프트·스키마·모델.
 *
 *   tsx scripts/translation-library/batch.ts plan   --work <폴더> --name r1 --variants 1-4 [--seeds 1-1014] [--sample 300] [--theme normal]
 *   tsx scripts/translation-library/batch.ts submit --work <폴더> --name r1
 *   tsx scripts/translation-library/batch.ts status --work <폴더>
 *   tsx scripts/translation-library/batch.ts fetch  --work <폴더> --name r1
 *   tsx scripts/translation-library/batch.ts cost   --work <폴더>
 *
 * 매번 새롭게: 같은 씨앗의 변주마다 장면 여는 방식(8가지)과 장면 재료(2개)를 겹치지 않게 나눠 주고,
 * 앞 판에서 나온 같은 씨앗의 번역을 "최근 이야기"로 넣어 무대·문장 첫머리·제목이 겹치지 않게 한다 —
 * 서버가 같은 사용자의 최근 이야기를 넣는 것과 같은 장치다.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { isThemeId, type ThemeId } from '../../packages/shared/src/index.js';
import { OpenAiResponsesClient } from '../../server/src/llm/openai/client.js';
import { OpenAiAdventureProvider } from '../../server/src/llm/openai/translator.js';
import { OPENINGS } from '../../server/src/llm/openai/translationPrompt.js';
import { getThemePrompt, THEME_PROMPTS } from '../../server/src/llm/prompts/themes/index.js';
import type { AdventureGenerationInput, RecentStory } from '../../server/src/llm/provider.js';
import { RECENT_STORY_LIMIT } from '../../server/src/llm/provider.js';
import {
  apiKey,
  arg,
  readJson,
  readJsonl,
  type Seed,
  usd,
  type VariantPlan,
  workDir,
  writeJson,
} from './common.js';

export const MODEL = arg('model') ?? 'gpt-6.2-sol';
const BASE_URL = 'https://api.openai.com/v1';
export const GENERATED_ON = '2026-12-07';

/** Batch API 가격(100만 토큰당 $) — 표준 가격의 절반. 2026-12-07 가격표 기준 */
export const BATCH_PRICE: Record<string, { input: number; cachedInput: number; output: number }> = {
  'gpt-6.2-sol': { input: 1, cachedInput: 0.05, output: 5 },
};

interface BatchState {
  name: string;
  theme: string;
  file: string;
  requests: number;
  inputFileId?: string;
  batchId?: string;
  status?: string;
  outputFileId?: string | null;
  errorFileId?: string | null;
}

const WORK = workDir();
const BATCH_DIR = path.join(WORK, 'batches');
mkdirSync(BATCH_DIR, { recursive: true });
const STATE_FILE = path.join(WORK, 'batches.json');
const states: BatchState[] = existsSync(STATE_FILE) ? readJson<BatchState[]>(STATE_FILE) : [];
const saveStates = () => writeJson(STATE_FILE, states);

function range(spec: string | undefined, fallback: [number, number]): [number, number] {
  if (!spec) return fallback;
  const [a, b] = spec.split('-').map(Number);
  return [a, b ?? a];
}

/** 씨앗마다 고정된 섞기 — 같은 씨앗의 변주는 판이 달라도 같은 순서에서 장면 재료를 꺼낸다 */
function shuffled<T>(items: readonly T[], key: string): T[] {
  const out = [...items];
  let h = createHash('sha256').update(key).digest();
  for (let i = out.length - 1; i > 0; i--) {
    if (i % 8 === 0) h = createHash('sha256').update(h).digest();
    const j = h[i % 32] % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** 묶음은 서버에 프롬프트 묶음(server/src/llm/prompts/themes/)이 등록된 테마로만 만든다 — 서버 번역과 같은 지시 */
export function promptTheme(theme: string): ThemeId {
  if (isThemeId(theme) && THEME_PROMPTS[theme]) return theme;
  throw new Error(`테마 ${theme}의 서버 프롬프트가 없습니다 (server/src/llm/prompts/themes/에 먼저 등록)`);
}

export function variantSeed(seedId: string, variant: number, theme: string) {
  const openings = shuffled(OPENINGS, `${seedId}:openings`);
  const props = shuffled(getThemePrompt(promptTheme(theme)).props, `${seedId}:${theme}:props`);
  const v = variant - 1;
  return {
    opening: openings[v % openings.length],
    props: [props[(2 * v) % props.length], props[(2 * v + 1) % props.length]],
  };
}

/** 앞 판들에서 나온 같은 씨앗의 번역 (씨앗 id → 변주 번호 → 이야기) */
function previousStories(theme: string): Map<string, Map<number, RecentStory>> {
  const out = new Map<string, Map<number, RecentStory>>();
  const dir = path.join(WORK, 'out');
  if (!existsSync(dir)) return out;
  for (const state of states.filter((s) => s.theme === theme)) {
    const file = path.join(dir, `${state.name}.jsonl`);
    if (!existsSync(file)) continue;
    for (const line of readJsonl<BatchOutputLine>(file)) {
      const parsed = parseLine(line);
      if (!parsed) continue;
      const [seedId, variant] = splitCustomId(line.custom_id);
      if (!out.has(seedId)) out.set(seedId, new Map());
      out.get(seedId)!.set(variant, { title: parsed.title, narrative: parsed.narrative });
    }
  }
  return out;
}

export function splitCustomId(customId: string): [string, number, string] {
  // normal__s0001__v03
  const [theme, seedId, v] = customId.split('__');
  return [seedId, Number(v.slice(1)), theme];
}

export interface BatchOutputLine {
  custom_id: string;
  response: { status_code: number; body: RawBody } | null;
  error: { code?: string; message?: string } | null;
}

export interface RawBody {
  status?: string;
  model?: string;
  output?: { type: string; content?: { type: string; text?: string }[] }[];
  usage?: {
    input_tokens: number;
    output_tokens: number;
    input_tokens_details?: { cached_tokens?: number };
    output_tokens_details?: { reasoning_tokens?: number };
  };
}

/** 응답 본문 → 번역 JSON (검증은 build 단계에서). 미완료·거절·빈 본문이면 null */
export function parseLine(line: BatchOutputLine): { title: string; narrative: string[]; [k: string]: unknown } | null {
  const body = line.response?.body;
  if (!body || line.response?.status_code !== 200 || body.status !== 'completed') return null;
  const text = (body.output ?? [])
    .filter((o) => o.type === 'message')
    .flatMap((o) => o.content ?? [])
    .filter((c) => c.type === 'output_text')
    .map((c) => c.text ?? '')
    .join('');
  try {
    const parsed = JSON.parse(text) as { title?: unknown; narrative?: unknown };
    if (typeof parsed.title !== 'string' || !Array.isArray(parsed.narrative)) return null;
    return parsed as { title: string; narrative: string[] };
  } catch {
    return null;
  }
}

function plan() {
  const name = arg('name');
  if (!name) throw new Error('--name이 필요합니다');
  const theme = arg('theme') ?? 'normal';
  const [v0, v1] = range(arg('variants'), [1, 5]);
  const seeds = readJson<Seed[]>(path.join(WORK, 'seeds.json'));
  const [s0, s1] = range(arg('seeds'), [1, seeds.length]);
  const inRange = seeds.slice(s0 - 1, s1);
  // --sample N: 분류가 고르게 섞이게 씨앗 목록에서 같은 간격으로 N개 (테마 몫처럼 일부만 만들 때)
  const sample = Number(arg('sample') ?? 0);
  const pick = sample
    ? Array.from({ length: Math.min(sample, inRange.length) }, (_, i) => inRange[Math.floor((i * inRange.length) / sample)])
    : inRange;
  const previous = previousStories(theme);
  const provider = new OpenAiAdventureProvider({
    client: new OpenAiResponsesClient({ apiKey: 'unused' }),
    model: MODEL,
    log: () => {},
  });

  const lines: string[] = [];
  const plans: VariantPlan[] = [];
  for (const seed of pick) {
    const earlier = [...(previous.get(seed.id)?.entries() ?? [])].sort((a, b) => a[0] - b[0]);
    for (let variant = v0; variant <= v1; variant++) {
      // 같은 씨앗의 앞 판 번역 중 넷 — 변주마다 빼는 하나를 돌려서 고른다
      const others = earlier.filter(([v]) => v !== variant);
      const skip = others.length > RECENT_STORY_LIMIT ? variant % others.length : -1;
      const recent = others.filter((_, i) => i !== skip).slice(0, RECENT_STORY_LIMIT).map(([, s]) => s);
      const scene = variantSeed(seed.id, variant, theme);
      const input: AdventureGenerationInput = {
        rawText: seed.text,
        moodTags: [],
        activityTags: [],
        date: GENERATED_ON,
        locale: 'ko-KR',
        profile: { displayName: '모험가', level: 1, className: '탐험가', streakDays: 0 },
        theme: promptTheme(theme),
        stillOverseas: () => true, // 사용자의 기록이 아니라 만든 씨앗이다
        recentStories: recent,
      };
      const body = provider.buildRequest(input, scene);
      const customId = `${theme}__${seed.id}__v${String(variant).padStart(2, '0')}`;
      lines.push(JSON.stringify({ custom_id: customId, method: 'POST', url: '/v1/responses', body }));
      plans.push({
        customId,
        seedId: seed.id,
        variant,
        opening: scene.opening,
        props: scene.props,
        recentTitles: recent.map((s) => s.title),
      });
    }
  }
  const file = path.join(BATCH_DIR, `${name}.jsonl`);
  writeFileSync(file, lines.join('\n') + '\n', 'utf8');
  writeJson(path.join(BATCH_DIR, `${name}.plan.json`), plans);
  const existing = states.find((s) => s.name === name);
  if (existing?.batchId) throw new Error(`${name}은 이미 제출했습니다 (${existing.batchId})`);
  const state: BatchState = { name, theme, file, requests: lines.length };
  if (existing) Object.assign(existing, state);
  else states.push(state);
  saveStates();
  const mb = readFileSync(file).length / 1e6;
  console.log(`${name}: 요청 ${lines.length}개 (${theme}, 씨앗 ${pick.length} × 변주 ${v0}-${v1}), ${mb.toFixed(1)}MB`);
}

async function api(pathname: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(`${BASE_URL}${pathname}`, {
    ...init,
    headers: { Authorization: `Bearer ${apiKey()}`, ...(init?.headers ?? {}) },
  });
  if (!res.ok) {
    const text = await res.text();
    let code = '';
    try {
      const e = JSON.parse(text) as { error?: { code?: string; message?: string } };
      code = `${e.error?.code ?? ''} ${e.error?.message ?? ''}`.trim();
    } catch {
      code = text.slice(0, 200);
    }
    throw new Error(`${pathname} HTTP ${res.status} ${code}`);
  }
  return res;
}

async function submit() {
  const name = arg('name');
  const state = states.find((s) => s.name === name);
  if (!state) throw new Error(`${name} 계획이 없습니다 (plan 먼저)`);
  if (state.batchId) throw new Error(`${name}은 이미 제출했습니다 (${state.batchId})`);
  if (!state.inputFileId) {
    const form = new FormData();
    form.append('purpose', 'batch');
    form.append('file', new Blob([readFileSync(state.file)]), path.basename(state.file));
    const uploaded = (await (await api('/files', { method: 'POST', body: form })).json()) as { id: string };
    state.inputFileId = uploaded.id;
    saveStates();
  }
  const batch = (await (
    await api('/batches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        input_file_id: state.inputFileId,
        endpoint: '/v1/responses',
        completion_window: '24h',
        metadata: { purpose: 'haru-translation-library', name: state.name },
      }),
    })
  ).json()) as { id: string; status: string };
  state.batchId = batch.id;
  state.status = batch.status;
  saveStates();
  console.log(`${name}: 제출 ${batch.id} (${batch.status})`);
}

interface BatchInfo {
  id: string;
  status: string;
  output_file_id?: string | null;
  error_file_id?: string | null;
  request_counts?: { total: number; completed: number; failed: number };
  errors?: { data?: { code?: string; message?: string }[] } | null;
  created_at?: number;
  in_progress_at?: number | null;
  completed_at?: number | null;
}

async function status() {
  for (const state of states.filter((s) => s.batchId)) {
    const info = (await (await api(`/batches/${state.batchId}`)).json()) as BatchInfo;
    state.status = info.status;
    state.outputFileId = info.output_file_id ?? null;
    state.errorFileId = info.error_file_id ?? null;
    const c = info.request_counts;
    const took = info.completed_at && info.created_at ? ` ${Math.round((info.completed_at - info.created_at) / 60)}분` : '';
    const errors = info.errors?.data?.map((e) => `${e.code}: ${e.message}`).join(' / ') ?? '';
    console.log(
      `${state.name} ${info.status}${took} ${c ? `${c.completed}/${c.total} (실패 ${c.failed})` : ''} ${errors}`.trim(),
    );
  }
  saveStates();
}

async function fetchOutput() {
  const name = arg('name');
  const state = states.find((s) => s.name === name);
  if (!state?.outputFileId) throw new Error(`${name}의 결과 파일이 아직 없습니다 (status 먼저)`);
  const dir = path.join(WORK, 'out');
  mkdirSync(dir, { recursive: true });
  const text = await (await api(`/files/${state.outputFileId}/content`)).text();
  writeFileSync(path.join(dir, `${state.name}.jsonl`), text, 'utf8');
  if (state.errorFileId) {
    const errors = await (await api(`/files/${state.errorFileId}/content`)).text();
    writeFileSync(path.join(dir, `${state.name}.errors.jsonl`), errors, 'utf8');
  }
  console.log(`${name}: ${text.split('\n').filter(Boolean).length}줄 받음`);
}

/** 받은 결과의 토큰 × Batch 가격. 실제 청구는 OpenAI 대시보드가 기준이다 */
export function batchCost(dir: string) {
  const rows: { name: string; requests: number; input: number; cached: number; output: number; micro: number }[] = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.jsonl') && !f.endsWith('.errors.jsonl'))) {
    const row = { name: file.replace(/\.jsonl$/, ''), requests: 0, input: 0, cached: 0, output: 0, micro: 0 };
    for (const line of readJsonl<BatchOutputLine>(path.join(dir, file))) {
      const usage = line.response?.body?.usage;
      if (!usage) continue;
      const model = line.response!.body.model ?? MODEL;
      const priceKey = Object.keys(BATCH_PRICE).find((k) => model === k || model.startsWith(`${k}-`));
      if (!priceKey) throw new Error(`Batch 가격표에 없는 모델: ${model}`);
      const price = BATCH_PRICE[priceKey];
      const cached = usage.input_tokens_details?.cached_tokens ?? 0;
      row.requests++;
      row.input += usage.input_tokens;
      row.cached += cached;
      row.output += usage.output_tokens;
      row.micro += (usage.input_tokens - cached) * price.input + cached * price.cachedInput + usage.output_tokens * price.output;
    }
    rows.push(row);
  }
  return rows;
}

function cost() {
  const rows = batchCost(path.join(WORK, 'out'));
  let total = 0;
  for (const r of rows) {
    total += r.micro;
    console.log(
      `${r.name}: ${r.requests}건 입력 ${r.input}(캐시 ${r.cached}) 출력 ${r.output} → ${usd(r.micro, 4)}` +
        ` (건당 ${usd(r.micro / Math.max(1, r.requests), 5)})`,
    );
  }
  console.log(`합계 ${usd(total, 4)}`);
}

const command = process.argv[2];
if (import.meta.url === `file://${process.argv[1]}`) {
  if (command === 'plan') plan();
  else if (command === 'submit') await submit();
  else if (command === 'status') await status();
  else if (command === 'fetch') await fetchOutput();
  else if (command === 'cost') cost();
  else throw new Error('명령: plan | submit | status | fetch | cost');
}

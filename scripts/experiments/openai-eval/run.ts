/**
 * OpenAI 판타지 번역·능력치 평가 — 실제 OpenAI 호출(과금)이다.
 *
 *   server/node_modules/.bin/tsx scripts/experiments/openai-eval/run.ts --out <결과 폴더> \
 *     [--translate gpt-6.1-terra,gpt-6-luna] [--stats gpt-6-luna] [--ids r01,b01] [--reps 2] [--budget 12]
 *
 * - 키는 OPENAI_API_KEY 환경변수나 server/.env에서 읽고 어디에도 쓰지 않는다.
 * - 결과 폴더는 git 밖에 둔다 (기록 원문과 AI 출력이 들어간다). 같은 호출의 결과가 이미 있으면 다시 부르지 않는다.
 * - 번역은 모델마다 기록을 차례로 돌리며 한 사용자처럼 최근 이야기를 쌓는다. 같은 기록을 reps번 생성하고,
 *   두 번째 생성의 프롬프트에는 첫 번째 결과가 최근 이야기로 들어간다 (실제 서버와 같은 조건).
 * - 쓴 돈이 --budget(달러)을 넘으면 멈춘다.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { OpenAiResponsesClient, type OpenAiResponse } from '../../../server/src/llm/openai/client.js';
import { OpenAiStatDecider } from '../../../server/src/llm/openai/statDecider.js';
import { OpenAiAdventureProvider, type TranslationTrace } from '../../../server/src/llm/openai/translator.js';
import { MockAdventureProvider } from '../../../server/src/llm/mockProvider.js';
import type { AdventureGenerationInput, RecentStory } from '../../../server/src/llm/provider.js';
import { outputToAdventureResult, RECENT_STORY_LIMIT } from '../../../server/src/llm/provider.js';
import { NORMAL_THEME } from '../../../packages/shared/src/index.js';
import { EVAL_RECORDS, type EvalRecord } from './records.js';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '../../..');

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function apiKey(): string {
  if (process.env.OPENAI_API_KEY) return process.env.OPENAI_API_KEY;
  const envFile = path.join(REPO_ROOT, 'server/.env');
  if (existsSync(envFile)) {
    const line = readFileSync(envFile, 'utf8')
      .split('\n')
      .find((l) => l.startsWith('OPENAI_API_KEY='));
    const value = line?.slice('OPENAI_API_KEY='.length).trim();
    if (value) return value;
  }
  throw new Error('OPENAI_API_KEY가 없습니다 (환경변수나 server/.env)');
}

const OUT = arg('out');
if (!OUT) throw new Error('--out <결과 폴더>가 필요합니다 (git 밖)');
const TRANSLATE = (arg('translate') ?? '').split(',').filter(Boolean);
const STATS = (arg('stats') ?? '').split(',').filter(Boolean);
const IDS = arg('ids')?.split(',');
const REPS = Number(arg('reps') ?? 2);
const BUDGET_MICRO = Number(arg('budget') ?? 12) * 1e6;
const RECORDS = IDS ? EVAL_RECORDS.filter((r) => IDS.includes(r.id)) : EVAL_RECORDS;
const DATE = '2026-12-04';

const RAW = path.join(OUT, 'raw');
mkdirSync(RAW, { recursive: true });

function input(record: EvalRecord, recentStories: RecentStory[]): AdventureGenerationInput {
  return {
    rawText: record.rawText,
    moodTags: [],
    activityTags: [],
    date: DATE,
    locale: 'ko-KR',
    profile: { displayName: '모험가', level: 12, className: '탐험가', streakDays: 7 },
    theme: 'normal',
    stillOverseas: () => true, // 사용자의 기록이 아니라 실험용 문장이다
    recentStories,
  };
}

let spentMicro = 0;
function charge(costMicro: number | null) {
  spentMicro += costMicro ?? 0;
  if (spentMicro > BUDGET_MICRO) {
    throw new Error(`예산 초과: $${(spentMicro / 1e6).toFixed(3)} > $${BUDGET_MICRO / 1e6}`);
  }
}

function readCached<T>(file: string): T | null {
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T) : null;
}

function write(file: string, data: unknown) {
  writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

/** 마지막 응답을 붙잡아 두는 클라이언트 — 검증 실패한 응답 본문도 평가에서 보려고 */
class RecordingClient extends OpenAiResponsesClient {
  last: OpenAiResponse | null = null;
  async create(...args: Parameters<OpenAiResponsesClient['create']>): Promise<OpenAiResponse> {
    this.last = null;
    const response = await super.create(...args);
    this.last = response;
    return response;
  }
}

export interface TranslationRun {
  model: string;
  recordId: string;
  rep: number;
  ok: boolean;
  error?: string;
  rawText?: string;
  recentTitles: string[];
  trace?: TranslationTrace;
  result?: {
    title: string;
    subtitle: string;
    narrative: string[];
    titleBadge: string;
    shareCardText: string;
    heroTheme: string;
    loot: string[];
  };
  costMicro: number | null;
}

async function runTranslation(model: string) {
  const client = new RecordingClient({ apiKey: apiKey(), log: (m) => console.warn(m) });
  let trace: TranslationTrace | undefined;
  const provider = new OpenAiAdventureProvider({
    client,
    model,
    log: () => {},
    onTrace: (t) => {
      trace = t;
    },
  });
  const history: RecentStory[] = [];
  for (const record of RECORDS) {
    for (let rep = 1; rep <= REPS; rep++) {
      const file = path.join(RAW, `translate__${model}__${record.id}__${rep}.json`);
      let run = readCached<TranslationRun>(file);
      if (!run) {
        const recent = history.slice(0, RECENT_STORY_LIMIT);
        trace = undefined;
        const generationInput = input(record, recent);
        try {
          const output = await provider.generate(generationInput);
          // onTrace 콜백이 채운다 — TS는 콜백 안의 대입을 못 따라가므로 타입을 다시 적는다
          const seen = trace as TranslationTrace | undefined;
          const adventure = outputToAdventureResult({
            output,
            theme: NORMAL_THEME,
            id: 'eval',
            entryId: 'eval',
            date: DATE,
          });
          run = {
            model,
            recordId: record.id,
            rep,
            ok: true,
            recentTitles: recent.map((s) => s.title),
            trace: seen,
            result: {
              title: adventure.title,
              subtitle: adventure.subtitle,
              narrative: adventure.narrative,
              titleBadge: adventure.titleBadge,
              shareCardText: adventure.shareCardText,
              heroTheme: adventure.heroTheme,
              loot: adventure.loot.map((l) => l.name),
            },
            costMicro: seen?.costMicro ?? null,
          };
        } catch (err) {
          const last = client.last as OpenAiResponse | null;
          run = {
            model,
            recordId: record.id,
            rep,
            ok: false,
            error: err instanceof Error ? err.message : String(err),
            rawText: last?.text,
            recentTitles: recent.map((s) => s.title),
            costMicro: last?.costMicro ?? null,
          };
        }
        write(file, run);
        charge(run.costMicro);
      }
      if (run.ok && run.result) history.unshift({ title: run.result.title, narrative: run.result.narrative });
      console.log(
        `[${model}] ${record.id}#${rep} ${run.ok ? `「${run.result!.title}」` : `실패: ${run.error}`}` +
          ` ${run.costMicro ?? '?'}µ$ (누적 $${(spentMicro / 1e6).toFixed(4)})`,
      );
    }
  }
}

async function runStats(model: string) {
  const client = new OpenAiResponsesClient({ apiKey: apiKey(), log: (m) => console.warn(m) });
  const decider = new OpenAiStatDecider({ client, model, log: () => {} });
  const queue = RECORDS.flatMap((record) =>
    Array.from({ length: REPS }, (_, i) => ({ record, rep: i + 1 })),
  );
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const file = path.join(RAW, `stats__${model}__${job.record.id}__${job.rep}.json`);
      let run = readCached<Record<string, unknown>>(file);
      if (!run) {
        const decision = await decider.decide(input(job.record, []));
        run = { model, recordId: job.record.id, rep: job.rep, ...decision };
        write(file, run);
        charge((decision.record.costMicro as number | null | undefined) ?? null);
      }
      const record = (run as { record: { decidedBy: string; fallbackReason?: string } }).record;
      const deltas = (run as { statDeltas: { label: string; delta: number }[] | null }).statDeltas;
      console.log(
        `[stats ${model}] ${job.record.id}#${job.rep} ${record.decidedBy}${record.fallbackReason ? `(${record.fallbackReason})` : ''}` +
          ` ${(deltas ?? []).map((d) => `${d.label}+${d.delta}`).join(' ')}`,
      );
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
}

async function runMock() {
  const mock = new MockAdventureProvider();
  const rows = [];
  for (const record of RECORDS) {
    const generationInput = input(record, []);
    const output = await mock.generate(generationInput);
    const adventure = outputToAdventureResult({ output, theme: NORMAL_THEME, id: 'eval', entryId: 'eval', date: DATE });
    rows.push({
      recordId: record.id,
      title: adventure.title,
      narrative: adventure.narrative,
      titleBadge: adventure.titleBadge,
      statDeltas: adventure.statDeltas,
      loot: adventure.loot.map((l) => l.name),
    });
  }
  write(path.join(OUT!, 'mock.json'), rows);
}

await runMock();
const results = await Promise.allSettled([...TRANSLATE.map(runTranslation), ...STATS.map(runStats)]);
for (const r of results) if (r.status === 'rejected') console.error(String(r.reason));
console.log(`이번 실행에서 새로 쓴 돈: $${(spentMicro / 1e6).toFixed(4)}`);

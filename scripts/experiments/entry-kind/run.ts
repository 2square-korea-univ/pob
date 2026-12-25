/**
 * 기록 종류 정확도 — 시험 묶음(records.ts)을 원문 규칙·Jev·OpenAI 능력치 결정기로 나눠 잰다 (docs/GAME_SYSTEM.md 23절).
 *
 *   server/node_modules/.bin/tsx scripts/experiments/entry-kind/run.ts --out <결과 폴더> [--jev] [--openai gpt-6.1-terra] [--ids k01,k02]
 *
 * - 원문 규칙은 늘 센다 (호출 없음). --jev는 Treg 경유 Jev(기록당 약 $0.0001), --openai는 OpenAI 능력치 결정기
 *   (기록당 약 $0.002)를 부른다 — 둘 다 서버와 같은 요청(능력치 8문항 + 종류 선택 질문)이다.
 * - 토큰·키는 TREG_TOKEN·OPENAI_API_KEY 환경변수나 TREG_ENV_FILE·OPENAI_ENV_FILE(.env 경로)에서 읽고 어디에도 쓰지 않는다.
 * - 결과 폴더는 git 밖에 둔다. 같은 기록의 결과가 이미 있으면 다시 부르지 않는다.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { type EntryKind, entryKindByRules, isUndoneKind } from '../../../packages/shared/src/index.js';
import { ENTRY_KIND_RULE, settleEntryKind } from '../../../server/src/game/entryKind.js';
import { TregJevClient } from '../../../server/src/llm/jev/client.js';
import { type EntryKindAnswer, JevStatDecider, type StatDecider } from '../../../server/src/llm/jev/decider.js';
import { DEFAULT_JEV_MODEL } from '../../../server/src/llm/jev/questions.js';
import { OpenAiResponsesClient } from '../../../server/src/llm/openai/client.js';
import { OpenAiStatDecider } from '../../../server/src/llm/openai/statDecider.js';
import type { AdventureGenerationInput } from '../../../server/src/llm/provider.js';
import { KIND_RECORDS, type KindRecord } from './records.js';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** 환경변수, 없으면 .env 파일의 그 줄 — 값은 돌려주기만 하고 찍지 않는다 */
function secret(name: string, envFileVar: string): string {
  const direct = process.env[name]?.trim();
  if (direct) return direct;
  const file = process.env[envFileVar];
  if (file && existsSync(file)) {
    const line = readFileSync(file, 'utf8')
      .split('\n')
      .find((l) => l.startsWith(`${name}=`));
    const value = line?.slice(name.length + 1).trim().replace(/^['"]|['"]$/g, '');
    if (value) return value;
  }
  throw new Error(`${name} 또는 ${envFileVar}(.env 경로)를 지정하세요`);
}

interface Answer {
  kind: EntryKindAnswer | null;
  decidedBy: string;
  fallbackReason?: string;
  latencyMs?: number;
  costMicro?: number | null;
}

function input(text: string): AdventureGenerationInput {
  return {
    rawText: text,
    moodTags: [],
    activityTags: [],
    date: '2026-12-10',
    locale: 'ko-KR',
    profile: { displayName: '모험가', level: 3, className: '견습 모험가', streakDays: 0 },
    stillOverseas: () => true, // 사용자의 기록이 아니라 실험용 문장이다
  };
}

async function ask(out: string, source: string, decider: StatDecider, records: KindRecord[]): Promise<Map<string, Answer>> {
  const dir = path.join(out, source);
  mkdirSync(dir, { recursive: true });
  const answers = new Map<string, Answer>();
  for (const r of records) {
    const file = path.join(dir, `${r.id}.json`);
    if (existsSync(file)) {
      answers.set(r.id, JSON.parse(readFileSync(file, 'utf8')) as Answer);
      continue;
    }
    const d = await decider.decide(input(r.text));
    const answer: Answer = {
      kind: d.kind,
      decidedBy: d.record.decidedBy,
      fallbackReason: d.record.fallbackReason,
      latencyMs: d.record.latencyMs,
      costMicro: d.record.costMicro,
    };
    writeFileSync(file, `${JSON.stringify(answer, null, 2)}\n`);
    answers.set(r.id, answer);
    process.stdout.write('.');
  }
  process.stdout.write('\n');
  return answers;
}

const pct = (n: number, d: number) => `${n}/${d} (${Math.round((n / d) * 100)}%)`;
const sameSide = (a: EntryKind, b: EntryKind) => isUndoneKind(a) === isUndoneKind(b);

function score(records: KindRecord[], got: (r: KindRecord) => EntryKind): { exact: number; side: number } {
  return {
    exact: records.filter((r) => got(r) === r.want).length,
    side: records.filter((r) => sameSide(got(r), r.want)).length,
  };
}

async function main() {
  const out = arg('out');
  if (!out) throw new Error('--out <결과 폴더>를 지정하세요 (git 밖)');
  mkdirSync(out, { recursive: true });
  const ids = arg('ids')?.split(',');
  const records = ids ? KIND_RECORDS.filter((r) => ids.includes(r.id)) : KIND_RECORDS;
  const lines: string[] = [];
  const log = (s = '') => {
    lines.push(s);
    console.log(s);
  };

  const sources: { name: string; answers: Map<string, Answer> }[] = [];
  if (process.argv.includes('--jev')) {
    const client = new TregJevClient(secret('TREG_TOKEN', 'TREG_ENV_FILE'));
    const decider = new JevStatDecider({ client, model: DEFAULT_JEV_MODEL, log: () => {} });
    sources.push({ name: 'jev', answers: await ask(out, 'jev', decider, records) });
  }
  const openAiModel = arg('openai');
  if (openAiModel) {
    const client = new OpenAiResponsesClient({ apiKey: secret('OPENAI_API_KEY', 'OPENAI_ENV_FILE'), log: () => {} });
    const decider = new OpenAiStatDecider({ client, model: openAiModel, log: () => {} });
    sources.push({ name: `openai-${openAiModel}`, answers: await ask(out, `openai-${openAiModel}`, decider, records) });
  }

  const rules = score(records, (r) => entryKindByRules(r.text));
  log(`# 기록 종류 정확도 (${records.length}개)`);
  log();
  log('정확 = 다섯 종류가 맞음, 보상 쪽 = 한 일이 있는지(한 일·섞임)와 없는지(할 일·하기 싫음·생각만)가 맞음.');
  log();
  log('| 판단 | 정확 | 보상 쪽 |');
  log('| --- | --- | --- |');
  log(`| 원문 규칙만 | ${pct(rules.exact, records.length)} | ${pct(rules.side, records.length)} |`);
  for (const s of sources) {
    const kindOf = (r: KindRecord) => s.answers.get(r.id)?.kind;
    const raw = score(records, (r) => kindOf(r)?.value ?? 'done');
    const settled = score(records, (r) => settleEntryKind(kindOf(r) ?? null, r.text, []).value);
    const cost = [...s.answers.values()].reduce((sum, a) => sum + (a.costMicro ?? 0), 0);
    log(`| ${s.name} 답 그대로 | ${pct(raw.exact, records.length)} | ${pct(raw.side, records.length)} |`);
    log(
      `| ${s.name} → 확신 ${ENTRY_KIND_RULE.minConfidence} 미만은 원문 규칙 (서버) | ${pct(settled.exact, records.length)} | ${pct(settled.side, records.length)} |`,
    );
    log(`| (${s.name} 비용 합 $${(cost / 1e6).toFixed(4)}) | | |`);
  }

  for (const s of sources) {
    log();
    log(`## ${s.name} — 문턱별 (문턱 미만은 원문 규칙)`);
    log();
    log('| 문턱 | 정확 | 보상 쪽 | 결정기 답을 쓴 기록 |');
    log('| --- | --- | --- | --- |');
    for (const t of [0.4, 0.5, 0.6, 0.7, 0.8, 0.9]) {
      const got = (r: KindRecord) => {
        const k = s.answers.get(r.id)?.kind;
        return k && k.confidence >= t ? k.value : entryKindByRules(r.text);
      };
      const used = records.filter((r) => (s.answers.get(r.id)?.kind?.confidence ?? -1) >= t).length;
      const sc = score(records, got);
      log(`| ${t} | ${pct(sc.exact, records.length)} | ${pct(sc.side, records.length)} | ${used} |`);
    }
  }

  log();
  log('## 기록별');
  log();
  log(`| id | 글 | 답 | 규칙 | ${sources.map((s) => `${s.name} (확신)`).join(' | ')} |`);
  log(`| --- | --- | --- | --- | ${sources.map(() => '---').join(' | ')} |`);
  for (const r of records) {
    const rule = entryKindByRules(r.text);
    const cells = sources.map((s) => {
      const k = s.answers.get(r.id)?.kind;
      if (!k) return `없음 (${s.answers.get(r.id)?.fallbackReason ?? '?'})`;
      return `${k.value === r.want ? '' : '✗ '}${k.value} (${k.confidence.toFixed(2)})`;
    });
    log(`| ${r.id} | ${r.text} | ${r.want} | ${rule === r.want ? '' : '✗ '}${rule} | ${cells.join(' | ')} |`);
  }
  writeFileSync(path.join(out, 'report.md'), `${lines.join('\n')}\n`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

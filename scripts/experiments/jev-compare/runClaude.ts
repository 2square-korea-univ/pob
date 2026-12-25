/**
 * 지금 서버의 Claude 프로바이더와 같은 시스템 프롬프트·사용자 프롬프트·JSON 스키마로
 * `claude -p`(Claude Code CLI)를 불러 statDeltas를 받는다. ANTHROPIC_API_KEY 없이 돌리기 위한 대체 경로다.
 *
 *   server/node_modules/.bin/tsx scripts/experiments/jev-compare/runClaude.ts [--ids r01,r02] [--concurrency 3]
 *
 * 프로덕션(ClaudeAdventureProvider)과 같은 것: 시스템 프롬프트, buildUserPrompt, zodOutputFormat이 만든 스키마,
 * 모델(ANTHROPIC_MODEL 기본값 claude-opus-4-8), 결과의 zod 검증과 outputToAdventureResult 매핑.
 * 다른 것: CLI가 구조화 출력을 자체 방식으로 강제하고, effort는 high로 고정한다(API의 adaptive thinking 기본값에 맞춤).
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

import {
  buildAdventureSystemPrompt,
  buildUserPrompt,
} from '../../../server/src/llm/prompts/adventureGenerationPrompt.js';
import {
  AdventureGenerationInput,
  adventureGenerationOutputSchema,
  outputToAdventureResult,
} from '../../../server/src/llm/provider.js';
import { NORMAL_THEME } from '../../../packages/shared/src/index.js';
import { argValue, EXPERIMENT_DATE, outPath, PROFILE, REPO_ROOT, writeJson } from './common.js';
import { ExperimentRecord, RECORDS } from './records.js';

const MODEL = process.env.CLAUDE_COMPARE_MODEL ?? 'claude-opus-4-8';
const EFFORT = process.env.CLAUDE_COMPARE_EFFORT ?? 'high';

/** 프로덕션이 API에 보내는 스키마를 그대로 만든다 (SDK 헬퍼는 서버 node_modules에서 가져온다) */
function productionJsonSchema(): unknown {
  const requireFromServer = createRequire(path.join(REPO_ROOT, 'server/src/llm/claudeProvider.ts'));
  const { zodOutputFormat } = requireFromServer('@anthropic-ai/sdk/helpers/zod') as {
    zodOutputFormat: (schema: unknown) => { schema: unknown };
  };
  return zodOutputFormat(adventureGenerationOutputSchema).schema;
}

function toInput(record: ExperimentRecord): AdventureGenerationInput {
  return {
    rawText: record.rawText,
    moodTags: [],
    activityTags: [],
    date: EXPERIMENT_DATE,
    locale: 'ko-KR',
    profile: { ...PROFILE },
    stillOverseas: () => true, // 사용자의 기록이 아니라 실험용 문장이다
  };
}

interface CliRun {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  wallMs: number;
}

function runCli(args: string[], stdin: string, cwd: string): Promise<CliRun> {
  const started = performance.now();
  return new Promise((resolve) => {
    const child = spawn('claude', args, { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (exitCode) =>
      resolve({ exitCode, stdout, stderr, wallMs: Math.round(performance.now() - started) }),
    );
    child.stdin.end(stdin);
  });
}

async function runOne(record: ExperimentRecord, schemaJson: string, cwd: string): Promise<void> {
  const input = toInput(record);
  const userPrompt = buildUserPrompt(input);
  const args = [
    '-p',
    '--model',
    MODEL,
    '--effort',
    EFFORT,
    '--system-prompt',
    buildAdventureSystemPrompt(input.theme),
    '--json-schema',
    schemaJson,
    '--output-format',
    'json',
    // 실험을 프로덕션 호출처럼 만들기 위해 도구·MCP·설정·CLAUDE.md·세션 저장을 끈다
    '--tools',
    '',
    '--strict-mcp-config',
    '--setting-sources',
    '',
    '--disable-slash-commands',
    '--no-session-persistence',
  ];
  const run = await runCli(args, userPrompt, cwd);
  let cli: Record<string, unknown> | null = null;
  try {
    cli = JSON.parse(run.stdout) as Record<string, unknown>;
    // 로그인 자격 증명 만료 시각은 실험과 무관하므로 원자료에 남기지 않는다
    delete cli.credential_expires_at;
  } catch {
    cli = null;
  }
  const structured = cli?.structured_output;
  const validated = adventureGenerationOutputSchema.safeParse(structured);
  const appResult = validated.success
    ? outputToAdventureResult({ output: validated.data, theme: NORMAL_THEME, id: `cmp-${record.id}`, entryId: record.id, date: EXPERIMENT_DATE })
    : null;
  writeJson(outPath('claude', `${record.id}.json`), {
    record,
    model: MODEL,
    effort: EFFORT,
    userPrompt,
    wallMs: run.wallMs,
    exitCode: run.exitCode,
    stderr: run.stderr.slice(0, 2000),
    cli,
    schemaValid: validated.success,
    schemaError: validated.success ? null : validated.error.message.slice(0, 2000),
    /** LLM이 낸 원래 statDeltas */
    rawStatDeltas: validated.success ? validated.data.statDeltas : null,
    /** 서버가 실제로 저장하는 값 (delta 1~5로 자르고 최대 6개) */
    appStatDeltas: appResult?.statDeltas ?? null,
  });
  console.log(
    `${record.id}: exit ${run.exitCode}, ${run.wallMs}ms, valid=${validated.success}, deltas=${
      validated.success ? validated.data.statDeltas.map((d) => `${d.key}+${d.delta}`).join(' ') : '-'
    }`,
  );
}

async function main(): Promise<void> {
  const ids = argValue('ids')?.split(',');
  const concurrency = Number(argValue('concurrency') ?? 3);
  const force = process.argv.includes('--force');
  const records = (ids ? RECORDS.filter((r) => ids.includes(r.id)) : RECORDS).filter(
    (r) => force || !existsSync(outPath('claude', `${r.id}.json`)),
  );
  const schemaJson = JSON.stringify(productionJsonSchema());
  // 저장소 밖 빈 폴더에서 실행해 프로젝트 CLAUDE.md가 끼어들지 않게 한다
  const cwd = mkdtempSync(path.join(os.tmpdir(), 'jev-compare-claude-'));

  const queue = [...records];
  const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      await runOne(next, schemaJson, cwd);
    }
  });
  await Promise.all(workers);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});

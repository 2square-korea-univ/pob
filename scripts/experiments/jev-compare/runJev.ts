/**
 * Jev(TypeSafe)를 Treg 경유로 호출해 기록별 능력치 점수를 받는다.
 *
 *   server/node_modules/.bin/tsx scripts/experiments/jev-compare/runJev.ts --lang en [--ids r01,r02] [--dry-run]
 *   ... --lang en --ids r16 --repeat rep1   # 같은 요청을 캐시 없이 다시 물어 재현성 확인 (jev-en-rep1/에 저장)
 *
 * 비용 안전장치:
 * - 토큰은 실행 시점에 TREG_TOKEN 환경변수 또는 TREG_ENV_FILE(.env 경로)에서 읽고 어디에도 쓰지 않는다.
 * - 모든 유료 호출 시도를 treg-ledger.json에 남기고, 시도 수가 JEV_MAX_CALLS(기본 40)에 닿으면 멈춘다.
 * - 결과 파일이 이미 있는 기록은 다시 부르지 않는다 (--force로만 재호출).
 * - Idempotency-Key = 요청 본문 해시. 시간 초과 뒤 같은 요청을 다시 보내도 Treg가 저장된 답을 돌려주고 과금하지 않는다.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

import { argValue, hasFlag, outPath, readJsonIfExists, writeJson } from './common.js';
import { buildJevRequest, QuestionLang } from './jevQuestions.js';
import { RECORDS } from './records.js';

const TREG_URL = 'https://treg.to/call/openrouter.ai-judge.decide';
const MAX_CALLS = Number(process.env.JEV_MAX_CALLS ?? 40);
/** 카탈로그 가격 $0.0005/호출. 그보다 비싼 예약은 Treg가 거절하게 한다 */
const MAX_COST_USD_PER_CALL = '0.001';

interface LedgerEntry {
  at: string;
  lang: QuestionLang;
  repeatTag?: string;
  id: string;
  httpStatus: number | null;
  costMicro: number | null;
  callId: string | null;
  replay: boolean;
  cache: string | null;
  latencyMs: number;
  error?: string;
}

const LEDGER_FILE = outPath('treg-ledger.json');

function loadLedger(): LedgerEntry[] {
  return readJsonIfExists<LedgerEntry[]>(LEDGER_FILE) ?? [];
}

function readToken(): string {
  if (process.env.TREG_TOKEN) return process.env.TREG_TOKEN.trim();
  const envFile = process.env.TREG_ENV_FILE;
  if (!envFile || !existsSync(envFile)) {
    throw new Error('TREG_TOKEN 또는 TREG_ENV_FILE(.env 경로)을 지정하세요');
  }
  for (const line of readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.match(/^\s*TREG_TOKEN\s*=\s*(.*)\s*$/);
    if (m) return m[1].trim().replace(/^['"]|['"]$/g, '');
  }
  throw new Error(`${envFile}에 TREG_TOKEN이 없습니다`);
}

function pickHeaders(headers: Headers): Record<string, string> {
  const keep: Record<string, string> = {};
  headers.forEach((value, key) => {
    if (key.startsWith('x-treg-') || key === 'content-type') keep[key] = value;
  });
  return keep;
}

async function main(): Promise<void> {
  const lang = (argValue('lang') ?? 'en') as QuestionLang;
  if (lang !== 'en' && lang !== 'ko') throw new Error('--lang은 en 또는 ko');
  const ids = argValue('ids')?.split(',');
  const records = ids ? RECORDS.filter((r) => ids.includes(r.id)) : RECORDS;
  const dryRun = hasFlag('dry-run');
  const force = hasFlag('force');
  const repeatTag = argValue('repeat');
  const outDirName = repeatTag ? `jev-${lang}-${repeatTag}` : `jev-${lang}`;

  if (dryRun) {
    const body = buildJevRequest(records[0], lang);
    const json = JSON.stringify(body);
    console.log(json);
    console.error(`[dry-run] ${records[0].id} ${lang}: 본문 ${Buffer.byteLength(json)}바이트, 질문 ${Object.keys(body.questions).length}개`);
    return;
  }

  const token = readToken();
  const ledger = loadLedger();

  for (const record of records) {
    const resultFile = outPath(outDirName, `${record.id}.json`);
    if (existsSync(resultFile) && !force) {
      console.log(`${record.id} ${lang}: 결과가 이미 있어 건너뜀`);
      continue;
    }
    if (ledger.length >= MAX_CALLS) {
      console.error(`호출 상한 ${MAX_CALLS}회에 닿아 멈춤 (장부 ${LEDGER_FILE})`);
      process.exitCode = 2;
      return;
    }

    const body = buildJevRequest(record, lang);
    const json = JSON.stringify(body);
    // 재현성 확인은 같은 본문을 새 호출로 보내야 하므로 태그를 키에 섞고 Treg 캐시도 끈다
    const idempotencyKey = `jevcmp-${createHash('sha256').update(json + (repeatTag ?? '')).digest('hex').slice(0, 32)}`;

    const started = performance.now();
    let entry: LedgerEntry;
    try {
      const res = await fetch(TREG_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Treg-Token': token,
          'Idempotency-Key': idempotencyKey,
          'X-Treg-Route-Max-Cost': MAX_COST_USD_PER_CALL,
          ...(repeatTag ? { 'Cache-Control': 'no-cache' } : {}),
        },
        body: json,
        signal: AbortSignal.timeout(60_000),
      });
      const latencyMs = Math.round(performance.now() - started);
      const text = await res.text();
      const headers = pickHeaders(res.headers);
      const costMicro = headers['x-treg-cost-micro'] ? Number(headers['x-treg-cost-micro']) : null;
      entry = {
        at: new Date().toISOString(),
        lang,
        ...(repeatTag ? { repeatTag } : {}),
        id: record.id,
        httpStatus: res.status,
        costMicro,
        callId: headers['x-treg-call-id'] ?? null,
        replay: headers['x-treg-idempotent-replay'] === 'true',
        cache: headers['x-treg-cache'] ?? null,
        latencyMs,
      };
      let parsed: unknown = text;
      try {
        parsed = JSON.parse(text);
      } catch {
        // 본문이 JSON이 아니면 원문 그대로 남긴다
      }
      if (res.ok) {
        writeJson(resultFile, {
          record,
          lang,
          repeatTag: repeatTag ?? null,
          request: body,
          response: parsed,
          responseHeaders: headers,
          latencyMs,
          idempotencyKey,
        });
      } else {
        entry.error = text.slice(0, 500);
        writeJson(outPath(outDirName, `${record.id}.error.json`), { status: res.status, headers, body: parsed });
      }
      console.log(
        `${record.id} ${lang}: HTTP ${res.status}, ${latencyMs}ms, cost ${costMicro ?? '?'}µ$${entry.replay ? ' (replay)' : ''}${entry.cache ? ` cache=${entry.cache}` : ''}`,
      );
    } catch (err) {
      entry = {
        at: new Date().toISOString(),
        lang,
        id: record.id,
        httpStatus: null,
        costMicro: null,
        callId: null,
        replay: false,
        cache: null,
        latencyMs: Math.round(performance.now() - started),
        error: err instanceof Error ? err.message : String(err),
      };
      console.error(`${record.id} ${lang}: 요청 실패 ${entry.error}`);
    }
    ledger.push(entry);
    writeJson(LEDGER_FILE, ledger);
    if (entry.httpStatus !== 200) {
      // 실패하면 원인을 사람이 보기 전에는 돈을 더 쓰지 않는다
      process.exitCode = 1;
      return;
    }
  }
  const spent = ledger.reduce((sum, e) => sum + (e.costMicro ?? 0), 0);
  console.log(`장부: 시도 ${ledger.length}회, 합계 ${spent}µ$ ($${(spent / 1e6).toFixed(6)})`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});

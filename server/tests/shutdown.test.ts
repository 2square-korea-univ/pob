import Database from 'better-sqlite3';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { AiConsentView } from '../../packages/shared/src/index.js';
import { agreement } from './aiConsentHelper.js';

/**
 * 배포가 서버를 끌 때 (SIGTERM, server/src/index.ts) — 진짜 서버 프로세스를 띄워 본다.
 * OpenAI는 이 시험 안의 가짜 서버이고, 답은 시험이 놓아줄 때까지 붙잡아 둔다. 네트워크·과금 없음.
 */

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const SERVER_DIR = path.resolve(import.meta.dirname, '..');
const LOOPBACK = '127.0.0.1';

let dir: string;
let server: ChildProcess;
let base: string;
/** 붙잡아 둔 OpenAI 요청들을 놓아준다 (500 — 이야기는 번역 묶음으로 넘어간다) */
let release: () => void;
let openAi: http.Server;

async function listen(s: http.Server) {
  await new Promise<void>((resolve) => s.listen(0, LOOPBACK, resolve));
  return (s.address() as AddressInfo).port;
}

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-stop-'));
  const held: http.ServerResponse[] = [];
  let open = false;
  openAi = http.createServer((req, res) => {
    req.resume();
    if (open) res.writeHead(500).end('{}');
    else held.push(res);
  });
  release = () => {
    open = true;
    for (const res of held.splice(0)) res.writeHead(500).end('{}');
  };
  const aiPort = await listen(openAi);
  const spare = http.createServer();
  const port = await listen(spare);
  await new Promise((resolve) => spare.close(resolve));

  base = `http://${LOOPBACK}:${port}`;
  server = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
    cwd: SERVER_DIR,
    stdio: 'ignore',
    env: {
      PATH: process.env.PATH,
      NODE_ENV: 'test',
      DOTENV_CONFIG_PATH: path.join(dir, 'no.env'), // server/.env(실제 키)를 읽지 않게
      DATABASE_URL: `file:${path.join(dir, 'stop.sqlite')}`,
      PLAZA_PHOTO_DIR: path.join(dir, 'photos'),
      AVATAR_DIR: path.join(dir, 'avatars'),
      AVATAR_SELFIE: 'off',
      JWT_SECRET: 'shutdown-test-secret',
      HOST: LOOPBACK,
      PORT: String(port),
      LLM_PROVIDER: 'openai',
      OPENAI_API_KEY: 'fake',
      OPENAI_BASE_URL: `http://${LOOPBACK}:${aiPort}`,
    },
  });
  await vi.waitFor(async () => expect((await fetch(`${base}/health`)).ok).toBe(true), { timeout: 20_000, interval: 50 });
});

afterEach(() => {
  server.kill('SIGKILL'); // 이 시험이 띄운 그 프로세스 하나 (이미 끝났으면 아무 일도 없다)
  release();
  openAi.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

/** 외부 AI에 동의한 새 사용자 — 동의가 없으면 가짜 OpenAI를 기다릴 일이 없다 */
async function signUp() {
  const { token } = (await (await fetch(`${base}/auth/anonymous`, { method: 'POST' })).json()) as { token: string };
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const agreed = await fetch(`${base}/me/ai-consent`, { method: 'PUT', headers, body: JSON.stringify(agreement()) });
  expect(agreed.status).toBe(200);
  const { consent } = (await agreed.json()) as { consent: AiConsentView };
  const post = (url: string, body?: unknown) =>
    fetch(base + url, { method: 'POST', headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { headers, post, consent: consent.record.answerId };
}

/** 서버가 끝난 뒤 DB에 남은 것 */
function stored<T>(sql: string, ...params: string[]): T[] {
  const db = new Database(path.join(dir, 'stop.sqlite'), { readonly: true });
  try {
    return db.prepare(sql).all(...params) as T[];
  } finally {
    db.close();
  }
}
const PENDING = 'select story_pending + stats_pending as pending, is_saved as saved from adventures where id = ?';

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

it('채우던 이야기를 기다리던 저장까지 답하고 끝난다. 그 사이에 쓴 기록도', async () => {
  const { post, consent } = await signUp();
  const write = async (rawText: string) => {
    const res = await post('/adventures/generate', { rawText, early: true, consent });
    expect(res.status).toBe(201);
    return ((await res.json()) as { adventure: { id: string; pending?: string[] } }).adventure;
  };

  const first = await write('버스 타려고 열심히 뛰었다');
  expect(first.pending).toContain('story');
  const saving = post(`/adventures/${first.id}/save`); // 이야기가 올 때까지 서버가 붙잡는다
  await pause(100);

  const exited = once(server, 'exit');
  server.kill('SIGTERM');
  const second = await write('집에서 푹 쉬었다');
  release();

  expect((await saving).status).toBe(200);
  expect(await exited).toEqual([0, null]);
  expect(stored(PENDING, first.id)).toEqual([{ pending: 0, saved: 1 }]);
  expect(stored(PENDING, second.id)).toEqual([{ pending: 0, saved: 0 }]);
});

it('받는 중이던 요청에 답하고, 그 요청이 새로 채우던 이야기까지 끝낸다', async () => {
  const { headers, consent } = await signUp();
  const body = Buffer.from(JSON.stringify({ rawText: '도서관에서 책을 읽었다', early: true, consent }));
  const req = http.request(`${base}/adventures/generate`, {
    method: 'POST',
    headers: { ...headers, 'Content-Length': body.length },
  });
  const answered = once(req, 'response') as Promise<[http.IncomingMessage]>;
  req.write(body.subarray(0, 10)); // 느린 폰 — 본문이 반만 왔다
  await pause(100);

  const exited = once(server, 'exit');
  server.kill('SIGTERM');
  await pause(300);
  req.end(body.subarray(10));
  const [res] = await answered;
  expect(res.statusCode).toBe(201);
  const { adventure } = JSON.parse(Buffer.concat(await res.toArray()).toString()) as { adventure: { id: string } };
  await pause(500); // 답한 뒤에도 이야기는 아직이다
  release();
  expect(await exited).toEqual([0, null]);
  expect(stored(PENDING, adventure.id)).toEqual([{ pending: 0, saved: 0 }]);
});

it('AI가 끝내 답하지 않으면 끊고, 기다리던 계획 답을 끝까지 저장한다', async () => {
  const { post, consent } = await signUp();
  const plan = { date: '2026-12-24', startMin: 1260, endMin: 1290, act: 'guitar', title: '기타 연습' };
  const { plan: made } = (await (await post('/me/plans', plan)).json()) as { plan: { id: string } };
  const checking = post(`/me/plans/${made.id}/check`, { result: 'changed', text: '집에서 푹 쉬었다', autoSave: true, consent });
  await pause(200);

  const exited = once(server, 'exit');
  server.kill('SIGTERM'); // 가짜 OpenAI를 놓아주지 않는다
  expect((await checking).status).toBe(201);
  expect(await exited).toEqual([0, null]);
  expect(
    stored(
      `select p.status, a.is_saved as saved, a.generated_by as story from plans p
       join adventures a on a.entry_id = p.entry_id where p.id = ?`,
      made.id,
    ),
  ).toEqual([{ status: 'changed', saved: 1, story: 'library' }]);
});

it('기다릴 것이 없으면 바로 끝난다 — 쉬는 연결이 붙잡지 않는다', async () => {
  await (await fetch(`${base}/health`)).text(); // keep-alive로 남는 연결
  const started = performance.now();
  const exited = once(server, 'exit');
  server.kill('SIGTERM');
  expect(await exited).toEqual([0, null]);
  expect(performance.now() - started).toBeLessThan(3_000);
});

import Database from 'better-sqlite3';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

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

it('채우던 이야기를 기다리던 저장까지 답하고 끝난다. 그 사이에 쓴 기록도', async () => {
  const { token } = (await (await fetch(`${base}/auth/anonymous`, { method: 'POST' })).json()) as { token: string };
  const post = (url: string, body?: unknown) =>
    fetch(base + url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const write = async (rawText: string) => {
    const res = await post('/adventures/generate', { rawText, early: true });
    expect(res.status).toBe(201);
    return ((await res.json()) as { adventure: { id: string; pending?: string[] } }).adventure;
  };

  const first = await write('버스 타려고 열심히 뛰었다');
  expect(first.pending).toContain('story');
  const saving = post(`/adventures/${first.id}/save`); // 이야기가 올 때까지 서버가 붙잡는다
  await new Promise((resolve) => setTimeout(resolve, 100));

  const exited = once(server, 'exit');
  server.kill('SIGTERM');
  const second = await write('집에서 푹 쉬었다');
  release();

  expect((await saving).status).toBe(200);
  expect(await exited).toEqual([0, null]);
  const db = new Database(path.join(dir, 'stop.sqlite'), { readonly: true });
  const row = db.prepare('select story_pending + stats_pending as pending, is_saved as saved from adventures where id = ?');
  expect(row.get(first.id)).toEqual({ pending: 0, saved: 1 });
  expect(row.get(second.id)).toEqual({ pending: 0, saved: 0 });
  db.close();
});

it('받는 중이던 요청에는 답하고 끝난다', async () => {
  const { token } = (await (await fetch(`${base}/auth/anonymous`, { method: 'POST' })).json()) as { token: string };
  const body = Buffer.from(JSON.stringify({ rawText: '도서관에서 책을 읽었다', early: true }));
  const req = http.request(`${base}/adventures/generate`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Content-Length': body.length },
  });
  const answered = once(req, 'response') as Promise<[http.IncomingMessage]>;
  req.write(body.subarray(0, 10)); // 느린 폰 — 본문이 반만 왔다
  await new Promise((resolve) => setTimeout(resolve, 100));

  const exited = once(server, 'exit');
  server.kill('SIGTERM');
  await new Promise((resolve) => setTimeout(resolve, 300));
  release();
  req.end(body.subarray(10));
  const [res] = await answered;
  res.resume();
  expect(res.statusCode).toBe(201);
  expect(await exited).toEqual([0, null]);
});

it('기다릴 것이 없으면 바로 끝난다 — 쉬는 연결이 붙잡지 않는다', async () => {
  await (await fetch(`${base}/health`)).text(); // keep-alive로 남는 연결
  const started = performance.now();
  const exited = once(server, 'exit');
  server.kill('SIGTERM');
  expect(await exited).toEqual([0, null]);
  expect(performance.now() - started).toBeLessThan(3_000);
});

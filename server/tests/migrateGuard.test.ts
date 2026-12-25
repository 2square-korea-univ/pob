import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * 공개를 닫을 줄 모르는 앞 배포 스크립트로는 새 버전이 올라가지 않는다 (docs/OPERATIONS.md "첫 전환").
 * 앞 스크립트까지 진짜로 돌리는 시험은 scripts/tests/restore-public.sh first
 */
const SERVER = path.resolve(import.meta.dirname, '..');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pob-migrate-'));
afterAll(() => fs.rmSync(home, { recursive: true, force: true }));

function migrate(name: string, env: Record<string, string>) {
  const dir = path.join(home, name);
  fs.mkdirSync(path.join(dir, 'plaza-photos'), { recursive: true });
  const run = spawnSync(process.execPath, ['--import', 'tsx', 'src/db/migrate.ts'], {
    cwd: SERVER,
    encoding: 'utf8',
    env: { PATH: process.env.PATH, NODE_ENV: 'test', LLM_PROVIDER: 'mock', DATABASE_URL: `file:${dir}/pob.sqlite`, PLAZA_PHOTO_DIR: `${dir}/plaza-photos`, ...env },
  });
  return { code: run.status, says: run.stderr, left: fs.readdirSync(dir).sort() };
}

describe('배포의 마이그레이션', () => {
  it('앞 스크립트가 부르면 DB와 사진을 건드리기 전에 멈춘다', () => {
    const run = migrate('old', { DEPLOY_STATUS_FILE: '/state/status.json', POB_CAN_CLOSE: '' });
    expect(run).toMatchObject({ code: 1, left: ['plaza-photos'] });
    expect(run.says).toContain('첫 전환');
  });

  it('공개를 닫을 줄 아는 스크립트나 개발 서버가 부르면 그대로 한다', () => {
    for (const [name, env] of Object.entries({ deploy: { DEPLOY_STATUS_FILE: '/state/status.json', POB_CAN_CLOSE: '1' }, dev: {} as Record<string, string> })) {
      const run = migrate(name, env);
      expect(run.code, run.says).toBe(0);
      expect(run.left).toEqual(expect.arrayContaining(['plaza-photos', 'plaza-photos-gated', 'pob.sqlite']));
    }
  });

  it('배포 스크립트의 표시가 compose를 거쳐 앱에 닿는다', () => {
    const read = (file: string) => fs.readFileSync(path.resolve(SERVER, '..', file), 'utf8');
    expect(read('scripts/deploy/lib.sh')).toMatch(/^export POB_CAN_CLOSE=1$/m);
    expect(read('deploy/compose.yaml')).toMatch(/^ {6}POB_CAN_CLOSE: \$\{POB_CAN_CLOSE:-\}$/m);
  });
});

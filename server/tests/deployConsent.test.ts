import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import { eq, sql } from 'drizzle-orm';
import { afterAll, describe, expect, it, vi } from 'vitest';

import type { AgeBand } from '../../packages/shared/src/index.js';
import { createDb, runMigrations, type DB } from '../src/db/index.js';
import { adventures, aiConsents, aiReports, avatars, entries, users } from '../src/db/schema.js';

/**
 * 운영 스크립트가 동의를 지키는지 — 동의를 묻기 전 버전으로 돌아가도, 옛 백업을 되살려도 동의 없이 외부 AI로 보내지 않는다.
 * 진짜 스크립트(scripts/deploy)를 임시 운영 폴더에서 돌린다. 리눅스 서버에만 있는 명령과 docker만 흉내로 바꾼다.
 */

vi.setConfig({ testTimeout: 60_000 });

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CONSENT_CODE = 'server/src/ai/consent.ts';
const COMPOSE = fs.readFileSync(path.join(ROOT, 'deploy/compose.yaml'), 'utf8');
const homes: string[] = [];
afterAll(() => {
  for (const dir of homes) fs.rmSync(dir, { recursive: true, force: true });
});

const SCRIPTS = path.join(ROOT, 'scripts/deploy');

/**
 * docker 흉내. up은 받은 compose 파일로 컨테이너를 새로 만들고, start는 있던 컨테이너를 그대로 켠다 — 켤 때마다 이미지 태그와
 * 그 컨테이너의 compose 파일을 starts/에 남긴다. exec(상태 확인)은 떠 있는 컨테이너가 답하고, run은 마이그레이션이다
 */
const DOCKER = `
file=""; prev=""; for a in "$@"; do [ "$prev" = -f ] && file="$a"; prev="$a"; done
started() { mkdir -p starts; local n=$(( $(ls starts | wc -l) + 1 )); { echo "$(cat container.tag)"; cat container.yaml; } > "starts/$(printf %03d $n)"; }
cd "$POB_HOME"
case " $* " in
  *" exec "*)
    tag="$(cat container.tag 2>/dev/null)"
    grep -qx "$tag" dead 2>/dev/null && exit 1
    if grep -qx "$tag" needs-old-db 2>/dev/null; then [ -z "$(sqlite3 data/haru-dungeon.sqlite "select 1 from sqlite_master where name = 'ai_consents'")" ] || exit 1; fi
    cat answers ;;
  *" run "*) [ ! -f migrate.sql ] || sqlite3 -bail data/haru-dungeon.sqlite < migrate.sql ;;
  *" up "*) cp "$file" container.yaml; echo "$POB_TAG" > container.tag; started ;;
  *" start "*) started ;;
  *" ps "*) [ ! -f stuck ] || echo running ;;
esac`;

/** 임시 운영 폴더와 그 안의 저장소: old는 동의를 묻기 전 커밋, now는 묻는 커밋 (main) */
function makeHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-deploy-'));
  homes.push(home);
  const at = (...rel: string[]) => path.join(home, ...rel);
  const write = (rel: string, text: string, mode?: number) => {
    fs.mkdirSync(path.dirname(at(rel)), { recursive: true });
    fs.writeFileSync(at(rel), text, { mode });
  };
  write('deploy.env', 'HEALTH_TIMEOUT=5\n');
  const shims: Record<string, string> = {
    setpriv: 'while [ "${1#--}" != "$1" ]; do shift; done; exec "$@"',
    flock: 'exit 0',
    chown: 'exit 0',
    timeout: 'shift; exec "$@"',
    docker: DOCKER,
    mv: '[ -f "$POB_HOME/no-mv" ] && [ "${!#}" = "$POB_HOME/data/haru-dungeon.sqlite" ] && exit 1; exec /bin/mv "$@"',
  };
  for (const [name, body] of Object.entries(shims)) write(`shims/${name}`, `#!/bin/bash\n${body}\n`, 0o755);

  const gitIn = (dir: string, ...args: string[]) =>
    execFileSync('git', ['-C', at(dir), '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' }).trim();
  const git = (...args: string[]) => gitIn('repo', ...args);
  fs.mkdirSync(at('repo'));
  git('init', '--quiet', '-b', 'main');
  write('repo/deploy/compose.yaml', COMPOSE);
  git('add', '.');
  git('commit', '--quiet', '-m', 'old');
  const old = git('rev-parse', 'HEAD');
  write(`repo/${CONSENT_CODE}`, '// 묻는다\n');
  for (const dir of ['repo/scripts/deploy', 'bin']) fs.cpSync(SCRIPTS, at(dir), { recursive: true });
  git('add', '.');
  git('commit', '--quiet', '-m', 'now');
  const now = git('rev-parse', 'HEAD');
  execFileSync('git', ['clone', '--quiet', '--bare', at('repo'), at('main.git')]);
  git('remote', 'add', 'origin', at('main.git'));
  git('update-ref', 'refs/remotes/origin/main', now);
  write('answers', `"${old}" "${now}"`);
  fs.mkdirSync(at('data'));

  const tag = (commit: string) => commit.slice(0, 12);
  /** 이 커밋이 이 compose 파일로 떠 있다 */
  const live = (commit: string, compose = COMPOSE) => {
    write('state/live-commit', commit);
    write('state/live-tag', tag(commit));
    write('state/compose.yaml', compose);
    write('container.tag', `${tag(commit)}\n`);
    write('container.yaml', compose);
  };
  /** 운영 서버처럼 bin/에 깔린 스크립트를 돌린다. log에는 배포가 따로 적은 것까지 */
  const run = (script: string, ...args: string[]) => {
    const env = { ...process.env, POB_HOME: home, PATH: `${at('shims')}:${process.env.PATH}` };
    const done = spawnSync('bash', [at('bin', script), ...args], { env, encoding: 'utf8' });
    const logs = fs.readdirSync(at('logs'), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.log'));
    const out = `${done.stdout}${done.stderr}`;
    return { status: done.status, out, log: out + logs.map((f) => fs.readFileSync(at('logs', f), 'utf8')).join('') };
  };
  /** 지금까지 켠 컨테이너 차례로: 어느 버전을, 외부로 가는 길을 켠 채(on)로 끈 채(off)로 */
  const starts = () =>
    (fs.existsSync(at('starts')) ? fs.readdirSync(at('starts')).sort() : []).map((f) => {
      const [image, ...yaml] = fs.readFileSync(at('starts', f), 'utf8').split('\n');
      const file = yaml.join('\n');
      return `${image === tag(old) ? 'old' : image === tag(now) ? 'now' : image} ${file === COMPOSE ? 'on' : file === COMPOSE_OFF ? 'off' : `알 수 없음: ${file}`}`;
    });
  const attempt = () => (JSON.parse(fs.readFileSync(at('state/last-attempt.json'), 'utf8')) as { result: string }).result;
  /** 떠도 상태 확인에 답하지 않는 버전 */
  const dead = (...commits: string[]) => {
    write('dead', commits.map((c) => `${tag(c)}\n`).join(''));
    write('deploy.env', `HEALTH_TIMEOUT=1\nNOTIFY_CMD=${at('shims/notify')}\n`);
    write('shims/notify', '#!/bin/bash\necho "$1" >> "$POB_HOME/notified"\n', 0o755);
  };
  return { at, write, live, run, starts, attempt, dead, tag, git, gitIn, old, now, compose: () => fs.readFileSync(at('state/compose.yaml'), 'utf8') };
}

/** 외부로 가는 길을 끈 compose 파일. environment는 env_file(app.env)보다 앞선다 */
const COMPOSE_OFF = COMPOSE.replace(
  /( {6})(DEPLOY_STATUS_FILE: .*\n)/,
  '$1$2$1LLM_PROVIDER: library\n$1STAT_DECIDER: keyword\n$1AVATAR_SELFIE: "off"\n',
);

describe('앞 버전으로 되돌리기 (rollback.sh)', () => {
  it('스크립트가 보는 파일이 정말 동의를 묻는 코드다', () => {
    expect(fs.readFileSync(path.join(ROOT, 'scripts/deploy/lib.sh'), 'utf8')).toContain(`CONSENT_CODE=${CONSENT_CODE}\n`);
    expect(fs.readFileSync(path.join(ROOT, CONSENT_CODE), 'utf8')).toContain('allows:');
  });

  it('동의를 묻기 전 버전은 외부 AI를 끄고 띄운다. 다시 묻는 버전으로 오면 저절로 풀린다', () => {
    const t = makeHome();
    t.live(t.now);
    const back = t.run('rollback.sh', t.old);
    expect(back.status, back.out).toBe(0);
    expect(back.out).toContain('외부 AI를 끄고');
    expect(t.compose()).toBe(COMPOSE_OFF);
    expect(COMPOSE_OFF).not.toBe(COMPOSE);

    const forward = t.run('rollback.sh', t.now);
    expect(forward.status, forward.out).toBe(0);
    expect(t.compose()).toBe(COMPOSE);
  });

  it('끄지 못하면 바꾸지 않는다', () => {
    const t = makeHome();
    t.live(t.now);
    const lib = fs.readFileSync(path.join(SCRIPTS, 'lib.sh'), 'utf8');
    const broken = lib.replace('/^      DEPLOY_STATUS_FILE:/', '/^      NO_SUCH_LINE:/');
    expect(broken).not.toBe(lib);
    t.write('bin/lib.sh', broken);
    expect(t.run('rollback.sh', t.old).status).toBe(1);
    expect(t.starts()).toEqual([]);
    expect(t.compose()).toBe(COMPOSE);
    expect(fs.readFileSync(t.at('state/live-commit'), 'utf8')).toBe(t.now);
  });
});

describe('바꾸다 실패해 돌던 버전을 다시 켤 때', () => {
  it('자동 배포: 동의를 묻기 전 버전이면 외부 AI를 끄고 켠다. 또 실패해도 같고, 고친 버전이 뜨면 저절로 풀린다', () => {
    const t = makeHome();
    t.live(t.old); // 동의를 묻는 버전이 처음 올라오는 날
    t.dead(t.now);
    const failed = t.run('deploy.sh');
    expect(failed.status, failed.log).toBe(1);
    expect(t.starts(), failed.log).toEqual(['now on', 'old off']);
    expect(t.attempt()).toBe('rolled-back');
    expect(t.compose()).toBe(COMPOSE_OFF);
    expect(fs.readFileSync(t.at('notified'), 'utf8')).toContain('외부 AI를 끄고');

    expect(t.run('deploy.sh', '--force').status).toBe(1);
    expect(t.starts().slice(2)).toEqual(['now on', 'old off']);

    t.dead();
    const fixed = t.run('deploy.sh', '--force');
    expect(fixed.status, fixed.log).toBe(0);
    expect(t.starts().slice(4)).toEqual(['now on']);
    expect(t.compose()).toBe(COMPOSE);
  });

  it('자동 배포: 동의를 묻는 버전으로 돌아갈 때는 켜 둔 그대로다', () => {
    const t = makeHome();
    t.live(t.now);
    t.write('repo/NOTE', '그다음 버전');
    t.git('add', '.');
    t.git('commit', '--quiet', '-m', 'next');
    const next = t.git('rev-parse', 'HEAD');
    t.git('push', '--quiet', 'origin', 'main');
    t.dead(next);
    const failed = t.run('deploy.sh');
    expect(t.starts(), failed.log).toEqual([`${t.tag(next)} on`, 'now on']);
    expect(t.attempt()).toBe('rolled-back');
    expect(t.compose()).toBe(COMPOSE);
  });

  it('자동 배포: 끄지 못하면 앞 버전을 켜지 않고 알린다', () => {
    const t = makeHome();
    t.live(t.old, COMPOSE.replace('DEPLOY_STATUS_FILE', 'MOVED_ELSEWHERE'));
    t.dead(t.now);
    const failed = t.run('deploy.sh');
    expect(t.starts(), failed.log).toEqual(['now on']);
    expect(t.attempt()).toBe('failed-down');
    expect(fs.readFileSync(t.at('notified'), 'utf8')).toContain('직전 버전을 켜지 않았어요');
  });

  it('자동 배포: 돌던 커밋을 모르면 묻지 않는 버전으로 본다', () => {
    const t = makeHome();
    t.live(t.old);
    fs.rmSync(t.at('state/live-commit'));
    t.dead(t.now);
    const failed = t.run('deploy.sh');
    expect(t.starts(), failed.log).toEqual(['now on', 'old off']);
  });

  it('손으로 되돌리기: 바꾸려던 버전이 안 떠서 원래 버전을 다시 켤 때', () => {
    const before = makeHome();
    before.live(before.old);
    before.dead(before.now);
    const kept = before.run('rollback.sh', before.now);
    expect(kept.status).toBe(1);
    expect(before.starts(), kept.log).toEqual(['now on', 'old off']);

    const after = makeHome();
    after.live(after.now);
    after.dead(after.old);
    const back = after.run('rollback.sh', after.old);
    expect(back.status).toBe(1);
    expect(after.starts(), back.log).toEqual(['old off', 'now on']);
  });
});

describe('동의를 묻기 전으로 되돌린 커밋이 배포될 때 (deploy.sh)', () => {
  const NOW = Object.fromEntries(['lib.sh', 'deploy.sh'].map((f) => [f, fs.readFileSync(path.join(ROOT, 'scripts/deploy', f), 'utf8')])) as Record<'lib.sh' | 'deploy.sh', string>;
  /** 외부 AI를 끌 줄 모르던 배포 스크립트 — git revert를 하면 저장소의 스크립트도 이것으로 돌아간다 */
  const OLD_DEPLOY = NOW['deploy.sh']
    .replace(/^ +stay_home_without_consent .*\n/m, '')
    .replace(/^ +if ! stay_home_without_consent [\s\S]*?\n {2}fi\n/m, '')
    .replace(/^( +)if asks_consent [\s\S]*?; fi\n/m, '$1install -m 755 "$REPO"/scripts/deploy/*.sh "$POB_HOME/bin/"\n');

  it('git revert와 그 뒤에 이어지는 배포도 외부 AI를 끄고 띄운다. 다시 묻는 버전이 오면 저절로 풀린다', () => {
    expect(OLD_DEPLOY).not.toContain('consent');
    expect(OLD_DEPLOY).toContain('\n    install -m 755');
    const t = makeHome();
    t.live(t.now);
    fs.mkdirSync(t.at('upstream'));
    t.gitIn('upstream', 'init', '--quiet', '-b', 'main');
    t.git('remote', 'set-url', 'origin', t.at('upstream'));

    /** main에 커밋 하나를 올리고 운영의 타이머처럼 bin/의 스크립트로 배포한다 */
    const release = (asks: boolean, note: string) => {
      t.write('upstream/deploy/compose.yaml', COMPOSE);
      t.write('upstream/NOTE', note);
      t.write('upstream/scripts/deploy/lib.sh', NOW['lib.sh']);
      t.write('upstream/scripts/deploy/deploy.sh', asks ? `${NOW['deploy.sh']}# ${note}\n` : OLD_DEPLOY);
      if (asks) t.write(`upstream/${CONSENT_CODE}`, '// 묻는다\n');
      else fs.rmSync(t.at('upstream', CONSENT_CODE), { force: true });
      t.gitIn('upstream', 'add', '-A');
      t.gitIn('upstream', 'commit', '--quiet', '-m', note);
      const commit = t.gitIn('upstream', 'rev-parse', 'HEAD');
      t.write('answers', `"${commit}"`);
      const done = t.run('deploy.sh');
      expect(done.status, done.log).toBe(0);
      expect(fs.readFileSync(t.at('state/live-commit'), 'utf8').trim()).toBe(commit);
      return { compose: t.compose(), script: fs.readFileSync(t.at('bin/deploy.sh'), 'utf8') };
    };

    expect(release(true, '묻는 버전')).toEqual({ compose: COMPOSE, script: `${NOW['deploy.sh']}# 묻는 버전\n` });
    for (const note of ['git revert', '그 뒤의 다른 고침']) {
      const { compose, script } = release(false, note);
      expect(compose, note).toBe(COMPOSE_OFF);
      expect(script, note).toBe(`${NOW['deploy.sh']}# 묻는 버전\n`);
    }
    expect(release(true, '다시 묻는 버전')).toEqual({ compose: COMPOSE, script: `${NOW['deploy.sh']}# 다시 묻는 버전\n` });
  });
});

const hasSqlite = spawnSync('sqlite3', ['-version']).status === 0;
describe.skipIf(!hasSqlite)('백업 되살리기 (restore.sh)', () => {
  const AT = '2026-12-25T00:00:00.000Z';
  type Row = [user: string, granted: boolean, scope?: 'selfie'];
  /** 이 사람들과 답이 든 DB 파일 */
  function makeDb(file: string, people: string[], answers: Row[], { table = true, fill }: { table?: boolean; fill?: (db: DB) => void } = {}) {
    const { db, sqlite } = createDb(file);
    runMigrations(db);
    for (const id of people) db.insert(users).values({ id, displayName: id, createdAt: AT, updatedAt: AT }).run();
    for (const [userId, granted, scope = 'record'] of answers) db.insert(aiConsents).values({ userId, scope, granted, version: 'v', answerId: crypto.randomUUID(), createdAt: AT }).run();
    fill?.(db);
    if (!table) db.run(sql`drop table ai_consents`);
    sqlite.pragma('journal_mode = DELETE');
    sqlite.close();
  }
  const band = (id: string, ageBand: AgeBand) => (db: DB) =>
    db.update(users).set({ ageBand, ageBandSetAt: AT }).where(eq(users.id, id)).run();
  const bandsOf = (file: string) => {
    const lines = execFileSync('sqlite3', [file, "select id || ' ' || coalesce(age_band, '-') from users order by id;"], { encoding: 'utf8' });
    return lines.trim().split('\n');
  };
  function setup(backup: Row[], options?: Parameters<typeof makeDb>[3]) {
    const t = makeHome();
    t.live(t.now);
    const file = t.at('backup.sqlite');
    makeDb(file, ['ann', 'bob', 'cat'], backup, options);
    fs.writeFileSync(`${file}.gz`, gzipSync(fs.readFileSync(file)));
    const restored = () => {
      const { db, sqlite } = createDb(t.at('data/haru-dungeon.sqlite'));
      const rows = db.select().from(aiConsents).all().map((r): Row => (r.scope === 'selfie' ? [r.userId, r.granted, 'selfie'] : [r.userId, r.granted]));
      const people = db.select().from(users).all().map((u) => u.id).sort();
      sqlite.close();
      return { rows, people };
    };
    return { ...t, restore: () => t.run('restore.sh', `${file}.gz`), restored, current: t.at('data/haru-dungeon.sqlite') };
  }

  it('백업 뒤에 거둔 동의가 되살아나지 않는다 — 지금 답이 남고, 그사이 계정을 지운 사람은 다시 묻는다', () => {
    const t = setup([['ann', true], ['bob', true]]);
    makeDb(t.current, ['ann', 'cat', 'dan'], [['ann', true], ['ann', false], ['cat', true], ['dan', true]]);
    // 답의 번호도 그대로다 — 글에 적힌 번호(consent_id)와 앱이 들고 있는 번호가 그 답을 가리킨다
    const answerIds = () => execFileSync('sqlite3', [t.current, "select answer_id from ai_consents where user_id <> 'dan' order by id;"], { encoding: 'utf8' });
    const before = answerIds();
    const done = t.restore();
    expect(done.status, done.out).toBe(0);
    expect(t.restored()).toEqual({ people: ['ann', 'bob', 'cat'], rows: [['ann', true], ['ann', false], ['cat', true]] });
    expect(answerIds()).toBe(before);
  });

  it('동의한 뒤 만 14세 미만을 고른 사람은 고르기 전의 백업을 되살려도 14세 미만이다. 고르지 않은 사람은 백업 그대로', () => {
    const t = setup([['ann', true]], { fill: band('bob', 'adult') });
    makeDb(t.current, ['ann', 'bob', 'cat'], [['ann', true]], { fill: band('ann', 'under14') });
    const done = t.restore();
    expect(done.status, done.out).toBe(0);
    expect(bandsOf(t.current)).toEqual(['ann under14', 'bob adult', 'cat -']);
  });

  it('동의 표가 어느 한쪽에 없어도 고른 나이는 남는다', () => {
    const older = setup([], { table: false }); // 동의를 묻기 전의 백업
    makeDb(older.current, ['ann'], [['ann', true]], { fill: band('ann', 'under14') });
    expect(older.restore().status).toBe(0);
    expect(bandsOf(older.current)).toEqual(['ann under14', 'bob -', 'cat -']);

    const now = setup([['ann', true]]);
    makeDb(now.current, ['ann'], [], { table: false, fill: band('ann', 'under14') });
    expect(now.restore().status).toBe(0);
    expect(bandsOf(now.current)).toEqual(['ann under14', 'bob -', 'cat -']);
    expect(now.restored().rows).toEqual([]);
  });

  it('나이를 옮길 수 없으면 동의도 비운다 — 만 14세 미만을 고른 사람의 앞선 동의가 살지 않게', () => {
    const t = setup([['ann', true]]);
    makeDb(t.current, ['ann'], [['ann', true]], { fill: (db) => db.run(sql`alter table users drop column age_band_set_at`) });
    const done = t.restore();
    expect(done.status, done.out).toBe(0);
    expect(done.out).toContain('지금 나이 구간을 옮기지 못했어요');
    expect(t.restored().rows).toEqual([]);
  });

  it('지금 답이 없는 사람은 백업의 마지막 답이 거절일 때만 그 거절이 남는다', () => {
    const t = setup([['ann', true], ['ann', false], ['bob', false], ['bob', true], ['cat', false]]);
    makeDb(t.current, ['ann', 'bob', 'cat'], [['cat', false], ['cat', true]]);
    const done = t.restore();
    expect(done.status, done.out).toBe(0);
    expect(t.restored().rows).toEqual([['ann', false], ['cat', false], ['cat', true]]);
  });

  it('기록과 셀카는 따로 본다 — 셀카에만 답이 있으면 백업의 기록 거절은 남고, 셀카는 지금 답이 이긴다', () => {
    const t = setup([['ann', false], ['ann', false, 'selfie'], ['bob', true], ['bob', true, 'selfie']]);
    makeDb(t.current, ['ann', 'bob', 'cat'], [['ann', true, 'selfie'], ['bob', false, 'selfie']]);
    const done = t.restore();
    expect(done.status, done.out).toBe(0);
    expect(t.restored().rows).toEqual([['ann', false], ['ann', true, 'selfie'], ['bob', false, 'selfie']]);
  });

  it('지금 DB를 읽을 수 없으면 백업의 동의를 비워 모두에게 다시 묻는다', () => {
    const t = setup([['ann', true], ['bob', true]]);
    fs.writeFileSync(t.current, 'DB가 아니다'.repeat(2000));
    const done = t.restore();
    expect(done.status, done.out).toBe(0);
    expect(t.restored()).toEqual({ people: ['ann', 'bob', 'cat'], rows: [] });
  });

  it('지금 DB에 동의 표가 없어도(앞 버전이 만든 DB) 비운다. 표가 없던 때의 백업은 그대로 되살린다', () => {
    const t = setup([['ann', true]]);
    makeDb(t.current, ['ann'], [], { table: false });
    expect(t.restore().status).toBe(0);
    expect(t.restored().rows).toEqual([]);

    const older = setup([], { table: false });
    makeDb(older.current, ['ann'], [['ann', true]]);
    const done = older.restore();
    expect(done.status, done.out).toBe(0);
    expect(done.out).toContain('외부 AI 동의를 묻기 전의 백업이에요');
    expect(execFileSync('sqlite3', [older.current, "select count(*) from users; select count(*) from sqlite_master where name = 'ai_consents';"], { encoding: 'utf8' }).trim().split('\n')).toEqual(['3', '0']);
  });

  it('앱을 다시 켤 때 동의를 묻기 전 버전이면 외부 AI를 끄고 켠다. 묻는 버전이면 그대로다', () => {
    for (const [version, start] of [['old', 'old off'], ['now', 'now on']] as const) {
      const t = setup([]);
      t.live(t[version]); // 옛 스크립트가 켜 둔 컨테이너 — 외부로 가는 길이 켜져 있다
      const done = t.restore();
      expect(done.status, done.log).toBe(0);
      expect(t.starts(), done.log).toEqual([start]);
    }
  });

  it.each([
    ['앱이 멈추지 않는다', '앱을 멈추지 못했어요', (t: ReturnType<typeof setup>) => t.write('stuck', '')],
    ['DB 파일을 바꿀 수 없다', 'DB를 바꾸지 못했어요', (t: ReturnType<typeof setup>) => t.write('no-mv', '')],
  ])('복원을 그만두고 다시 켤 때도 끈다 — %s', (_name, said, breaks) => {
    const t = setup([]);
    t.live(t.old);
    makeDb(t.current, ['ann'], []);
    breaks(t);
    const done = t.restore();
    expect(done.status).toBe(1);
    expect(done.out).toContain(said);
    expect(t.starts(), done.log).toEqual(['old off']);
  });

  it('복원을 그만두고 다시 켤 때도 끈다 — 백업의 동의를 비울 수 없다', () => {
    const t = setup([['ann', true]], { fill: (db) => db.run(sql`create trigger keep before delete on ai_consents begin select raise(abort, 'x'); end`) });
    t.live(t.old);
    makeDb(t.current, ['ann'], [], { fill: band('ann', 'under14') });
    const done = t.restore();
    expect(done.status).toBe(1);
    expect(done.out).toContain('복원하지 않아요');
    expect(t.starts(), done.log).toEqual(['old off']);
    expect(bandsOf(t.current)).toEqual(['ann under14']); // 지금 DB 그대로
  });

  it('자동 배포가 실패하고 앞 버전이 새 DB도 못 열어 배포 전 DB까지 되돌릴 때 — 외부 AI는 꺼진 채고, 그사이 고른 나이는 남는다', () => {
    const t = makeHome();
    t.live(t.old);
    t.dead(t.now);
    t.write('needs-old-db', `${t.tag(t.old)}\n`);
    // 배포 전 DB: 이 버전의 마이그레이션(0021)이 아직 안 돌았다
    const DRIZZLE = path.join(ROOT, 'server/drizzle');
    const files = fs.readdirSync(DRIZZLE).filter((f) => f.endsWith('.sql')).sort();
    const upTo = (last: string) => files.filter((f) => f <= last).map((f) => fs.readFileSync(path.join(DRIZZLE, f), 'utf8')).join('\n');
    execFileSync('sqlite3', ['-bail', t.at('data/haru-dungeon.sqlite')], {
      input: `${upTo('0020_z')}
        create table __drizzle_migrations (id integer primary key, hash text, created_at numeric);
        insert into users (id, display_name, created_at, updated_at) values ('ann', 'ann', '${AT}', '${AT}'), ('bob', 'bob', '${AT}', '${AT}');
        insert into entries (id, user_id, date, raw_text, created_at, updated_at) values ('e1', 'ann', '2026-12-25', '한강을 걸었다', '${AT}', '${AT}');`,
    });
    // 마이그레이션이 돌고, 새 버전이 잠깐 떠 있는 사이 ann은 나이를 고르고 거절했다
    t.write('migrate.sql', `${fs.readFileSync(path.join(DRIZZLE, '0021_ai_consent.sql'), 'utf8')}
      insert into __drizzle_migrations (hash, created_at) values ('0021', 1);
      update users set age_band = 'under14', age_band_set_at = '${AT}' where id = 'ann';
      insert into ai_consents (user_id, scope, granted, version, answer_id, created_at) values ('ann', 'record', 0, 'v', 'a1', '${AT}');`);

    const failed = t.run('deploy.sh');
    expect(failed.status).toBe(1);
    expect(t.attempt(), failed.log).toBe('rolled-back-with-db');
    expect(t.starts()).toEqual(['now on', 'old off', 'old off']);
    expect(bandsOf(t.at('data/haru-dungeon.sqlite'))).toEqual(['ann under14', 'bob -']);
    const left = "select count(*) from entries; select count(*) from sqlite_master where name = 'ai_consents';";
    expect(execFileSync('sqlite3', [t.at('data/haru-dungeon.sqlite'), left], { encoding: 'utf8' }).trim().split('\n')).toEqual(['1', '0']);
    // 거둔 답까지 든 DB는 복원 전 사본으로 남는다
    expect(fs.readdirSync(t.at('backups/pre-restore'))).toHaveLength(1);
  });

  describe('이상한 AI 결과 알림', () => {
    const story = (id: string, generatedBy: string, title: string) => (db: DB) => {
      db.insert(entries).values({ id: `e-${id}`, userId: 'ann', date: '2026-12-25', rawText: '글', createdAt: AT, updatedAt: AT }).run();
      db.insert(adventures)
        .values({ id, userId: 'ann', entryId: `e-${id}`, date: '2026-12-25', title, narrativeJson: '[]', statDeltasJson: '[]', lootJson: '[]', titleBadge: '', shareCardText: '', generatedBy, createdAt: AT, updatedAt: AT })
        .run();
    };
    const drawn = (imageKey: string) => (db: DB) =>
      db.insert(avatars).values({ userId: 'ann', source: 'selfie', imageKey, coatKey: null, createdAt: AT, updatedAt: AT }).run();
    const report = (id: string, status: string, adventureId: string | null, userId = 'ann', imageKey: string | null = null) => (db: DB) =>
      db
        .insert(aiReports)
        .values({ id, userId, kind: imageKey ? 'avatar' : 'story', adventureId, imageKey, reason: 'other', status, createdAt: AT, handledAt: status === 'open' ? null : AT })
        .run();
    const all = (...fills: ((db: DB) => unknown)[]) => ({ fill: (db: DB) => fills.forEach((f) => f(db)) });

    it('백업 뒤에 온 알림이 남고, 내렸던 이야기의 옛 글이 돌아오면 다시 연다', () => {
      const t = setup([], all(story('bad', 'openai', '이상한 글'), story('fine', 'mock', '평범한 글'), report('r-bad', 'open', 'bad')));
      makeDb(
        t.current,
        ['ann', 'dan'],
        [],
        all(
          story('bad', 'mock', '바꾼 글'),
          story('fine', 'mock', '평범한 글'),
          story('late', 'openai', '백업 뒤의 글'),
          report('r-bad', 'removed', 'bad'),
          report('r-fine', 'removed', 'fine'),
          report('r-late', 'open', 'late'),
          report('r-closed', 'closed', null),
          report('r-dan', 'open', null, 'dan'),
        ),
      );
      const done = t.restore();
      expect(done.status, done.out).toBe(0);
      expect(done.out).toContain('내렸던 AI 이야기 1개가 옛 글로 돌아왔어요');
      const { db, sqlite } = createDb(t.current);
      const rows = db.select().from(aiReports).all().map((r) => [r.id, r.status, r.adventureId, r.handledAt]);
      sqlite.close();
      expect(rows.sort()).toEqual([
        ['r-bad', 'open', 'bad', null], // 옛 글이 돌아왔다 — 다시 내려야 한다
        ['r-closed', 'closed', null, AT],
        ['r-fine', 'removed', 'fine', AT], // 이미 서버 안에서 쓴 글이다
        ['r-late', 'open', null, null], // 이야기는 백업에 없지만 알림은 남는다
      ]);
    });

    it('백업에서는 열려 있고 지금은 닫힌 알림은 닫힌 채고, 어느 것이었는지도 되살아나지 않는다', () => {
      const same = [story('seen', 'openai', '본 글'), drawn('key')];
      const t = setup([], all(...same, report('r-seen', 'open', 'seen'), report('r-pic', 'open', null, 'ann', 'key')));
      makeDb(t.current, ['ann'], [], all(...same, report('r-seen', 'closed', null), report('r-pic', 'removed', null)));
      const done = t.restore();
      expect(done.status, done.out).toBe(0);
      const { db, sqlite } = createDb(t.current);
      const rows = db.select().from(aiReports).all().map((r) => [r.id, r.status, r.adventureId, r.imageKey]);
      sqlite.close();
      expect(rows.sort()).toEqual([['r-pic', 'removed', null, null], ['r-seen', 'closed', null, null]]);
    });

    it('백업을 잘못 골라 복원 전 사본으로 다시 되돌리면 그사이 줄어든 알림이 모두 돌아온다', () => {
      const t = setup([], all(story('old', 'openai', '옛 글')));
      const reports = () => {
        const { db, sqlite } = createDb(t.current);
        const rows = db.select().from(aiReports).all().map((r) => [r.id, r.status, r.adventureId, r.imageKey]);
        sqlite.close();
        return rows.sort();
      };
      makeDb(
        t.current,
        ['ann', 'dan'],
        [],
        all(
          story('old', 'mock', '바꾼 글'),
          story('late', 'openai', '백업 뒤의 글'),
          drawn('late-key'),
          report('r-dan', 'open', null, 'dan'),
          report('r-late', 'open', 'late'),
          report('r-old', 'removed', 'old'),
          report('r-pic', 'open', null, 'ann', 'late-key'),
        ),
      );
      const before = reports();
      expect(t.restore().status).toBe(0);
      expect(reports()).toEqual([['r-late', 'open', null, null], ['r-old', 'open', 'old', null], ['r-pic', 'open', null, 'late-key']]);
      // 지금은 볼 수 없는 것들이라 운영자가 닫았다
      execFileSync('sqlite3', [t.current, "update ai_reports set status = 'closed', handled_at = 'x', adventure_id = null, image_key = null where id in ('r-late', 'r-pic');"]);

      const [kept] = fs.readdirSync(t.at('backups/pre-restore'));
      const again = t.run('restore.sh', t.at(`backups/pre-restore/${kept}`));
      expect(again.status, again.out).toBe(0);
      expect(reports()).toEqual(before);
    });

    it('내린 이야기가 돌아오지 않으면 다시 열라고 하지 않는다', () => {
      const t = setup([], all(story('fine', 'mock', '평범한 글')));
      makeDb(t.current, ['ann'], [], all(story('fine', 'mock', '평범한 글'), report('r-fine', 'removed', 'fine')));
      const done = t.restore();
      expect(done.status, done.out).toBe(0);
      expect(done.out).not.toContain('옛 글로 돌아왔어요');
    });
  });
});

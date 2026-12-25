import { eq } from 'drizzle-orm';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { plazaPhotos } from '../src/db/schema.js';
import { closeOldPhotoDir, gatedPhotoDir, holdPhotosOfReplacedDb } from '../src/plaza/photoGate.js';
import { JPEG, plazaApp } from './helpers/plaza.js';

/** 되돌리거나 복원해도 확인하지 않은 광장 사진이 열리지 않게 하는 문 (server/src/plaza/photoGate.ts) */

const SERVER_DIR = path.resolve(import.meta.dirname, '..');
const asRoot = process.getuid?.() === 0;

let dir: string;
/** 앞 버전이 쓰던 자리 (PLAZA_PHOTO_DIR) */
let old: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-photo-gate-'));
  old = path.join(dir, 'plaza-photos');
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.chmodSync(dir, 0o755);
  fs.rmSync(dir, { recursive: true, force: true });
});
const put = (folder: string, name: string, text = name) => {
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, name), text);
};
const codeOf = (work: () => unknown) => {
  try {
    work();
    return 'ok';
  } catch (error) {
    return (error as NodeJS.ErrnoException).code;
  }
};

/** 앞 버전(36486a0) 서버가 사진 폴더에 하는 일 그대로 (plaza/routes.ts·sweep.ts·app.ts) */
const oldServer = {
  opens: (name: string) => fs.existsSync(path.join(old, name)),
  uploads: (name: string) =>
    codeOf(() => {
      fs.mkdirSync(old, { recursive: true });
      fs.writeFileSync(path.join(old, name), 'x');
    }),
  deletes: (name: string) => codeOf(() => fs.rmSync(path.join(old, name), { force: true })),
  sweeps: () => (fs.existsSync(old) ? fs.readdirSync(old) : 'skipped'),
};

describe('앞 버전이 쓰던 사진 폴더 막기', () => {
  it('사진은 옮겨 남기고, 앞 버전은 보지도 올리지도 못한다. 계정 지우기와 청소는 깨지지 않는다', () => {
    put(old, 'a.jpg');
    expect(oldServer.opens('a.jpg')).toBe(true);
    const gated = closeOldPhotoDir(old);
    expect([gated, gated]).toEqual([gatedPhotoDir(old), `${old}-gated`]);
    expect(fs.readFileSync(path.join(gated, 'a.jpg'), 'utf8')).toBe('a.jpg');
    expect(oldServer.opens('a.jpg')).toBe(false);
    expect(oldServer.uploads('b.jpg')).toBe('ENOENT');
    expect(oldServer.deletes('a.jpg')).toBe('ok');
    expect(oldServer.sweeps()).toBe('skipped');
    expect(fs.readdirSync(gated)).toEqual(['a.jpg']);
    expect(fs.readdirSync(dir).sort()).toEqual(['plaza-photos', 'plaza-photos-gated']);
  });

  it('사진이 한 장도 없던 서버도, 여러 번 불러도, 끝에 /가 붙은 설정도 같다', () => {
    for (const configured of [old, `${old}/`, old]) {
      expect(closeOldPhotoDir(configured)).toBe(`${old}-gated`);
      expect(oldServer.uploads('b.jpg')).toBe('ENOENT');
    }
    put(`${old}-gated`, 'kept.jpg');
    closeOldPhotoDir(old);
    expect(fs.readdirSync(`${old}-gated`)).toEqual(['kept.jpg']);
  });

  it('막는 사이 앞 버전이 사진을 받아 폴더가 다시 생겨도 그 사진까지 옮기고 막는다', () => {
    put(old, 'a.jpg');
    const symlink = fs.symlinkSync;
    let races = 2;
    vi.spyOn(fs, 'symlinkSync').mockImplementation((target, file) => {
      if (races-- > 0) put(old, `late-${races}.jpg`);
      symlink(target, file);
    });
    closeOldPhotoDir(old);
    expect(fs.readdirSync(`${old}-gated`).sort()).toEqual(['a.jpg', 'late-0.jpg', 'late-1.jpg']);
    expect(oldServer.uploads('b.jpg')).toBe('ENOENT');
  });

  it('사진 폴더가 다른 곳을 가리키는 링크였으면 그 링크를 옮긴다', () => {
    const elsewhere = path.join(dir, 'disk');
    put(elsewhere, 'a.jpg');
    fs.symlinkSync(elsewhere, old);
    closeOldPhotoDir(old);
    expect(fs.readdirSync(`${old}-gated`)).toEqual(['a.jpg']);
    expect(oldServer.opens('a.jpg')).toBe(false);
  });

  it.skipIf(asRoot)('막지 못하면 넘어가지 않고 던진다 — 배포가 마이그레이션 단계에서 멈춘다', () => {
    put(old, 'a.jpg');
    fs.chmodSync(dir, 0o555);
    expect(() => closeOldPhotoDir(old)).toThrow(/EACCES/);
    // 옮길 폴더가 이미 있어도(전에 막았다가 원래 자리가 다시 생김) 같다
    fs.chmodSync(dir, 0o755);
    put(`${old}-gated`, 'b.jpg');
    fs.chmodSync(dir, 0o555);
    expect(() => closeOldPhotoDir(old)).toThrow(/EACCES/);
  });

  it('원래 자리가 끝없이 다시 생기면 언젠가 멈추고 던진다', () => {
    const symlink = fs.symlinkSync;
    vi.spyOn(fs, 'symlinkSync').mockImplementation((target, file) => {
      put(old, 'late.jpg');
      symlink(target, file);
    });
    expect(() => closeOldPhotoDir(old)).toThrow(/EEXIST/);
  });
});

describe('바뀐 DB의 "확인함"은 믿지 않는다', () => {
  /** 확인한 사진과 확인 전 사진이 하나씩 있는 파일 DB */
  async function reviewed() {
    const file = path.join(dir, 'app.sqlite');
    const photoDir = path.join(dir, 'photos');
    const t = await plazaApp({ file, photoDir });
    const author = await t.person();
    const [seen, waiting] = [await author.upload(), await author.upload()];
    await author.write({ photoIds: [seen, waiting] });
    await t.admin('POST', `/photos/${seen}/approve`);
    const hold = () => holdPhotosOfReplacedDb(t.db, file, photoDir);
    const reviewOf = (id: string) => t.db.select().from(plazaPhotos).where(eq(plazaPhotos.id, id)).get()?.review;
    return { t, file, photoDir, seen, waiting, hold, reviewOf };
  }

  it('처음 보는 DB면 확인 전으로 돌리고 적어 둔다. 그 뒤 확인한 것은 다시 켜도, DB를 비워도 그대로다', async () => {
    const { t, seen, hold, reviewOf } = await reviewed();
    expect(hold()).toBe(1);
    expect(reviewOf(seen)).toBe('pending');
    expect((await t.call(null, 'GET', `/plaza/photos/${seen}`)).status).toBe(404);
    await t.admin('POST', `/photos/${seen}/approve`);
    const origin = () => t.sqlite.prepare("select mark from gone_marks where kind = 'origin'").pluck().all();
    const settled = origin();
    expect(settled).toEqual([expect.stringMatching(/^[0-9a-f]{32}$/)]);
    t.sqlite.exec('VACUUM');
    expect([hold(), hold()]).toEqual([0, 0]);
    expect(origin()).toEqual(settled);
    expect((await t.call(null, 'GET', `/plaza/photos/${seen}`)).raw.equals(JPEG)).toBe(true);
  });

  it('같은 자리에 다른 DB 파일을 놓으면(옛 복원 스크립트) 다시 확인 전이 된다', async () => {
    const { t, file, photoDir, seen, waiting, hold } = await reviewed();
    hold();
    await t.admin('POST', `/photos/${seen}/approve`);
    await t.sqlite.backup(`${file}.copy`);
    t.sqlite.close();
    fs.renameSync(`${file}.copy`, file);

    const back = await plazaApp({ file, photoDir });
    const origin = () => back.sqlite.prepare("select mark from gone_marks where kind = 'origin'").pluck().all();
    const before = origin();
    expect(holdPhotosOfReplacedDb(back.db, file, photoDir)).toBe(1);
    // 그동안 지운 것을 모르는 DB다 — 계보도 새로 시작한다
    expect(origin()).toHaveLength(1);
    expect(origin()).not.toEqual(before);
    expect(back.db.select().from(plazaPhotos).all().map((p) => [p.id, p.review, p.reviewedAt]).sort()).toEqual(
      [[seen, 'pending', null], [waiting, 'pending', null]].sort(),
    );
    expect((await back.admin('GET', '/queue')).json.posts).toHaveLength(1);
  });

  it('적는 값은 restore.sh가 stat으로 적는 값과 같다', async () => {
    const { file, photoDir, hold } = await reviewed();
    hold();
    const format = process.platform === 'darwin' ? ['-f', '%i-%B'] : ['-c', '%i-%W'];
    expect(fs.readFileSync(`${photoDir}.trusted-db`, 'utf8')).toBe(execFileSync('stat', [...format, file], { encoding: 'utf8' }));
  });

  /** 만든 때와 바꾼 때가 이렇게 보이는 파일 시스템. touched: 파일을 건드린 적이 있는지 */
  const seenAs = (file: string, times: (real: { birthtimeNs: bigint; ctimeNs: bigint }, touched: boolean) => object) => {
    const [stat, chmod] = [fs.statSync, fs.chmodSync];
    let touched = false;
    vi.spyOn(fs, 'chmodSync').mockImplementation((target, mode) => {
      touched ||= target === file;
      chmod(target, mode);
    });
    vi.spyOn(fs, 'statSync').mockImplementation(((target: fs.PathLike, options: fs.StatSyncOptions) => {
      const real = stat(target, options) as fs.BigIntStats;
      return target === file ? Object.assign(real, times(real, touched)) : real;
    }) as typeof fs.statSync);
  };

  it('방금 만든 DB라 만든 때와 바꾼 때가 같아도 만든 때를 적는다 — 다음에 켤 때 확인한 사진이 그대로다', async () => {
    const { t, file, photoDir, seen, hold, reviewOf } = await reviewed();
    const mode = fs.statSync(file).mode;
    seenAs(file, (real, touched) => (touched ? {} : { ctimeNs: real.birthtimeNs }));
    hold();
    vi.restoreAllMocks();
    const { ino, birthtimeNs } = fs.statSync(file, { bigint: true });
    expect(fs.readFileSync(`${photoDir}.trusted-db`, 'utf8')).toBe(`${ino}-${birthtimeNs / 1_000_000_000n}\n`);
    expect(fs.statSync(file).mode).toBe(mode);
    await t.admin('POST', `/photos/${seen}/approve`);
    expect(hold()).toBe(0);
    expect(reviewOf(seen)).toBe('approved');
  });

  it('만든 때를 모르는 파일 시스템(늘 바꾼 때를 준다)이면 0으로 적고, 다시 켜도 같은 DB로 본다', async () => {
    const { t, file, photoDir, seen, hold, reviewOf } = await reviewed();
    seenAs(file, (real) => ({ birthtimeNs: real.ctimeNs }));
    hold();
    expect(fs.readFileSync(`${photoDir}.trusted-db`, 'utf8')).toBe(`${fs.statSync(file).ino}-0\n`);
    await t.admin('POST', `/photos/${seen}/approve`);
    expect(hold()).toBe(0);
    expect(reviewOf(seen)).toBe('approved');
  });

  it('restore.sh가 바꾸기 직전에 두 DB를 함께 적어 두면 어느 쪽이 놓여 있어도 믿고, 다른 파일이면 믿지 않는다', async () => {
    const { t, photoDir, seen, hold, reviewOf } = await reviewed();
    hold();
    await t.admin('POST', `/photos/${seen}/approve`);
    const trusted = `${photoDir}.trusted-db`;
    const mine = fs.readFileSync(trusted, 'utf8');
    for (const both of [`${mine}1-2\n`, `1-2\n${mine}`]) {
      fs.writeFileSync(trusted, both);
      expect(hold()).toBe(0);
    }
    expect(reviewOf(seen)).toBe('approved');
    fs.writeFileSync(trusted, `1-2\n${mine.trim()}3\n`);
    expect(hold()).toBe(1);
  });

  it('적은 파일을 읽거나 쓰지 못해도 서버를 세우지 않고, 확인 전으로 둔다', async () => {
    const { photoDir, seen, hold, reviewOf } = await reviewed();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fs.mkdirSync(`${photoDir}.trusted-db`);
    expect(hold()).toBe(1);
    expect(reviewOf(seen)).toBe('pending');
  });
});

describe('진짜 프로세스로', () => {
  const envFor = (photos: string) => ({
    PATH: process.env.PATH,
    NODE_ENV: 'test',
    DOTENV_CONFIG_PATH: path.join(dir, 'no.env'), // server/.env(실제 키)를 읽지 않게
    DATABASE_URL: `file:${path.join(dir, 'app.sqlite')}`,
    PLAZA_PHOTO_DIR: photos,
    AVATAR_DIR: path.join(dir, 'avatars'),
    AVATAR_SELFIE: 'off',
    LLM_PROVIDER: 'mock',
    JWT_SECRET: 'test-secret-1234',
  });

  it('배포의 마이그레이션 단계만 돌아도 앞 버전의 자리가 막히고, 막지 못하면 실패로 끝난다', () => {
    const migrate = (photos: string) =>
      spawnSync(process.execPath, ['--import', 'tsx', 'src/db/migrate.ts'], { cwd: SERVER_DIR, env: envFor(photos) }).status;
    put(old, 'a.jpg');
    expect(migrate(old)).toBe(0);
    expect([oldServer.opens('a.jpg'), oldServer.uploads('b.jpg')]).toEqual([false, 'ENOENT']);
    expect(fs.readdirSync(`${old}-gated`)).toEqual(['a.jpg']);
    put(dir, 'file');
    expect(migrate(path.join(dir, 'file', 'photos'))).not.toBe(0);
  }, 30_000);

  it('서버는 요청을 받기 전에 바뀐 DB의 확인을 거둔다. 그 뒤 확인한 사진은 다시 켜도 보인다', async () => {
    const t = await plazaApp({ file: path.join(dir, 'app.sqlite'), photoDir: old });
    const author = await t.person();
    const photo = await author.upload();
    await author.write({ photoIds: [photo] });
    const approve = () => t.db.update(plazaPhotos).set({ review: 'approved' }).where(eq(plazaPhotos.id, photo)).run();
    approve();

    /** 서버를 켜서 첫 답을 받고 끈다 */
    const firstAnswer = async () => {
      const spare = createServer().listen(0, '127.0.0.1');
      await once(spare, 'listening');
      const { port } = spare.address() as AddressInfo;
      await new Promise((resolve) => spare.close(resolve));
      const server = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
        cwd: SERVER_DIR,
        stdio: 'ignore',
        env: { ...envFor(old), HOST: '127.0.0.1', PORT: String(port) },
      });
      try {
        return await vi.waitFor(async () => (await fetch(`http://127.0.0.1:${port}/plaza/photos/${photo}`)).status, { timeout: 20_000, interval: 20 });
      } finally {
        server.kill('SIGTERM'); // 이 시험이 띄운 그 프로세스 하나
        await once(server, 'exit');
      }
    };
    expect(await firstAnswer()).toBe(404);
    expect(oldServer.opens(`${photo}.jpg`)).toBe(false);
    approve();
    expect(await firstAnswer()).toBe(200);
    t.sqlite.close();
  }, 60_000);
});

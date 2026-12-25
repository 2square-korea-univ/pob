import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { expo } from '../../app.json';
import { appLinksOf } from '../src/appLinks';
import { createSite, loadWebBuild } from '../src/web';

/** 운영 한 주소 (src/web.ts): expo export 모양의 폴더 + 가짜 API로 주소마다 무엇이 나가는지 본다 */

const files: Record<string, string> = {
  'index.html': '<html>today</html>',
  'plan.html': '<html>plan</html>',
  'plaza.html': '<html>plaza</html>',
  'plaza/write.html': '<html>write</html>',
  'plaza/[id].html': '<html>plaza post</html>',
  'adventure/[id].html': '<html>adventure</html>',
  '(tabs)/plan.html': '<html>group copy</html>',
  '_sitemap.html': '<html>sitemap</html>',
  '+not-found.html': '<html>not found</html>',
  '_expo/static/js/web/entry-abc123.js': 'console.log("app")'.repeat(200),
  'assets/assets/images/xp.935ea.png': 'png',
  'manifest.webmanifest': '{"name":"하루던전"}',
  'version.json': '{"commit":"aaaa"}',
};

let dir: string;
let seen: { method: string; path: string; body: string; forwarded: string | null }[];
let site: ReturnType<typeof createSite>;

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-web-'));
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), body);
  }
  fs.writeFileSync(path.join(os.tmpdir(), 'haru-web-secret.txt'), 'secret');
  const api = new Hono();
  api.all('*', async (c) => {
    seen.push({ method: c.req.method, path: c.req.path, body: await c.req.text(), forwarded: c.req.header('x-forwarded-for') ?? null });
    return c.json({ ok: true, path: c.req.path });
  });
  fs.writeFileSync(path.join(dir, '..', 'haru-deploy-status.json'), '{"live":{"commit":"aaaa"}}');
  site = createSite(api, loadWebBuild(dir), path.join(dir, '..', 'haru-deploy-status.json'));
});

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('초대 링크로 앱 열기', () => {
  const apple = '/.well-known/apple-app-site-association';
  const android = '/.well-known/assetlinks.json';
  const print = (byte: string) => Array(32).fill(byte).join(':');
  const ask = async (url: string, team?: string, sha256s?: string) => {
    const res = await createSite(new Hono(), loadWebBuild(dir), undefined, appLinksOf(team, sha256s)).request(url);
    expect(res.headers.get('cache-control')).toBe('no-store');
    return res;
  };

  it.each([undefined, '', '아직', 'ab12cd34ef', print('zz')])('값이 없거나 꼴이 틀리면 404 (%s)', async (value) => {
    expect((await ask(apple, value, value)).status).toBe(404);
    expect((await ask(android, value, value)).status).toBe(404);
  });

  it('설정 없이 만든 주소도 404', async () => {
    const plain = createSite(new Hono(), loadWebBuild(dir));
    expect((await plain.request(apple)).status).toBe(404);
    expect((await plain.request(android)).status).toBe(404);
  });

  it('iOS는 이 앱에 초대 주소만 맡긴다', async () => {
    const res = await ask(apple, ' AB12CD34EF ');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toEqual({
      applinks: { details: [{ appIDs: [`AB12CD34EF.${expo.ios.bundleIdentifier}`], components: [{ '/': '/i/*' }] }] },
    });
  });

  it('Android는 서명 지문과 패키지를 묶고, 꼴이 틀린 지문은 뺀다', async () => {
    const res = await ask(android, undefined, `${print('ab')}, 틀린값,${print('0C')}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toEqual([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: expo.android.package,
          sha256_cert_fingerprints: [print('AB'), print('0C')],
        },
      },
    ]);
  });

  it('시작 로그가 지문 수와 버린 값을 알린다', () => {
    expect(appLinksOf(undefined, undefined).summary).toBe('iOS 꺼짐, Android 꺼짐');
    expect(appLinksOf('AB12CD34EF', [print('ab'), print('cd'), print('0f')].join(',')).summary).toBe('iOS 켜짐, Android 켜짐 (지문 3개)');
    expect(appLinksOf('ab12', `${print('ab')},AB:CD`).summary).toBe(
      'iOS 꺼짐 (APPLE_TEAM_ID 꼴이 틀림), Android 켜짐 (지문 1개), 꼴이 틀린 지문 1개 버림',
    );
  });

  it('앱 설정이 같은 주소의 초대 경로를 듣는다', () => {
    const [filter] = expo.android.intentFilters;
    expect(filter!.data).toEqual([{ scheme: 'https', host: 'pob.nobaprotocol.com', pathPrefix: '/i/' }]);
    expect(expo.ios.associatedDomains).toEqual(['applinks:pob.nobaprotocol.com']);
  });
});

async function get(url: string, init?: RequestInit) {
  seen = [];
  const res = await site.request(url, init);
  return { res, text: await res.text() };
}

describe('웹 화면', () => {
  it('화면 주소는 그 HTML을 열 때마다 새로 확인하게 낸다', async () => {
    for (const [url, body] of [
      ['/', 'today'],
      ['/plan', 'plan'],
      ['/plan/', 'plan'],
      ['/plaza', 'plaza'],
      ['/plaza/write', 'write'],
      ['/plaza/xyz', 'plaza post'],
      ['/adventure/123?from=today', 'adventure'],
    ]) {
      const { res, text } = await get(url);
      expect(res.status, url).toBe(200);
      expect(text, url).toContain(body);
      expect(res.headers.get('content-type')).toContain('text/html');
      expect(res.headers.get('cache-control')).toBe('no-cache');
    }
  });

  it('해시 붙은 파일은 오래 두고, 나머지 파일은 다시 확인한다', async () => {
    const js = await get('/_expo/static/js/web/entry-abc123.js');
    expect(js.res.headers.get('cache-control')).toContain('immutable');
    expect(js.res.headers.get('content-type')).toContain('javascript');
    const icon = await get('/assets/assets/images/xp.935ea.png');
    expect(icon.res.headers.get('content-type')).toBe('image/png');
    const manifest = await get('/manifest.webmanifest');
    expect(manifest.res.headers.get('content-type')).toContain('application/manifest+json');
    expect(manifest.res.headers.get('cache-control')).toBe('no-cache');
  });

  it('큰 글 파일은 압축해서 보낸다', async () => {
    const { res } = await get('/_expo/static/js/web/entry-abc123.js', { headers: { 'Accept-Encoding': 'gzip' } });
    expect(res.headers.get('content-encoding')).toBe('gzip');
  });

  it('없는 주소·묶음 사본·빌드 밖 파일은 없는 화면(404)', async () => {
    for (const url of ['/nope', '/(tabs)/plan', '/_sitemap', '/plan.html', '/%2e%2e/haru-web-secret.txt', '/..%2fharu-web-secret.txt', '/%E0%A4%A']) {
      const { res, text } = await get(url);
      expect(res.status, url).toBe(404);
      expect(text, url).not.toContain('secret');
    }
  });

  it('보안 머리글을 붙인다', async () => {
    const { res } = await get('/');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN');
  });

  it('version.json은 켤 때 읽은 값을 캐시 없이 낸다', async () => {
    const before = await get('/version.json');
    fs.writeFileSync(path.join(dir, 'version.json'), '{"commit":"bbbb"}');
    const after = await get('/version.json');
    expect(after.text).toBe(before.text);
    expect(after.text).toContain('aaaa');
    expect(after.res.headers.get('cache-control')).toBe('no-store');
  });
});

describe('배포 상태', () => {
  it('/deploy-status.json은 부를 때마다 파일을 새로 읽는다', async () => {
    const file = path.join(dir, '..', 'haru-deploy-status.json');
    expect(JSON.parse((await get('/deploy-status.json')).text)).toEqual({ live: { commit: 'aaaa' } });
    fs.writeFileSync(file, '{"live":{"commit":"bbbb"}}');
    const after = await get('/deploy-status.json');
    expect(JSON.parse(after.text)).toEqual({ live: { commit: 'bbbb' } });
    expect(after.res.headers.get('cache-control')).toBe('no-store');
    fs.rmSync(file);
    expect((await get('/deploy-status.json')).res.status).toBe(404);
  });
});

describe('/api', () => {
  it('앞의 /api를 떼고 API에 넘긴다 — 본문도 그대로', async () => {
    const health = await get('/api/health');
    expect(seen).toEqual([{ method: 'GET', path: '/health', body: '', forwarded: null }]);
    expect(JSON.parse(health.text)).toEqual({ ok: true, path: '/health' });

    const photo = JSON.stringify({ data: 'x'.repeat(100_000) });
    await get('/api/plaza/photos', { method: 'POST', body: photo, headers: { 'Content-Type': 'application/json' } });
    expect(seen[0]).toMatchObject({ method: 'POST', path: '/plaza/photos' });
    expect(seen[0]!.body).toBe(photo);
  });

  it('운영자 API는 프록시를 거친 요청이면 없는 것처럼 404, 맥 안에서 곧장 부르면 넘긴다', async () => {
    for (const header of ['x-forwarded-for', 'cf-connecting-ip', 'tailscale-user-login']) {
      const { res } = await get('/api/admin/plaza/queue', { headers: { [header]: '1.2.3.4' } });
      expect(res.status, header).toBe(404);
      expect(seen, header).toEqual([]);
    }
    const local = await get('/api/admin/plaza/queue');
    expect(local.res.status).toBe(200);
    expect(seen[0]!.path).toBe('/admin/plaza/queue');
  });

  it('API가 아닌 쓰기 요청은 받지 않는다', async () => {
    const { res } = await get('/plan', { method: 'POST' });
    expect(res.status).toBe(405);
  });
});

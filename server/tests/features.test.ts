import { expect, it } from 'vitest';
import { readFeatures } from '../../packages/shared/src/features.js';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db/index.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';

const deps = { db: createDb(':memory:').db, provider: new MockAdventureProvider(), jwtSecret: 'feature-test', corsOrigin: '*', quiet: true };

it('기본은 모두 닫고 초대 링크와 기능별 API는 같은 오류를 돌려준다', async () => {
  const app = createApp(deps);
  const res = await app.request('/features');
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(await res.json()).toEqual({ social: false, party: false, guardian: false });
  for (const path of ['/invites', '/invites/code', '/invites/code/accept', '/friends', '/social', '/party', '/parties/1', '/guardian']) {
    const response = await app.request(path, { method: path.endsWith('accept') || path === '/invites' ? 'POST' : 'GET' });
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: 'feature_disabled' } });
  }
});

it('앱은 명시적인 true만 받고 파티만 열어도 친구와 보호자는 닫힌다', async () => {
  const app = createApp({ ...deps, features: { party: true } });
  expect(await (await app.request('/features')).json()).toEqual({ social: false, party: true, guardian: false });
  expect(readFeatures({ social: 'true', party: true, guardian: 1 })).toEqual({ social: false, party: true, guardian: false });
  expect(readFeatures(null)).toEqual({ social: false, party: false, guardian: false });
});

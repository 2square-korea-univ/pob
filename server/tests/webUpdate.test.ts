import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

import { WEB_UPDATE_HIDDEN_MS, webUpdateScript } from '../../src/utils/webUpdate.js';

/** 웹 새 버전 확인 (src/utils/webUpdate.ts) — 오래 가려졌다가 돌아왔을 때만, 버전이 바뀌었을 때만 새로 연다 */

function browser(versions: (string | null)[]) {
  let now = 1_000_000;
  let visibility = 'visible';
  let listener: (() => void) | null = null;
  const fetched: string[] = [];
  let reloads = 0;
  const context = {
    window: { fetch: true },
    Date: { now: () => now },
    fetch: (url: string) => {
      fetched.push(url);
      const v = versions.shift() ?? null;
      return Promise.resolve({ ok: v !== null, text: () => Promise.resolve(v ?? '') });
    },
    location: { reload: () => reloads++ },
    document: {
      get visibilityState() {
        return visibility;
      },
      addEventListener: (_: string, fn: () => void) => (listener = fn),
    },
  };
  vm.runInNewContext(webUpdateScript(), context);
  const settle = () => new Promise((r) => setTimeout(r, 0));
  return {
    async away(ms: number) {
      visibility = 'hidden';
      listener!();
      now += ms;
      visibility = 'visible';
      listener!();
      await settle();
    },
    settle,
    fetched,
    reloads: () => reloads,
  };
}

describe('웹 새 버전 확인', () => {
  it('오래 다녀왔고 버전이 바뀌었으면 새로 연다', async () => {
    const b = browser(['{"commit":"a"}', '{"commit":"b"}']);
    await b.settle();
    await b.away(WEB_UPDATE_HIDDEN_MS + 1);
    expect(b.reloads()).toBe(1);
    expect(b.fetched).toEqual(['/version.json', '/version.json']);
  });

  it('잠깐 다녀오면 묻지도 않는다 — 쓰던 글이 남게', async () => {
    const b = browser(['{"commit":"a"}', '{"commit":"b"}']);
    await b.settle();
    await b.away(60_000);
    expect(b.reloads()).toBe(0);
    expect(b.fetched).toHaveLength(1);
  });

  it('버전이 같거나 못 읽으면 그대로 둔다', async () => {
    const same = browser(['{"commit":"a"}', '{"commit":"a"}']);
    await same.settle();
    await same.away(WEB_UPDATE_HIDDEN_MS + 1);
    expect(same.reloads()).toBe(0);

    const offline = browser(['{"commit":"a"}', null]);
    await offline.settle();
    await offline.away(WEB_UPDATE_HIDDEN_MS + 1);
    expect(offline.reloads()).toBe(0);
  });

  it('version.json이 없는 곳(개발 서버)에서는 아무것도 하지 않는다', async () => {
    const b = browser([null, '{"commit":"b"}']);
    await b.settle();
    await b.away(WEB_UPDATE_HIDDEN_MS + 1);
    expect(b.reloads()).toBe(0);
    expect(b.fetched).toHaveLength(1);
  });
});

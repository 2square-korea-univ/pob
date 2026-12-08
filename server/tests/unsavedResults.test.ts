import { describe, expect, it } from 'vitest';

import {
  forgetUnsaved,
  rememberUnsaved,
  settleUnsaved,
  UNSAVED_KEY,
  UNSAVED_MAX,
  unsavedFor,
  type KeyValueStore,
  type Serial,
  type SettleOutcome,
} from '../../src/state/unsavedResults.js';

/**
 * 저장 전 기록 (src/state/unsavedResults.ts) — 결과 화면에서 고르지 않고 앱이 꺼져도 다음에 열 때
 * 나만 보기로 저장된다. 앱의 AsyncStorage 자리에 메모리 저장소를 끼운다.
 */

function memoryStore(initial: Record<string, string> = {}): KeyValueStore & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    async getItem(key) {
      return key in data ? data[key] : null;
    },
    async setItem(key, value) {
      data[key] = value;
    },
  };
}

describe('저장 전 기록', () => {
  it('결과가 열린 기록을 적고, 서버가 저장을 받아 주면 지운다', async () => {
    const store = memoryStore();
    await rememberUnsaved(store, 'user-a', 'adv-1');
    await rememberUnsaved(store, 'user-a', 'adv-2');
    expect(await unsavedFor(store, 'user-a')).toEqual(['adv-1', 'adv-2']);

    await forgetUnsaved(store, 'adv-1');
    expect(await unsavedFor(store, 'user-a')).toEqual(['adv-2']);
  });

  it('같은 기록을 두 번 적어도 한 번만 남는다', async () => {
    const store = memoryStore();
    await rememberUnsaved(store, 'user-a', 'adv-1');
    await rememberUnsaved(store, 'user-a', 'adv-1');
    expect(await unsavedFor(store, 'user-a')).toEqual(['adv-1']);
  });

  it('다른 계정의 기록은 보지 않고, 새 계정이 적으면 옛 계정 목록은 버린다', async () => {
    const store = memoryStore();
    await rememberUnsaved(store, 'user-a', 'adv-1');
    expect(await unsavedFor(store, 'user-b')).toEqual([]);

    await rememberUnsaved(store, 'user-b', 'adv-9');
    expect(await unsavedFor(store, 'user-a')).toEqual([]);
    expect(await unsavedFor(store, 'user-b')).toEqual(['adv-9']);
  });

  it(`${UNSAVED_MAX}개를 넘으면 오래된 것부터 버린다`, async () => {
    const store = memoryStore();
    for (let i = 0; i < UNSAVED_MAX + 3; i++) await rememberUnsaved(store, 'user-a', `adv-${i}`);
    const ids = await unsavedFor(store, 'user-a');
    expect(ids).toHaveLength(UNSAVED_MAX);
    expect(ids[0]).toBe('adv-3');
    expect(ids.at(-1)).toBe(`adv-${UNSAVED_MAX + 2}`);
  });

  it('깨진 값은 빈 목록으로 본다', async () => {
    expect(await unsavedFor(memoryStore({ [UNSAVED_KEY]: '{oops' }), 'user-a')).toEqual([]);
    expect(await unsavedFor(memoryStore({ [UNSAVED_KEY]: '{"account":"user-a"}' }), 'user-a')).toEqual([]);
  });

  it('다음에 열 때: 저장한 것·이미 저장된 것은 지우고, 서버에 닿지 못한 것은 남긴다', async () => {
    const store = memoryStore();
    for (const id of ['adv-new', 'adv-old', 'adv-offline']) await rememberUnsaved(store, 'user-a', id);
    const outcomes: Record<string, SettleOutcome> = { 'adv-new': 'saved', 'adv-old': 'done', 'adv-offline': 'unreached' };
    const sent: string[] = [];

    const saved = await settleUnsaved(store, 'user-a', async (id) => {
      sent.push(id);
      return outcomes[id];
    });

    expect(sent).toEqual(['adv-new', 'adv-old', 'adv-offline']);
    expect(saved).toBe(1);
    expect(await unsavedFor(store, 'user-a')).toEqual(['adv-offline']);
  });

  it('느린 저장이 서버를 기다리는 동안에도 새로 열린 결과를 적는다', async () => {
    const store = memoryStore();
    await rememberUnsaved(store, 'user-a', 'adv-old');
    // 앱과 같은 줄: 앞의 일이 끝나야 다음 일
    let chain: Promise<unknown> = Promise.resolve();
    const serial: Serial = (work) => {
      const next = chain.then(work);
      chain = next.catch(() => undefined);
      return next;
    };
    let answer!: () => void;
    const slowServer = new Promise<void>((resolve) => (answer = resolve));

    const settling = settleUnsaved(store, 'user-a', async () => {
      await slowServer;
      return 'saved';
    }, serial);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await serial(() => rememberUnsaved(store, 'user-a', 'adv-new'));
    expect(await unsavedFor(store, 'user-a')).toEqual(['adv-old', 'adv-new']);

    answer();
    expect(await settling).toBe(1);
    expect(await unsavedFor(store, 'user-a')).toEqual(['adv-new']);
  });

  it('다른 계정으로 열면 저장하러 가지 않는다', async () => {
    const store = memoryStore();
    await rememberUnsaved(store, 'user-a', 'adv-1');
    let calls = 0;
    const saved = await settleUnsaved(store, 'user-b', async () => {
      calls += 1;
      return 'saved';
    });
    expect(saved).toBe(0);
    expect(calls).toBe(0);
    expect(await unsavedFor(store, 'user-a')).toEqual(['adv-1']);
  });
});

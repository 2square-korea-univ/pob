import { describe, expect, it, vi } from 'vitest';

import { lateValue } from '../../src/components/wardrobe/lateValue';

const tick = () => new Promise((done) => setTimeout(done));

describe('나중에 받는 값', () => {
  it('여러 번 불러도 한 번만 받고, 보고 있던 곳에 알린다', async () => {
    const bring = vi.fn(async () => 'sprite');
    const late = lateValue(bring);
    const tell = vi.fn();
    late.subscribe(tell);
    expect(bring).not.toHaveBeenCalled();
    late.call();
    late.call();
    await tick();
    late.call();
    expect(bring).toHaveBeenCalledTimes(1);
    expect(tell).toHaveBeenCalledTimes(1);
    expect(late.read()).toEqual({ value: 'sprite', failed: false });
  });

  it('실패하면 다시 부를 때 다시 받고, 받는 동안 실패 표시를 지우지 않는다', async () => {
    let online = false;
    const late = lateValue(async () => {
      if (!online) throw new Error('404');
      return 'sprite';
    });
    const tell = vi.fn();
    late.subscribe(tell);
    late.call();
    await tick();
    expect(late.read()).toEqual({ value: null, failed: true });
    online = true;
    late.call();
    expect(late.read().failed).toBe(true);
    await tick();
    expect(late.read()).toEqual({ value: 'sprite', failed: false });
    expect(tell).toHaveBeenCalledTimes(2);
  });

  it('값이 그대로면 같은 객체를 준다 (useSyncExternalStore가 끝없이 다시 그리지 않게)', () => {
    const late = lateValue(async () => 1);
    expect(late.read()).toBe(late.read());
  });
});

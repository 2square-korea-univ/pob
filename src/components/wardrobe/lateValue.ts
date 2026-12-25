/** 나중에 받아 여럿이 나눠 쓰는 값. 받지 못하면 다음에 부를 때 다시 받고, 뒤늦게 받아도 보고 있던 곳이 모두 안다 */
export interface Late<T> {
  value: T | null;
  /** 마지막으로 받으려다 실패했다. 다시 받는 동안에도 그대로라 보이던 그림이 비지 않는다 */
  failed: boolean;
}

export function lateValue<T>(bring: () => Promise<T>) {
  let now: Late<T> = { value: null, failed: false };
  let coming = false;
  const watchers = new Set<() => void>();
  const settle = (next: Late<T>) => {
    coming = false;
    now = next;
    watchers.forEach((tell) => tell());
  };
  return {
    read: () => now,
    subscribe(tell: () => void) {
      watchers.add(tell);
      return () => { watchers.delete(tell); };
    },
    /** 이미 받았거나 받는 중이면 아무것도 하지 않는다 */
    call() {
      if (coming || now.value) return;
      coming = true;
      bring().then((value) => settle({ value, failed: false }), () => settle({ value: null, failed: true }));
    },
  };
}

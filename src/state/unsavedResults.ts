/**
 * 아직 저장되지 않은 서버 기록 — 결과 화면에서 고르지 않고 앱이 꺼지거나(밀어서 종료·iOS가 정리) 웹을 새로고침해도
 * 기록을 잃지 않게 한다 (PRODUCT_SPEC: 고르지 않고 떠나면 나만 보기로 저장).
 *
 * 서버는 기록을 만들 때 퀘스트 달성을 적고, 보상(경험치·별가루·전리품·의뢰 보수)은 저장할 때 준다(GAME_SYSTEM 12·19절).
 * 그래서 저장 전에 앱이 꺼지면 의뢰는 "완수"인데 보수와 기록이 사라졌다. 결과가 열리면 그 id를 기기에 적어 두고,
 * 서버가 저장·공유를 받아 준 뒤에 지운다. 다음에 앱이 서버에 닿으면 남은 id를 나만 보기로 저장한다
 * (서버 save는 한 번만 보상하므로 다시 보내도 안전하다).
 *
 * 계정 꼬리표를 붙인다 — 다른 계정의 기록을 저장하러 가지 않는다 (튜토리얼·계획 대기열과 같은 원칙).
 * RN에 기대지 않는 순수 모듈이라 서버 테스트(server/tests/unsavedResults.test.ts)가 저장소를 바꿔 끼워 본다.
 */

export const UNSAVED_KEY = 'haru.result.unsaved';

/** 기기에 쌓아 둘 수 있는 개수 — 넘치면 오래된 것부터 버린다 */
export const UNSAVED_MAX = 10;

export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

interface Stored {
  account: string;
  ids: string[];
}

function parse(raw: string | null): Stored | null {
  try {
    const value = raw ? (JSON.parse(raw) as Partial<Stored>) : null;
    if (!value || typeof value.account !== 'string' || !Array.isArray(value.ids)) return null;
    return { account: value.account, ids: value.ids.filter((id): id is string => typeof id === 'string') };
  } catch {
    return null;
  }
}

/** 이 계정의 기록 하나를 "아직 저장 전"으로 적는다. 다른 계정의 목록은 덮어쓴다 (그 계정 토큰은 이미 없다) */
export async function rememberUnsaved(store: KeyValueStore, account: string, id: string): Promise<void> {
  const current = parse(await store.getItem(UNSAVED_KEY));
  const ids = current?.account === account ? current.ids.filter((x) => x !== id) : [];
  ids.push(id);
  await store.setItem(UNSAVED_KEY, JSON.stringify({ account, ids: ids.slice(-UNSAVED_MAX) } satisfies Stored));
}

/** 서버가 저장·공유를 받아 줬다 — 목록에서 뺀다 */
export async function forgetUnsaved(store: KeyValueStore, id: string): Promise<void> {
  const current = parse(await store.getItem(UNSAVED_KEY));
  if (!current || !current.ids.includes(id)) return;
  await store.setItem(UNSAVED_KEY, JSON.stringify({ ...current, ids: current.ids.filter((x) => x !== id) }));
}

/** 이 계정의 저장 전 기록 (오래된 것부터). 다른 계정 것이면 빈 목록 */
export async function unsavedFor(store: KeyValueStore, account: string): Promise<string[]> {
  const current = parse(await store.getItem(UNSAVED_KEY));
  return current?.account === account ? current.ids : [];
}

/**
 * save 한 번의 결과: 'saved' 이번에 저장해 보상이 들어감, 'done' 이미 저장됐거나 서버에 없음(다시 보내도 소용없음),
 * 'unreached' 서버에 닿지 못함(남겨 두고 다음에 다시)
 */
export type SettleOutcome = 'saved' | 'done' | 'unreached';

/** 목록 읽고 쓰기를 한 줄로 세우는 함수 — 적기·지우기가 서로의 읽기와 쓰기 사이에 끼지 않게 */
export type Serial = <T>(work: () => Promise<T>) => Promise<T>;

/**
 * 남은 기록을 차례로 나만 보기로 저장한다. 이번에 새로 저장한 수를 돌려준다.
 * 목록 읽기·지우기만 serial 줄에 세우고 서버 요청은 줄 밖에서 한다 — 느린 저장이 그사이 새로 열린 결과를
 * 적는 일을 막으면, 그 결과에서 앱이 꺼질 때 또 기록을 잃는다.
 */
export async function settleUnsaved(
  store: KeyValueStore,
  account: string,
  save: (id: string) => Promise<SettleOutcome>,
  serial: Serial = (work) => work(),
): Promise<number> {
  let saved = 0;
  for (const id of await serial(() => unsavedFor(store, account))) {
    const outcome = await save(id);
    if (outcome === 'unreached') continue;
    if (outcome === 'saved') saved += 1;
    await serial(() => forgetUnsaved(store, id));
  }
  return saved;
}

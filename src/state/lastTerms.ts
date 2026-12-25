import { readNewTerms, type NewTerms } from '../../packages/shared/src/newTerms';
import type { KeyValueStore } from './unsavedResults';

/**
 * 서버에게 마지막으로 들은 시행일과 시행 여부 — 시행된 뒤에 오프라인으로 켜도 바뀐 약관을 보이게 적어 둔다.
 * 켜졌는지는 언제나 서버의 답이다. React Native에 기대지 않는다 (서버 시험이 읽는다)
 */
export const LAST_TERMS_KEY = 'haru.terms.last';

export async function readLastTerms(store: KeyValueStore): Promise<NewTerms> {
  const raw = await store.getItem(LAST_TERMS_KEY).catch(() => null);
  try {
    return readNewTerms({ newTerms: raw ? JSON.parse(raw) : null });
  } catch {
    return readNewTerms(null);
  }
}

export async function saveLastTerms(store: KeyValueStore, terms: NewTerms): Promise<void> {
  await store.setItem(LAST_TERMS_KEY, JSON.stringify(terms)).catch(() => {});
}

/**
 * 시행됐을 수 있는 때인지 — 그럴 때만 첫 화면을 정하기 전에 서버의 답을 기다린다. 기기 시계는 이 어림에만 쓰고,
 * 틀릴 수 있어 하루 앞부터 묻는다. 늦은 시계로 묻지 않고 지나가도 앱이 켜진 뒤 서버가 알려 준다 (_layout.tsx TermsWatch)
 */
export function mayBeInForce(terms: NewTerms, now: number): boolean {
  return terms.inForce || now >= Date.parse(`${terms.day}T00:00:00+09:00`) - 86_400_000;
}

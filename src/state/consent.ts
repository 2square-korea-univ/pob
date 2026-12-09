import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * 첫 실행 나이 확인 (2026-12-10). 보호자 동의 절차가 생기기 전까지 만 MIN_AGE세 미만은 받지 않는다.
 * 확인 전에는 계정을 만들지 않는다 — AppStateProvider(익명 가입)가 확인 뒤에야 뜬다 (src/app/_layout.tsx).
 *
 * 기기(웹은 localStorage)에 CONSENT_KEY로 { minAge, at }을 적는다. 나이 기준을 올리면 낮은 기준으로
 * 확인한 기기는 다시 묻는다. 자동 테스트(브라우저)는 이 값을 미리 넣어 확인 화면을 건너뛴다.
 */
export const MIN_AGE = 14;
export const CONSENT_KEY = 'haru.consent';

/** 기기 저장소가 응답하지 않아도 첫 화면을 이보다 오래 붙잡지 않는다 (그러면 다시 묻는다) */
const READ_LIMIT_MS = 800;

interface StoredConsent {
  minAge: number;
  at: string;
}

function parse(value: string | null): StoredConsent | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (parsed && typeof parsed === 'object' && typeof (parsed as StoredConsent).minAge === 'number') {
      return parsed as StoredConsent;
    }
  } catch {
    // 깨진 값은 확인하지 않은 것으로 본다
  }
  return null;
}

/** 이 기기에서 지금 나이 기준으로 확인했는지 */
export async function readAgeConfirmed(): Promise<boolean> {
  const read = AsyncStorage.getItem(CONSENT_KEY).then(
    (value) => (parse(value)?.minAge ?? 0) >= MIN_AGE,
    () => false,
  );
  const limit = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), READ_LIMIT_MS));
  return Promise.race([read, limit]);
}

export function saveAgeConfirmed(): void {
  const stored: StoredConsent = { minAge: MIN_AGE, at: new Date().toISOString() };
  AsyncStorage.setItem(CONSENT_KEY, JSON.stringify(stored)).catch(() => {});
}

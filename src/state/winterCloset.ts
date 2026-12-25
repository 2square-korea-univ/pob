import { isLook, type WinterLook } from '../components/wardrobe/winter';

export const CLOSET_KEY = 'haru.wardrobe.winter';

export function closetScope(account: string | null, theme: string, avatar: string | null) {
  return JSON.stringify([account, theme, avatar]);
}

export type Closet = Record<string, WinterLook>;

export function readCloset(raw: string | null): Closet {
  try {
    const saved = raw && JSON.parse(raw);
    if (saved?.version !== 1 || !saved.looks || typeof saved.looks !== 'object') return {};
    const looks: Closet = {};
    for (const [key, look] of Object.entries(saved.looks)) {
      if (key.startsWith('[') && isLook(look)) looks[key] = { skin: look.skin, scarf: look.scarf, cape: look.cape };
    }
    return looks;
  } catch {
    return {};
  }
}

type Storage = { setItem: (key: string, value: string) => Promise<void> };

export const saveCloset = (storage: Storage, looks: Closet) => storage.setItem(CLOSET_KEY, JSON.stringify({ version: 1, looks }));

const GUEST = '[null,';

/** 계정이 생기기 전에 고른 옷은 처음 이어진 계정이 받는다. 못 보낸 기록과 같은 규칙이다. 받을 것이 없으면 그대로 돌려준다 */
export function adoptLooks(closet: Closet, account: string): Closet {
  const guests = Object.keys(closet).filter((scope) => scope.startsWith(GUEST));
  if (guests.length === 0) return closet;
  const looks = { ...closet };
  for (const scope of guests) {
    const mine = `[${JSON.stringify(account)},${scope.slice(GUEST.length)}`;
    looks[mine] ??= closet[scope];
    delete looks[scope];
  }
  return looks;
}

export async function saveLook(
  storage: Storage,
  current: Closet,
  scope: string,
  look: WinterLook | null,
): Promise<Closet> {
  const looks = { ...current };
  if (look) looks[scope] = look;
  else delete looks[scope];
  await saveCloset(storage, looks);
  return looks;
}

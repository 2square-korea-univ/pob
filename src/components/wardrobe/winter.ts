export type Variant = 0 | 1;
export type SkinId = `F${Variant}J${Variant}H${Variant}`;
export type Accessory = Variant | 'match' | null;

export interface WinterLook {
  skin: SkinId;
  scarf: Accessory;
  cape: Variant | null;
}

export const FIRST_LOOK: WinterLook = { skin: 'F0J0H0', scarf: 'match', cape: null };

export function skinOf(face: Variant, jacket: Variant, hat: Variant): SkinId {
  return `F${face}J${jacket}H${hat}`;
}

export function pieces(skin: SkinId) {
  return {
    face: skin[1] === '1' ? 1 : 0,
    jacket: skin[3] === '1' ? 1 : 0,
    hat: skin[5] === '1' ? 1 : 0,
  } as const;
}

export type Change = Partial<ReturnType<typeof pieces> & Pick<WinterLook, 'scarf' | 'cape'>>;

export function changeLook(current: WinterLook, change: Change): WinterLook {
  const { face, jacket, hat, scarf, cape } = { ...current, ...pieces(current.skin), ...change };
  return { skin: skinOf(face, jacket, hat), scarf, cape };
}

function accessory(value: unknown): value is Accessory {
  return value === 0 || value === 1 || value === null || value === 'match';
}

export function isLook(value: unknown): value is WinterLook {
  if (!value || typeof value !== 'object') return false;
  const { skin, scarf, cape } = value as Partial<WinterLook>;
  return typeof skin === 'string' && /^F[01]J[01]H[01]$/.test(skin) &&
    accessory(scarf) && (cape === null || cape === 0 || cape === 1);
}

export function sameLook(a: WinterLook | null, b: WinterLook | null) {
  return a?.skin === b?.skin && a?.scarf === b?.scarf && a?.cape === b?.cape;
}

export function lookName(look: WinterLook) {
  const { face, jacket, hat } = pieces(look.skin);
  return [
    face ? '별핀 친구' : '윤슬',
    jacket ? '빨간 더플코트' : '파란 재킷',
    hat ? '모자' : null,
    look.scarf !== null ? '목도리' : null,
    look.cape !== null ? '망토' : null,
  ].filter(Boolean).join(', ');
}

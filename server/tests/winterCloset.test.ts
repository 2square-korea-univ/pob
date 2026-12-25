import { describe, expect, it } from 'vitest';

import { changeLook, FIRST_LOOK, isLook, pieces, skinOf, type Change, type WinterLook } from '../../src/components/wardrobe/winter';
import { ACCOUNT_LOCAL_KEYS } from '../../src/state/localKeys';
import { adoptLooks, CLOSET_KEY, closetScope, readCloset, saveLook } from '../../src/state/winterCloset';
import { COAT_PROMPT, SHEET_PROMPT } from '../src/avatar/imageClient';

describe('기기에만 저장하는 겨울옷', () => {
  const a = closetScope('a', 'normal', 'old-avatar');
  const b = closetScope('b', 'normal', null);
  const look: WinterLook = { skin: 'F1J1H1', scarf: 0, cape: 1 };

  it('기존 8개 식별자 왕복과 빠른 교체', () => {
    const ids = new Set<string>();
    for (let i = 0; i < 128; i++) {
      const id = skinOf(i & 4 ? 1 : 0, i & 2 ? 1 : 0, i & 1 ? 1 : 0);
      const { face, jacket, hat } = pieces(id);
      expect(skinOf(face, jacket, hat)).toBe(id);
      ids.add(id);
    }
    expect(ids.size).toBe(8);
    const changes: Change[] = [
      { face: 1 }, { hat: 1 }, { jacket: 1 }, { scarf: null }, { cape: 0 }, { cape: 1 }, { scarf: 0 },
    ];
    expect(changes.reduce(changeLook, FIRST_LOOK)).toEqual(look);
    expect(FIRST_LOOK).toEqual({ skin: 'F0J0H0', scarf: 'match', cape: null });
  });

  it('계정, 오프라인 손님, 테마, 원래 캐릭터를 분리하고 복귀해도 다른 계정과 셀카 캐시 보존', async () => {
    const store = new Map([['haru.avatar.current', 'untouched']]);
    const storage = { async setItem(key: string, value: string) { store.set(key, value); } };
    const load = () => readCloset(store.get(CLOSET_KEY) ?? null);
    const before = load();
    await saveLook(storage, before, a, look);
    expect(before).toEqual({});
    expect(load()[a]).toEqual(look);
    for (const other of [
      b, closetScope(null, 'normal', null), closetScope('a', 'hunter', 'old-avatar'), closetScope('a', 'normal', 'new-avatar'),
    ]) expect(load()[other]).toBeUndefined();
    await saveLook(storage, load(), b, FIRST_LOOK);
    expect(load()[a]).toEqual(look);
    await saveLook(storage, load(), a, null);
    expect(load()).toEqual({ [b]: FIRST_LOOK });
    expect(store.get('haru.avatar.current')).toBe('untouched');
    expect(ACCOUNT_LOCAL_KEYS).toContain(CLOSET_KEY);
  });

  it('계정이 생기기 전에 고른 옷은 처음 이어진 계정이 한 번만 받는다', () => {
    const guest = closetScope(null, 'normal', null);
    const guestHunter = closetScope(null, 'hunter', null);
    const theirs = { [a]: FIRST_LOOK };
    expect(adoptLooks(theirs, 'b')).toBe(theirs);
    const adopted = adoptLooks({ ...theirs, [guest]: look, [guestHunter]: FIRST_LOOK }, 'b');
    expect(adopted).toEqual({ ...theirs, [b]: look, [closetScope('b', 'hunter', null)]: FIRST_LOOK });
    expect(adoptLooks({ [guest]: look, [b]: FIRST_LOOK }, 'b')).toEqual({ [b]: FIRST_LOOK });
  });

  it('저장 실패, 손상된 저장값과 모르는 판은 기존 그림으로', async () => {
    const current = { [a]: look };
    const storage = { async setItem() { throw new Error('quota'); } };
    await expect(saveLook(storage, current, a, FIRST_LOOK)).rejects.toThrow('quota');
    expect(current[a]).toEqual(look);
    for (const raw of [null, '{', 'null', '{"version":2,"looks":{}}']) expect(readCloset(raw)).toEqual({});
    for (const broken of [null, {}, { ...look, skin: 'F0J4H0' }, { ...look, cape: 3 }, { ...look, scarf: false }]) {
      expect(isLook(broken)).toBe(false);
      expect(readCloset(JSON.stringify({ version: 1, looks: { [a]: broken, [b]: look } }))).toEqual({ [b]: look });
    }
  });

  it('셀카와 선물 코트 모두 턱과 손목을 보호하도록 요청', () => {
    for (const prompt of [SHEET_PROMPT, COAT_PROMPT]) {
      expect(prompt).toContain('eyes, mouth and chin clear');
      expect(prompt).toContain('shoulders and wrists without gaps');
    }
  });
});

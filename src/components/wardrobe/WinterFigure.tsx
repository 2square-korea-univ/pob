import { useIsFocused } from 'expo-router';
import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState, View } from 'react-native';

import { lateValue } from './lateValue';
import type { Dressing, WinterSpriteProps } from './WinterSprite';

/**
 * 겨울옷 몸의 자료(1MB)와 조각 목록은 입었거나 옷장을 연 사람만 받는다. 웹에서는 첫 화면 묶음과 따로 받는 파일이 되고,
 * iOS와 Android에서는 처음 부를 때 읽는다.
 *
 * 앱에서 `import()`는 여기 한 곳뿐이어야 한다. 겨울옷을 나눠 받는 곳이 둘이 되면 번들러가 둘이 같이 쓰는 자료를
 * 공통 파일로 묶어 모두의 첫 화면에 다시 싣는다 (server/tests/winterLoading.test.ts가 센다).
 */
const sprite = lateValue(async () => (await import('./WinterSprite')).WinterSprite);

/** 저장된 옷이 있거나 옷장을 열면 미리 부른다 */
export const callWinterSprite = sprite.call;

/** 옷이 이보다 늦으면 원래 모습을 대신 세운다. 더 빨리 오면 비워 두는 편이 덜 깜박인다 */
const STAND_IN_MS = 600;

/** slow: 입던 옷 그대로 새 옷을 받고 있다. standIn: 첫 옷을 받는 동안 원래 모습이 서 있다. failed: 받지 못해 원래 모습이다 */
export type Trouble = 'slow' | 'standIn' | 'failed' | null;

/** 이 화면이 앞에 있고 앱도 앞에 있는지 */
function useAwake() {
  const focused = useIsFocused();
  const [active, setActive] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setActive(state === 'active'));
    return () => sub.remove();
  }, []);
  return focused && active;
}

interface Props extends Omit<WinterSpriteProps, 'standIn' | 'onDressing'> {
  onTrouble?: (trouble: Trouble) => void;
}

/** `WinterSprite`를 쓰는 자리. 옷이 늦거나 받지 못하면 원래 그림(fallback)이고, 화면으로 돌아오거나 옷을 바꾸면 다시 받는다 */
export function WinterFigure({ onTrouble, paused, ...props }: Props) {
  const { look, size, pose, onRest, fallback } = props;
  const { value: Sprite, failed: missing } = useSyncExternalStore(sprite.subscribe, sprite.read, sprite.read);
  const [dressing, setDressing] = useState<Dressing>('coming');
  const [late, setLate] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const state = Sprite ? dressing : missing ? 'failed' : 'coming';

  // 원래 모습이 한 번 서면 옷이 다 올 때까지 서 있는다. 다시 받을 때마다 비우면 보이던 캐릭터가 사라졌다 나타난다
  if (state === 'failed' && !late) setLate(true);
  if (state === 'on' && late) setLate(false);
  useEffect(() => {
    if (late || state === 'on') return;
    const timer = setTimeout(() => setLate(true), STAND_IN_MS);
    return () => clearTimeout(timer);
  }, [late, state]);

  const awake = useAwake();
  const [before, setBefore] = useState({ awake, look });
  if (awake !== before.awake || look !== before.look) {
    setBefore({ awake, look });
    if (awake && Sprite && dressing === 'failed') {
      setDressing('coming');
      setAttempt((n) => n + 1);
    }
  }
  useEffect(() => { if (awake) sprite.call(); }, [awake, look]);

  const trouble: Trouble = state === 'failed' ? 'failed'
    : state === 'on' || !late ? null
    : state === 'changing' ? 'slow' : 'standIn';
  useEffect(() => { onTrouble?.(trouble); }, [trouble, onTrouble]);
  // 원래 그림은 자세를 잡지 못한다. 부른 자세를 바로 돌려놓아야 단추가 눌린 채로 남지 않는다
  useEffect(() => { if (state === 'failed' && pose !== 'base') onRest?.('base'); }, [state, pose, onRest]);

  return (
    <View style={{ width: size, height: size }}>
      {Sprite ? (
        <Sprite key={attempt} {...props} paused={paused || !awake} standIn={trouble === 'standIn'} onDressing={setDressing} />
      ) : trouble ? fallback : null}
    </View>
  );
}

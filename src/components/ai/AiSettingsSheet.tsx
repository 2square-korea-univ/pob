/**
 * "AI로 보내기" 설정 — 쓴 글과 셀카를 따로 켜고 끈다 (docs/PRIVACY_AND_SAFETY.md 11절).
 * 끄면 되묻지 않고 바로 끈다. 켜려면 같은 시트 안에서 묻는 글을 읽고 동의를 눌러야 한다.
 * 켜짐은 서버가 저장한 것만 보인다. 끈 것은 저장되기 전에도 꺼짐이고, 저장하지 못했으면 그렇다고 알린다.
 * 서버에 닿지 못하면 기기에 적힌 답을 보인다 — 켤 수는 없고 끌 수는 있다.
 */
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, Pressable, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { Text } from '@/components/common/ScaledText';
import { FButton, FCard } from '@/components/f';
import { spacePicks } from '@/components/legal/AgeChoices';
import { useAiConsent } from '@/state/AiConsent';
import { afterSettingsAgree, AI_CONSENT_UI, isPaused, settingsTap, type ConsentNote } from '@/state/aiConsentFlow';
import type { KnownConsent } from '@/state/aiConsentKeeper';
import { fLayout, fMotion, fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { AI_CONSENT, AI_CONSENT_SCOPES, type AiConsentScope, type AiConsentState } from '../../../packages/shared/src';

import { AiNote, AiSheetHead, ConsentNotice, KEEP_WORDS } from './ConsentNotice';
import { AiSheet, useCloseOnLeave } from './ConsentSheet';
import { MoreScroll } from './MoreScroll';
import { usePolicyReading } from './PolicyReader';

export function AiSettingsSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const { view, unsaved, agree, refuse, refresh, reload, onDevice } = useAiConsent();
  useCloseOnLeave(visible, onClose);
  const reading = usePolicyReading();
  /** 켜기 전에 묻는 중인 것. null이면 스위치 둘 */
  const [asking, setAsking] = useState<AiConsentScope | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<ConsentNote | null>(null);
  /** 서버 값을 받지 못했다 (받는 중이면 false) */
  const [unloaded, setUnloaded] = useState(false);
  /** 그때 대신 보일 기기의 답 */
  const [device, setDevice] = useState<KnownConsent | null>(null);
  const shown = view ?? device?.view;
  const pending = view ? unsaved : (device?.unsaved ?? []);
  // 다시 열면 스위치부터. 닫을 때 되돌리면 내려가는 동안 글이 바뀌어 보인다
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setAsking(null);
      setNote(null);
      reading.reset();
    }
  }

  // 열 때마다 새로 받는다 — 다른 기기에서 바꿨을 수 있다
  useEffect(() => {
    if (!visible) return;
    let live = true;
    void refresh().then(async (got) => {
      const kept = got ? null : await onDevice();
      if (!live) return;
      setDevice(kept);
      setUnloaded(got === null);
    });
    return () => {
      live = false;
    };
  }, [visible, refresh, onDevice]);

  /** 한 단계 뒤로: 처리방침 → 묻는 글 → 스위치 */
  const back = () => {
    if (reading.pages.length > 0) {
      reading.back();
      return;
    }
    setAsking(null);
    setNote(null);
  };

  const turnOff = async (scope: AiConsentScope) => {
    setBusy(true);
    await refuse(scope);
    if (!view) setDevice(await onDevice());
    setBusy(false);
  };

  const tap = (scope: AiConsentScope, state: AiConsentState) => {
    const next = settingsTap(state);
    if (busy || next === 'none') return;
    if (next === 'ask') setAsking(scope);
    else void turnOff(scope);
  };

  const answer = async (scope: AiConsentScope, granted: boolean) => {
    setNote(null);
    if (!granted) {
      setAsking(null);
      await turnOff(scope);
      return;
    }
    setBusy(true);
    const next = afterSettingsAgree(await agree(scope));
    setBusy(false);
    if (next === 'list') setAsking(null);
    else setNote(next);
  };

  const retry = async () => {
    setUnloaded(false);
    setUnloaded((await reload()) === null);
  };

  return (
    <AiSheet visible={visible} onClose={onClose} onBack={asking ? back : onClose}>
      {(drag) =>
        asking ? (
          <ConsentNotice
            scope={asking}
            busy={busy}
            note={note}
            onAnswer={(granted) => void answer(asking, granted)}
            onClose={back}
            reading={reading}
            drag={drag}
            settings
          />
        ) : (
          <>
            <AiSheetHead title={AI_CONSENT_UI.settings.title} onClose={onClose} drag={drag} />
            <MoreScroll contentContainerStyle={styles.listContent}>
              {shown ? (
                <FCard style={styles.card}>
                  {AI_CONSENT_SCOPES.map((scope, i) => (
                    <SettingRow
                      key={scope}
                      scope={scope}
                      state={shown[scope]}
                      busy={busy}
                      next={i > 0}
                      onPress={() => tap(scope, shown[scope])}
                    />
                  ))}
                </FCard>
              ) : unloaded ? null : (
                <ActivityIndicator color={fColors.ink2} style={styles.loading} />
              )}
              <AiNote note={!busy && pending.length > 0 ? 'unsaved' : !view && unloaded ? 'unloaded' : null} />
              {!view && unloaded ? <FButton label={AI_CONSENT_UI.settings.retry} tone="line" onPress={() => void retry()} /> : null}
            </MoreScroll>
          </>
        )
      }
    </AiSheet>
  );
}

function SettingRow({
  scope,
  state,
  busy,
  next,
  onPress,
}: {
  scope: AiConsentScope;
  state: AiConsentState;
  busy: boolean;
  /** 앞 줄이 있다 — 사이에 가는 줄 */
  next: boolean;
  onPress: () => void;
}) {
  const styles = useFStyles(makeStyles);
  const copy = AI_CONSENT_UI.settings;
  const can = settingsTap(state) !== 'none';
  const paused = isPaused(state);
  const on = state.granted || paused;
  const now = paused ? copy.paused : on ? copy.on : can ? copy.off : copy.cannot;
  return (
    <View style={[styles.item, next && styles.nextItem]}>
      <Pressable
        accessibilityRole="switch"
        accessibilityLabel={copy.scope[scope]}
        accessibilityHint={AI_CONSENT[scope].without}
        aria-checked={on}
        disabled={busy || !can}
        onPress={onPress}
        {...spacePicks(onPress)}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      >
        <View style={styles.words}>
          <Text style={styles.name}>{copy.scope[scope]}</Text>
          <Text style={styles.now}>{now}</Text>
        </View>
        <SwitchMark on={on} dim={!can} />
      </Pressable>
      <Text style={styles.without} lineBreakStrategyIOS="hangul-word">
        {AI_CONSENT[scope].without}
      </Text>
    </View>
  );
}

/** 스위치 그림. 켜짐은 잉크 — 연두는 오늘 얻은 것에만 쓴다 (DESIGN_SYSTEM 1절) */
function SwitchMark({ on, dim }: { on: boolean; dim: boolean }) {
  const styles = useFStyles(makeStyles);
  const reduced = useReducedMotion();
  const [x] = useState(() => new Animated.Value(on ? THUMB_MOVE : 0));
  useEffect(() => {
    const toValue = on ? THUMB_MOVE : 0;
    if (reduced) x.setValue(toValue);
    else Animated.timing(x, { toValue, duration: fMotion.micro, useNativeDriver: true }).start();
  }, [on, reduced, x]);
  return (
    <View style={[styles.track, on && styles.trackOn, dim && styles.dim]}>
      <Animated.View style={[styles.thumb, on && styles.thumbOn, { transform: [{ translateX: x }] }]} />
    </View>
  );
}

const TRACK_W = 48;
const TRACK_H = 28;
const THUMB = 20;
/** 테두리 1 + 안쪽 3 */
const THUMB_MOVE = TRACK_W - THUMB - 8;

const makeStyles = ({ fColors, fType }: FLook) =>
  StyleSheet.create({
    listContent: {
      gap: fSpace.sm,
      paddingBottom: fSpace.xs,
    },
    loading: {
      minHeight: fLayout.hit,
    },
    card: {
      gap: fSpace.sm,
    },
    item: {
      gap: fSpace['2xs'],
    },
    nextItem: {
      paddingTop: fSpace.sm,
      borderTopWidth: 1,
      borderTopColor: fColors.rule,
    },
    row: {
      minHeight: fLayout.hit,
      flexDirection: 'row',
      alignItems: 'center',
      gap: fSpace.sm,
    },
    pressed: {
      opacity: 0.6,
    },
    words: {
      flex: 1,
    },
    name: {
      ...fType.bodyBold,
    },
    now: {
      ...fType.label,
      color: fColors.ink2,
    },
    without: {
      ...fType.label,
      ...KEEP_WORDS,
      color: fColors.ink,
    },
    track: {
      width: TRACK_W,
      height: TRACK_H,
      padding: 3,
      borderRadius: fRadius.pill,
      borderWidth: 1,
      borderColor: fColors.muted,
      backgroundColor: fColors.track,
    },
    trackOn: {
      borderColor: fColors.solid,
      backgroundColor: fColors.solid,
    },
    thumb: {
      width: THUMB,
      height: THUMB,
      borderRadius: fRadius.pill,
      backgroundColor: fColors.muted,
    },
    thumbOn: {
      backgroundColor: fColors.onSolid,
    },
    dim: {
      opacity: 0.55,
    },
  });

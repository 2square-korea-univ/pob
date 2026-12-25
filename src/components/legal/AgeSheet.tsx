import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';

import { userMessage } from '@/api/client';
import { Text } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { PlazaSheet } from '@/components/plaza/PlazaSheet';
import { KEEP_WORDS } from '@/components/reward/rewardCopy';
import { DRAG_RESET_AFTER_CLOSE_MS } from '@/components/sheet/sheetDrag';
import { answerAge, askAge, hostAgeAsk } from '@/state/ageAsk';
import { useAppState } from '@/state/AppState';
import { useFeature } from '@/state/Features';
import { useFStyles, type FLook } from '@/theme/surface';
import { AGE_BANDS, type AgeBand, needsGuardianConsent } from '../../../packages/shared/src';
import { AgeChoices } from './AgeChoices';
import { AGE_ASK } from './ageLabels';

/**
 * 친구·공유·광장 쓰기·연락 앞에서 부른다. 만 14세 이상이면 바로 true, 아직 고르지 않은 계정이면 나이 시트를 띄우고
 * 답을 기다린다. 서버에 닿지 못하면 묻지 않고 지나간다 — 막는 것은 서버다.
 */
export function useRequireAge(): () => Promise<boolean> {
  const { mode, profile } = useAppState();
  // undefined는 서버 프로필이 아직 오지 않은 것이라 묻지 않는다
  const band = mode === 'online' ? profile.ageBand : undefined;
  return useCallback(async () => {
    if (band === null) return askAge();
    return !band || !needsGuardianConsent(band);
  }, [band]);
}

/** 나이 시트 (src/state/ageAsk.ts). 만 14세 미만을 고르면 앱 맨 바깥이 멈춤 화면으로 바꾼다 */
export function AgeSheet() {
  const styles = useFStyles(makeStyles);
  const { chooseAge } = useAppState();
  const social = useFeature('social');
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<AgeBand | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(
    () =>
      hostAgeAsk((next) => {
        setOpen(next);
        if (!next) return;
        setPicked(null);
        setError(null);
      }),
    [],
  );

  const confirm = async () => {
    if (!picked || busy) return;
    setBusy(true);
    setError(null);
    try {
      await chooseAge(picked);
      setOpen(false);
      // 이 시트가 사라진 뒤에 답한다 — iOS는 닫히는 중인 시트 위에 다음 시트(연락하기)를 띄우지 못한다
      setTimeout(() => answerAge(!needsGuardianConsent(picked)), DRAG_RESET_AFTER_CLOSE_MS);
    } catch (e) {
      setError(userMessage(e, AGE_ASK.failed));
    } finally {
      setBusy(false);
    }
  };

  return (
    <PlazaSheet
      visible={open}
      title={AGE_ASK.title}
      onClose={() => {
        if (!busy) answerAge(false);
      }}
      footer={
        <>
          {error ? (
            <Text style={styles.note} accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : null}
          <FButton label={busy ? '잠시만요' : '확인'} disabled={!picked || busy} onPress={() => void confirm()} />
          <FButton label="나중에" tone="line" disabled={busy} onPress={() => answerAge(false)} />
        </>
      }
    >
      <Text style={styles.note} lineBreakStrategyIOS="hangul-word">
        {`${social ? '친구와 광장은' : '광장은'} 나이 구간에 맞춰 열려요.\n${AGE_ASK.note}`}
      </Text>
      <AgeChoices bands={AGE_BANDS} value={picked} onChange={setPicked} disabled={busy} />
    </PlazaSheet>
  );
}

const makeStyles = ({ fColors, fType }: FLook) =>
  StyleSheet.create({
    note: {
      ...fType.label,
      ...KEEP_WORDS,
      color: fColors.ink2,
    },
  });

import React, { useState } from 'react';
import { Image, Platform, ScrollView, StyleSheet, View, type TextStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { userMessage } from '@/api/client';
import { Page } from '@/components/common/Page';
import { Text } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { ConfirmSheet } from '@/components/plaza/PlazaSheets';
import { deleteAccountEverywhere } from '@/state/accountDelete';
import { useAppState } from '@/state/AppState';
import { SPLASH_HERO_PT } from '@/theme/firstPaint';
import { fSpace } from '@/theme/f';
import { useAppTheme } from '@/theme/ThemeContext';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { DocLink } from './LegalLinks';

/** 한글을 낱말 가운데서 끊지 않는다 — 웹은 keep-all, iOS는 Text의 hangul-word */
const KEEP_WORDS = Platform.OS === 'web' ? ({ wordBreak: 'keep-all' } as TextStyle) : null;

/**
 * 캐릭터 화면 맨 아래 "계정 지우기" → 확인 시트 → 서버와 이 기기에서 지운다 (src/state/accountDelete.ts).
 * 지우고 나면 앱 맨 바깥이 AccountDeleted 화면으로 바꾼다. 서버에 닿지 못하면 아무것도 지우지 않고 알린다.
 */
export function AccountDeleteLink() {
  const { showToast, profile } = useAppState();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const onConfirm = async () => {
    setBusy(true);
    try {
      await deleteAccountEverywhere();
    } catch (error) {
      setBusy(false);
      setOpen(false);
      showToast(userMessage(error, '계정을 지우지 못했어요. 잠시 뒤 다시 해 주세요.'));
    }
  };

  return (
    <>
      <DocLink label="계정 지우기" role="button" onPress={() => setOpen(true)} />
      <ConfirmSheet
        visible={open}
        title="계정을 지울까요?"
        message={
          '기록·사진·광장 글·공유 카드가 모두 지워져요. 지운 계정은 되돌리지 못해요.' +
          (profile.nicknameState ? ' 쓰던 닉네임은 나도 30일 동안 다시 못 써요.' : '')
        }
        confirmLabel="모두 지우기"
        busy={busy}
        onConfirm={onConfirm}
        onClose={() => {
          if (!busy) setOpen(false);
        }}
      />
    </>
  );
}

/** 계정을 지운 뒤 — "새로 시작"을 누르면 새 익명 계정으로 처음부터 뜬다. 나이 확인은 기기에 남아 다시 묻지 않는다 */
export function AccountDeleted({ onRestart }: { onRestart: () => void }) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const { look } = useAppTheme();
  const insets = useSafeAreaInsets();

  return (
    <Page>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + fSpace.xl, paddingBottom: Math.max(fSpace.xl, insets.bottom + fSpace.lg) },
        ]}
      >
        <View style={styles.column}>
          <Image
            source={look.hero.rest}
            style={styles.hero}
            fadeDuration={0}
            accessibilityIgnoresInvertColors
            accessible={false}
          />
          <Text style={[fType.moodLine, styles.center]} accessibilityRole="header">
            계정을 지웠어요
          </Text>
          <Text style={[styles.body, styles.center]} lineBreakStrategyIOS="hangul-word">
            서버와 이 기기에서 모두 지웠어요.
          </Text>
          <View style={styles.actions}>
            <FButton label="새로 시작" onPress={onRestart} />
          </View>
        </View>
      </ScrollView>
    </Page>
  );
}

const makeStyles = ({ fColors, fType }: FLook) =>
  StyleSheet.create({
    content: {
      flexGrow: 1,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: fSpace.md,
    },
    column: {
      width: '100%',
      maxWidth: 420,
      alignItems: 'center',
      gap: fSpace.sm,
    },
    hero: {
      width: SPLASH_HERO_PT,
      height: SPLASH_HERO_PT,
      marginBottom: fSpace.xs,
    },
    center: {
      textAlign: 'center',
      ...KEEP_WORDS,
    },
    body: {
      ...fType.body,
      color: fColors.ink2,
    },
    actions: {
      alignSelf: 'stretch',
      gap: fSpace.xs,
      marginTop: fSpace.md,
    },
  });

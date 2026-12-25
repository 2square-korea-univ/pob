import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { AgeSheet, useRequireAge } from '@/components/legal/AgeSheet';
import { useFirstReward } from '@/state/FirstReward';
import { useFeature } from '@/state/Features';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useTheme } from '@/theme/ThemeContext';

import { BoostTicket } from './BoostTicket';
import { InviteCard } from './InviteCard';
import { KeepsakeIcon } from './KeepsakeIcon';

/**
 * 가방 맨 위 아공간 주머니 (첫 레벨업 선물을 열었으면) — 기록에서 나오지 않는 물건 칸.
 * 코트 입기·벗기, 버프권(로그인하면 받기·남은 날), 로그인했으면 친구 초대. GAME_SYSTEM 24절.
 */
export function PouchSection() {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const { text } = useTheme();
  const gift = useFirstReward();
  const social = useFeature('social');
  const requireAge = useRequireAge();
  const [inviting, setInviting] = useState(false);
  if (!gift.reward.openedAt) return null;
  const k = text.keepsakes;
  const invite = async () => {
    if (await requireAge()) setInviting(true);
  };

  return (
    <View style={styles.root}>
      <View style={styles.head}>
        <KeepsakeIcon item="pouch" size={32} />
        <Text style={fType.section} accessibilityRole="header">
          {k.pouch.name}
        </Text>
      </View>

      <View style={styles.row}>
        <KeepsakeIcon item="coat" size={64} />
        <View style={styles.body}>
          <Text style={fType.section} numberOfLines={1}>
            {k.coat.name}
          </Text>
          <Text style={fType.caption} numberOfLines={2}>
            {k.coat.description}
          </Text>
        </View>
        <FButton
          label={gift.coatOn ? '벗기' : '입기'}
          tone="line"
          size="sm"
          accessibilityLabel={`${k.coat.name} ${gift.coatOn ? '벗기' : '입기'}`}
          onPress={() => void gift.wearCoat(!gift.coatOn)}
        />
      </View>

      <BoostTicket />

      {social && gift.signedIn ? (
        inviting ? (
          <InviteCard />
        ) : (
          <>
            <FButton label="친구 초대" tone="line" onPress={() => void invite()} />
            {/* 가방 시트(Modal) 위에 띄울 나이 시트 (src/state/ageAsk.ts) */}
            <AgeSheet />
          </>
        )
      ) : null}
    </View>
  );
}

const makeStyles = ({ fColors }: FLook) => StyleSheet.create({
  root: {
    gap: fSpace.sm,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
    marginTop: fSpace['2xs'],
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.sm,
    padding: fSpace.md,
    borderRadius: fRadius.card,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  body: {
    flex: 1,
    gap: fSpace['2xs'],
  },
});

import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, userMessage } from '@/api/client';
import { Page } from '@/components/common/Page';
import { Text } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { LineIcon } from '@/components/f/LineIcon';
import { KEEP_WORDS } from '@/components/reward/rewardCopy';
import { formatRecordWhen, quote } from '@/components/sheet/recordText';
import { fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { todayIso } from '@/utils/date';
import { isStarterRecord } from '../../../packages/shared/src';

interface Row {
  id: string;
  when: string;
  title: string | null;
  line: string;
}

type Load = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; rows: Row[] };

/** 내 기록을 서버에서 읽는다 (최근 것이 위). 앱이 심은 예시 기록은 뺀다 */
async function readRows(): Promise<Row[]> {
  const [{ entries }, { adventures }] = await Promise.all([api.listEntries(), api.listAdventures()]);
  const titles = new Map(adventures.map((a) => [a.entryId, a.title]));
  const today = todayIso();
  return entries
    .filter((entry) => !isStarterRecord({ tags: entry.activityTags }))
    .map((entry) => ({
      id: entry.id,
      when: formatRecordWhen({ ...entry, kind: undefined }, today),
      title: titles.get(entry.id) ?? null,
      line: quote(entry.rawText),
    }));
}

/** 멈춤 화면의 지난 기록 — 앱이 내려가 있어 서버에서 바로 읽는다. 읽기만 하고 누를 것은 없다 */
export function PastRecords({ onClose }: { onClose: () => void }) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const insets = useSafeAreaInsets();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });

  const read = useCallback(() => {
    readRows().then(
      (rows) => setLoad({ kind: 'ready', rows }),
      (error: unknown) => setLoad({ kind: 'error', message: userMessage(error, '지난 기록을 불러오지 못했어요.') }),
    );
  }, []);
  useEffect(read, [read]);

  return (
    <Page>
      <FlatList
        data={load.kind === 'ready' ? load.rows : []}
        keyExtractor={(row) => row.id}
        contentContainerStyle={[
          styles.content,
          { paddingTop: Math.max(insets.top, fSpace.sm), paddingBottom: Math.max(fSpace.xl, insets.bottom + fSpace.lg) },
        ]}
        ListHeaderComponent={
          <View style={styles.top}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="지난 기록 닫기"
              onPress={onClose}
              style={({ pressed }) => [styles.close, pressed && styles.pressed]}
            >
              <LineIcon name="close" size={24} />
            </Pressable>
            <Text style={fType.subheading} accessibilityRole="header">
              지난 기록
            </Text>
          </View>
        }
        ListEmptyComponent={
          <View style={styles.message} accessibilityLiveRegion="polite">
            <Text style={styles.line}>
              {load.kind === 'loading' ? '불러오는 중' : load.kind === 'error' ? load.message : '아직 남긴 기록이 없어요.'}
            </Text>
            {load.kind === 'error' ? (
              <FButton
                label="다시 불러오기"
                tone="line"
                size="sm"
                onPress={() => {
                  setLoad({ kind: 'loading' });
                  read();
                }}
              />
            ) : null}
          </View>
        }
        renderItem={({ item, index }) => (
          <View style={[styles.row, index > 0 && styles.rule]} accessible>
            <Text style={fType.micro}>{item.when}</Text>
            {item.title ? <Text style={[fType.section, KEEP_WORDS]}>{item.title}</Text> : null}
            <Text style={styles.line}>{item.line}</Text>
          </View>
        )}
      />
    </Page>
  );
}

const makeStyles = ({ fColors, fType }: FLook) =>
  StyleSheet.create({
    content: {
      paddingHorizontal: fSpace.md,
    },
    top: {
      minHeight: 44,
      flexDirection: 'row',
      alignItems: 'center',
      gap: fSpace['2xs'],
    },
    close: {
      width: 44,
      height: 44,
      marginLeft: -fSpace.sm,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pressed: {
      backgroundColor: fColors.track,
    },
    message: {
      alignItems: 'flex-start',
      gap: fSpace.sm,
      marginTop: fSpace.md,
    },
    row: {
      gap: fSpace['2xs'],
      paddingVertical: fSpace.sm,
    },
    rule: {
      borderTopWidth: 1,
      borderTopColor: fColors.rule,
    },
    line: {
      ...fType.label,
      ...KEEP_WORDS,
      color: fColors.ink2,
    },
  });

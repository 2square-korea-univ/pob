import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, loadStoredAccount, userMessage } from '@/api/client';
import { Page } from '@/components/common/Page';
import { Text } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { LineIcon } from '@/components/f/LineIcon';
import { clockLabel } from '@/components/plan/model';
import { ConfirmSheet } from '@/components/plaza/PlazaSheets';
import { KEEP_WORDS } from '@/components/reward/rewardCopy';
import { formatDayLong, formatRecordWhen, quote } from '@/components/sheet/recordText';
import { loadUnsentRecords, withoutUnsentRecord } from '@/state/unsentRecords';
import { fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { shiftIsoDate, todayIso } from '@/utils/date';
import { isStarterRecord, type Plan } from '../../../packages/shared/src';
import { DocLink } from './LegalLinks';

interface Row {
  id: string;
  kind: 'record' | 'unsent' | 'plan';
  when: string;
  title: string | null;
  line: string | null;
}

type Load = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; rows: Row[] };

/** 계획이 생긴 날 (2026-12-08). 그보다 앞은 묻지 않는다 */
const PLANS_SINCE = '2026-12-08';
/** 서버가 한 번에 주는 계획 날짜 폭 안 (server/src/routes/plans.ts) */
const PLAN_WINDOW_DAYS = 60;

async function readPlans(today: string) {
  const plans: Plan[] = [];
  for (let to = shiftIsoDate(today, PLAN_WINDOW_DAYS); to >= PLANS_SINCE; to = shiftIsoDate(to, -PLAN_WINDOW_DAYS - 1)) {
    plans.push(...(await api.listPlans(shiftIsoDate(to, -PLAN_WINDOW_DAYS), to)).plans);
  }
  return plans.sort((a, b) => b.date.localeCompare(a.date) || b.startMin - a.startMin);
}

/** 내 기록과 계획 (최근 것이 위). 못 보낸 기록은 이 기기에서, 나머지는 서버에서 읽는다. 앱이 심은 예시 기록은 뺀다 */
async function readRows(): Promise<Row[]> {
  const today = todayIso();
  const [{ entries }, { adventures }, plans, unsent] = await Promise.all([
    api.listEntries(),
    api.listAdventures(),
    readPlans(today),
    loadStoredAccount().then((account) => loadUnsentRecords(AsyncStorage, account)),
  ]);
  const titles = new Map(adventures.map((a) => [a.entryId, a.title]));
  const sent = new Set(entries.map((entry) => entry.id));
  return [
    ...unsent
      .filter((job) => !sent.has(job.entryId))
      .map((job): Row => ({
        id: job.entryId,
        kind: 'unsent',
        when: `${formatRecordWhen({ id: job.entryId, date: job.date, createdAt: job.createdAt, rawText: job.rawText, tags: [] }, today)}, 이 기기에만 있음`,
        title: null,
        line: quote(job.rawText),
      })),
    ...entries
      .filter((entry) => !isStarterRecord({ tags: entry.activityTags }))
      .map((entry): Row => ({
        id: entry.id,
        kind: 'record',
        when: formatRecordWhen({ ...entry, kind: undefined }, today),
        title: titles.get(entry.id) ?? null,
        line: quote(entry.rawText),
      })),
    ...plans.map((plan): Row => ({
      id: plan.id,
      kind: 'plan',
      when: `계획, ${plan.date === today ? '오늘' : formatDayLong(plan.date)} ${clockLabel(plan.startMin)}`,
      title: plan.title,
      line: null,
    })),
  ];
}

const REMOVE = {
  record: { title: '이 기록을 지울까요?', message: '원문과 판타지 결과, 광장 카드가 함께 지워져요. 되돌리지 못해요.' },
  unsent: { title: '이 기록을 지울까요?', message: '이 기기에만 있는 기록이에요. 되돌리지 못해요.' },
  plan: { title: '이 계획을 지울까요?', message: '되돌리지 못해요.' },
} as const;

const removeRow = ({ kind, id }: Row): Promise<unknown> =>
  kind === 'record' ? api.deleteEntry(id) : kind === 'plan' ? api.deletePlan(id) : withoutUnsentRecord(AsyncStorage, id);

/** 멈춤 화면의 지난 기록 — 앱이 내려가 있어 서버와 이 기기에서 바로 읽는다. 보고 하나씩 지우는 것만 된다 */
export function PastRecords({ onClose }: { onClose: () => void }) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const insets = useSafeAreaInsets();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [removing, setRemoving] = useState<Row | null>(null);
  // 시트가 내려가는 동안에도 방금 고른 줄의 글을 그대로 둔다
  const [asked, setAsked] = useState<Row['kind']>('record');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const read = useCallback(() => {
    readRows().then(
      (rows) => setLoad({ kind: 'ready', rows }),
      (error: unknown) => setLoad({ kind: 'error', message: userMessage(error, '지난 기록을 불러오지 못했어요.') }),
    );
  }, []);
  useEffect(read, [read]);

  const remove = async () => {
    if (!removing || busy) return;
    setBusy(true);
    setFailed(null);
    try {
      await removeRow(removing);
      setLoad((now) => (now.kind === 'ready' ? { kind: 'ready', rows: now.rows.filter((row) => row !== removing) } : now));
      setRemoving(null);
    } catch (error) {
      setFailed(userMessage(error, '지우지 못했어요. 잠시 뒤 다시 해 주세요.'));
    }
    setBusy(false);
  };

  return (
    <Page>
      <FlatList
        data={load.kind === 'ready' ? load.rows : []}
        keyExtractor={(row) => `${row.kind}-${row.id}`}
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
              {load.kind === 'loading' ? '불러오는 중' : load.kind === 'error' ? load.message : '남은 기록이 없어요.'}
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
          <View style={[styles.row, index > 0 && styles.rule]}>
            <View style={styles.words} accessible>
              <Text style={fType.micro}>{item.when}</Text>
              {item.title ? <Text style={[fType.section, KEEP_WORDS]}>{item.title}</Text> : null}
              {item.line ? <Text style={styles.line}>{item.line}</Text> : null}
            </View>
            <DocLink
              label="지우기"
              spoken={`${item.title ?? item.line ?? item.when} 지우기`}
              role="button"
              onPress={() => {
                setFailed(null);
                setAsked(item.kind);
                setRemoving(item);
              }}
            />
          </View>
        )}
      />
      <ConfirmSheet
        visible={removing !== null}
        title={REMOVE[asked].title}
        message={failed ?? REMOVE[asked].message}
        confirmLabel="지우기"
        busy={busy}
        onConfirm={() => void remove()}
        onClose={() => {
          if (!busy) setRemoving(null);
        }}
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
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: fSpace.xs,
      paddingVertical: fSpace.sm,
    },
    words: {
      flex: 1,
      gap: fSpace['2xs'],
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

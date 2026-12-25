import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { plazaApi } from '@/api/plaza';
import { Page } from '@/components/common/Page';
import { Text } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { LineIcon } from '@/components/f/LineIcon';
import { SceneStatusBar } from '@/components/hero';
import { KindTag, StatePill } from '@/components/plaza/parts';
import { PlazaDoor } from '@/components/plaza/PlazaDoor';
import { KEEP_WORDS } from '@/components/plaza/PlazaSheets';
import { PlazaError, PlazaLoading } from '@/components/plaza/PlazaStates';
import { formatWhen, ownerNotes, placeLabel, priceLabel, stateLabel } from '@/components/plaza/plazaText';
import { useAppState } from '@/state/AppState';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { PLAZA_KIND_LABEL, type PlazaPost, hobbyOf, startsAtOf } from '../../../packages/shared/src';

type Data = { posts: PlazaPost[]; blocks: { id: string; createdAt: string }[] };
type Load = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; data: Data };

function blockedOn(iso: string): string {
  const d = new Date(iso);
  return `${d.getMonth() + 1}월 ${d.getDate()}일에 차단`;
}

/**
 * 내 광장 글 — 올린 글(모집 중·마감·판매 완료·검토 중)과 차단한 사람. 글을 누르면 고치기·마감이 있는 글 화면으로.
 * 차단한 사람은 이름 없이 날짜로만 보여 준다 (광장 이름은 모두 같은 "모험가"일 수 있어서).
 */
export default function PlazaMineScreen() {
  return (
    <PlazaDoor>
      <PlazaMine />
    </PlazaDoor>
  );
}

function PlazaMine() {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const { showToast } = useAppState();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });

  const reload = useCallback(() => {
    Promise.all([plazaApi.mine(), plazaApi.blocks()]).then(
      ([{ posts }, { blocks }]) => setLoad({ kind: 'ready', data: { posts, blocks } }),
      () => setLoad({ kind: 'error' }),
    );
  }, []);
  useFocusEffect(reload);

  const unblock = (id: string) => {
    plazaApi.unblock(id).then(
      () => {
        showToast('차단을 풀었어요.');
        reload();
      },
      () => showToast('풀지 못했어요. 잠시 뒤 다시 해 주세요.'),
    );
  };

  const back = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/plaza');
  };

  return (
    <Page>
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: Math.max(insets.top, fSpace.sm), paddingBottom: Math.max(fSpace.lg, insets.bottom) }]}>
        <View style={styles.top}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="광장으로 돌아가기"
            onPress={back}
            style={({ pressed }) => [styles.close, pressed && styles.pressed]}
          >
            <LineIcon name="close" size={24} />
          </Pressable>
          <Text style={fType.subheading} accessibilityRole="header">
            내 광장 글
          </Text>
        </View>

        {load.kind === 'loading' ? <PlazaLoading /> : null}
        {load.kind === 'error' ? <PlazaError onRetry={reload} /> : null}
        {load.kind === 'ready' ? (
          <>
            {load.data.posts.length === 0 ? (
              <View style={styles.card}>
                <Text style={fType.section}>아직 올린 글이 없어요</Text>
                <Text style={styles.note}>모임·대회·중고·과외 무엇이든 한 줄이면 충분해요.</Text>
                <FButton size="sm" label="글 올리기" onPress={() => router.push('/plaza/write')} style={styles.start} />
              </View>
            ) : (
              load.data.posts.map((post) => {
                const when = startsAtOf(post.detail);
                const price = priceLabel(post.detail);
                const state = stateLabel(post) ?? (post.hiddenForAge ? '나만 보기' : '모집 중');
                const notes = ownerNotes(post);
                return (
                  <Pressable
                    key={post.id}
                    accessibilityRole="button"
                    accessibilityLabel={[PLAZA_KIND_LABEL[post.kind], post.title, state, ...notes].join(', ')}
                    onPress={() => router.push({ pathname: '/plaza/[id]', params: { id: post.id } })}
                    style={({ pressed }) => [styles.card, pressed && styles.pressed]}
                  >
                    <View style={styles.tags}>
                      <KindTag label={`${PLAZA_KIND_LABEL[post.kind]} · ${hobbyOf(post.hobbyId).name}`} inline />
                      {stateLabel(post) ? <StatePill label={state} /> : <KindTag label={state} inline />}
                    </View>
                    <Text style={fType.section}>{post.title}</Text>
                    <Text style={styles.note}>
                      {[when ? formatWhen(when) : null, price ? `${price.figure}${price.unit}` : null, placeLabel(post)]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                    {notes.map((note) => (
                      <Text key={note} style={[styles.note, KEEP_WORDS]} lineBreakStrategyIOS="hangul-word">
                        {note}
                      </Text>
                    ))}
                  </Pressable>
                );
              })
            )}

            <Text style={[fType.labelBold, styles.blockHead]}>차단한 사람</Text>
            {load.data.blocks.length === 0 ? (
              <Text style={styles.note}>차단한 사람이 없어요.</Text>
            ) : (
              load.data.blocks.map((b, i) => (
                <View key={b.id} style={[styles.card, styles.blockRow]}>
                  <Text style={[styles.note, styles.grow]}>
                    {i + 1}. {blockedOn(b.createdAt)}
                  </Text>
                  <FButton size="sm" tone="line" label="차단 풀기" onPress={() => unblock(b.id)} />
                </View>
              ))
            )}
          </>
        ) : null}
      </ScrollView>
      <SceneStatusBar />
    </Page>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  content: {
    paddingHorizontal: fSpace.md,
    gap: fSpace.sm,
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
  card: {
    gap: fSpace['2xs'],
    padding: fSpace.md,
    borderRadius: fRadius.card,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  tags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: fSpace['2xs'],
  },
  note: {
    ...fType.label,
    color: fColors.ink2,
  },
  start: {
    alignSelf: 'flex-start',
    marginTop: fSpace.xs,
  },
  blockHead: {
    marginTop: fSpace.md,
  },
  blockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.sm,
  },
  grow: {
    flex: 1,
  },
});

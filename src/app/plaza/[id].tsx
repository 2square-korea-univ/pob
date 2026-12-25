import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiError } from '@/api/client';
import { plazaApi } from '@/api/plaza';
import { useAppWidth } from '@/components/common/AppColumn';
import { Page } from '@/components/common/Page';
import { Text } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { LineIcon, type LineIconName } from '@/components/f/LineIcon';
import { SceneBand, sceneBandHeight, SceneStatusBar, useBanded } from '@/components/hero';
import { useRequireAge } from '@/components/legal/AgeSheet';
import { KindTag, PhotoFrame, StatePill } from '@/components/plaza/parts';
import { PlazaDoor } from '@/components/plaza/PlazaDoor';
import { PlazaPhotoImage } from '@/components/plaza/PlazaPhotoImage';
import { ConfirmSheet, ContactSheet, KEEP_WORDS, ReportSheet } from '@/components/plaza/PlazaSheets';
import { isTooFast } from '@/components/plaza/plazaMessage';
import { PlazaLoading } from '@/components/plaza/PlazaStates';
import { authorLabel, formatWhen, ownerNotes, photoStateLabel, placeLabel, priceLabel, stateLabel } from '@/components/plaza/plazaText';
import { type ReportForm, reportDone } from '@/components/plaza/reportForm';
import { useAppState } from '@/state/AppState';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useAppTheme } from '@/theme/ThemeContext';
import {
  PLAZA_KIND_LABEL,
  type PlazaPost,
  hobbyOf,
  josa,
  plazaArt,
  plazaCloseLabel,
  startsAtOf,
} from '../../../packages/shared/src';

type Load = { kind: 'loading' } | { kind: 'missing' } | { kind: 'error' } | { kind: 'ready'; post: PlazaPost };
type Sheet = null | 'contact' | 'report' | 'block' | 'close';

/** 사진 칸 비율은 사진대로, 너무 길거나 납작하지 않게 */
const ASPECT_MIN = 4 / 5;
const ASPECT_MAX = 16 / 9;

/**
 * 광장 글 하나 — 사진, 제목, 언제·어디·가격, 본문(쓴 사람 글 그대로), 연락하기.
 * 연락 방법은 "연락하기"를 누르고 안전 안내를 본 뒤에만 서버에서 받아 온다. 신고·차단은 글 아래에.
 * 내 글이면 연락하기 대신 고치기·마감(판매 완료).
 */
export default function PlazaPostScreen() {
  return (
    <PlazaDoor>
      <PlazaPostView />
    </PlazaDoor>
  );
}

function PlazaPostView() {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  const { showToast } = useAppState();
  const requireAge = useRequireAge();
  const { text: theme } = useAppTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const banded = useBanded();
  const width = useAppWidth();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [sheet, setOpenSheet] = useState<Sheet>(null);
  const [busy, setBusy] = useState(false);
  /** 열린 시트에 보이는, 보내지 못한 까닭 */
  const [problem, setProblem] = useState<string | null>(null);
  const setSheet = (next: Sheet) => {
    setProblem(null);
    setOpenSheet(next);
  };
  const [page, setPage] = useState(0);

  useEffect(() => {
    let alive = true;
    plazaApi.post(id).then(
      ({ post }) => alive && setLoad({ kind: 'ready', post }),
      (e: unknown) => alive && setLoad(e instanceof ApiError && e.status === 404 ? { kind: 'missing' } : { kind: 'error' }),
    );
    return () => {
      alive = false;
    };
  }, [id]);

  const back = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/plaza');
  };

  const paddingTop = Math.max(insets.top, fSpace.sm);
  const bottom = Math.max(fSpace.lg, insets.bottom + fSpace.xs);
  const post = load.kind === 'ready' ? load.post : null;

  const contact = async () => {
    if (await requireAge()) setSheet('contact');
  };

  const report = ({ target, reason, block: alsoBlock }: ReportForm) => {
    if (!post) return;
    if (!reason) {
      block();
      return;
    }
    setBusy(true);
    setProblem(null);
    plazaApi.report(target, post.id, reason).then(
      async () => {
        const blocked = alsoBlock
          ? await plazaApi.block(post.id).then(
              () => 'done' as const,
              () => 'failed' as const,
            )
          : 'none';
        const { toast, leave } = reportDone(target, blocked);
        setBusy(false);
        setSheet(null);
        showToast(toast);
        if (leave) back();
      },
      (e: unknown) => {
        setBusy(false);
        setProblem(isTooFast(e) ? theme.plaza.tooFast : '신고를 보내지 못했어요. 잠시 뒤 다시 해 주세요.');
      },
    );
  };

  const block = () => {
    if (!post) return;
    setBusy(true);
    setProblem(null);
    plazaApi.block(post.id).then(
      () => {
        setBusy(false);
        setSheet(null);
        showToast('차단했어요. 이제 서로의 글이 보이지 않아요.');
        back();
      },
      (e: unknown) => {
        setBusy(false);
        setProblem(isTooFast(e) ? theme.plaza.tooFast : '차단하지 못했어요. 잠시 뒤 다시 해 주세요.');
      },
    );
  };

  const close = () => {
    if (!post) return;
    setBusy(true);
    setProblem(null);
    plazaApi.close(post.id).then(
      ({ post: closed }) => {
        setBusy(false);
        setSheet(null);
        setLoad({ kind: 'ready', post: closed });
        showToast(`${josa(plazaCloseLabel(closed.kind), '으로', '로')} 바꿨어요.`);
      },
      () => {
        setBusy(false);
        setProblem('바꾸지 못했어요. 잠시 뒤 다시 해 주세요.');
      },
    );
  };

  const top = (
    <View style={styles.top}>
      <SceneBand height={sceneBandHeight(insets.top)} top={-paddingTop} bleed={fSpace.md} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="광장으로 돌아가기"
        onPress={back}
        style={({ pressed }) => [styles.close, banded && styles.closeGlass, pressed && styles.closePressed]}
      >
        <LineIcon name="close" size={24} />
      </Pressable>
    </View>
  );

  if (!post) {
    return (
      <Page>
        <View style={[styles.content, { paddingTop }]}>
          {top}
          {load.kind === 'loading' ? <PlazaLoading /> : null}
          {load.kind !== 'loading' ? (
            <View style={styles.message}>
              <Text style={fType.subheading} accessibilityRole="header">
                {load.kind === 'missing' ? '이 글은 볼 수 없어요' : '글을 불러오지 못했어요'}
              </Text>
              <Text style={styles.note}>
                {load.kind === 'missing' ? '쓴 사람이 닫았거나 운영자가 살펴보는 중일 수 있어요.' : '인터넷 연결이 잠깐 끊긴 것 같아요.'}
              </Text>
              <FButton size="sm" tone="line" label="광장으로" onPress={back} />
            </View>
          ) : null}
        </View>
        <SceneStatusBar />
      </Page>
    );
  }

  const when = startsAtOf(post.detail);
  const price = priceLabel(post.detail);
  const state = stateLabel(post);
  const facts: { icon: LineIconName; text: string }[] = [
    ...(when ? [{ icon: 'clock' as const, text: formatWhen(when) }] : []),
    { icon: 'pin', text: placeLabel(post) || '온라인' },
    ...(post.detail.kind === 'lesson'
      ? [{ icon: 'cap' as const, text: `${post.detail.subject} · ${post.detail.online ? '온라인' : '만나서'}` }]
      : []),
    ...(price ? [{ icon: 'tag' as const, text: `${price.figure}${price.unit}` }] : []),
    ...(post.detail.kind === 'lesson' && post.detail.price === null ? [{ icon: 'tag' as const, text: '수업료는 연락해서 정해요' }] : []),
    { icon: 'people', text: post.author.isMine ? '내가 올린 글' : authorLabel(post) },
  ];
  const photoW = width - fSpace.md * 2;
  const mine = post.author.isMine;
  const open = post.state === 'open';

  return (
    <Page>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop, paddingBottom: bottom + (open ? ACTION_H + fSpace.md : 0) }]}
        showsVerticalScrollIndicator={false}
      >
        {top}
        <View style={styles.photos}>
          {post.photos.length > 0 ? (
            <>
              <ScrollView
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / photoW))}
              >
                {post.photos.map((photo, i) => {
                  const pill = photoStateLabel(post, photo);
                  return (
                    <View key={photo.id}>
                      <PlazaPhotoImage
                        photo={photo}
                        style={{
                          width: photoW,
                          aspectRatio: Math.min(ASPECT_MAX, Math.max(ASPECT_MIN, photo.width / photo.height)),
                        }}
                        contentFit="cover"
                        accessible
                        accessibilityRole="image"
                        accessibilityLabel={`${post.title} 사진 ${i + 1}/${post.photos.length}`}
                      />
                      {pill ? <StatePill label={pill} onPhoto /> : null}
                    </View>
                  );
                })}
              </ScrollView>
              {post.photos.length > 1 ? (
                <View style={styles.dots} accessibilityElementsHidden>
                  {post.photos.map((p, i) => (
                    <View key={p.id} style={[styles.dot, i === page && styles.dotOn]} />
                  ))}
                </View>
              ) : null}
            </>
          ) : (
            <PhotoFrame alt="" aspectRatio={16 / 7} art={plazaArt(post.kind, post.hobbyId)} />
          )}
        </View>

        <View style={styles.tags}>
          <KindTag label={`${PLAZA_KIND_LABEL[post.kind]} · ${hobbyOf(post.hobbyId).name}`} inline />
          {state ? <StatePill label={state} /> : null}
        </View>
        <Text style={styles.title} accessibilityRole="header">
          {post.title}
        </Text>
        <View style={styles.facts}>
          {facts.map((f) => (
            <View key={`${f.icon}-${f.text}`} style={styles.fact}>
              <LineIcon name={f.icon} size={18} color={fColors.muted} />
              <Text style={styles.factText}>{f.text}</Text>
            </View>
          ))}
        </View>
        <Text style={styles.body} selectable>
          {post.body}
        </Text>

        <View style={styles.safety}>
          <LineIcon name="shield" size={18} color={fColors.focus} />
          <Text style={styles.safetyText}>
            {post.kind === 'lesson'
              ? '미성년자라면 보호자와 함께 연락해요. 하루던전은 거래와 결제를 중개하지 않아요.'
              : '하루던전은 거래와 결제를 중개하지 않아요. 처음 만날 때는 공개된 곳에서 만나요.'}
          </Text>
        </View>

        {ownerNotes(post).map((note) => (
          <Text key={note} style={[styles.note, KEEP_WORDS]} lineBreakStrategyIOS="hangul-word">
            {note}
          </Text>
        ))}

        {mine ? (
          <View style={styles.ownerRow}>
            {open && !post.hiddenForAge ? (
              <FButton
                tone="line"
                label="고치기"
                onPress={() => router.push({ pathname: '/plaza/write', params: { id: post.id } })}
                style={styles.grow}
              />
            ) : null}
            {post.state !== 'closed' && !post.takenDown ? (
              <FButton tone="line" label={`${plazaCloseLabel(post.kind)}하기`} onPress={() => setSheet('close')} style={styles.grow} />
            ) : null}
          </View>
        ) : (
          <View style={styles.ownerRow}>
            <FButton tone="line" size="sm" label="신고하기" onPress={() => setSheet('report')} style={styles.grow} />
            <FButton tone="line" size="sm" label="이 사람 차단하기" onPress={() => setSheet('block')} style={styles.grow} />
          </View>
        )}
      </ScrollView>

      {open && !mine ? (
        <View style={[styles.action, { paddingBottom: bottom }]}>
          <FButton label="연락하기" onPress={() => void contact()} accessibilityHint="안전 안내를 본 뒤 연락 방법을 보여 줘요" />
        </View>
      ) : null}
      <SceneStatusBar />

      <ContactSheet key={`contact-${sheet === 'contact'}`} post={sheet === 'contact' ? post : null} onClose={() => setSheet(null)} />
      <ReportSheet key={`report-${sheet === 'report'}`} about="post" visible={sheet === 'report'} busy={busy} problem={problem} onSubmit={report} onClose={() => setSheet(null)} />
      <ConfirmSheet
        visible={sheet === 'block'}
        title="이 사람을 차단할까요?"
        message="차단하면 이 사람의 글이 내 광장에서 사라지고, 내 글도 이 사람에게 보이지 않아요. 광장 > 내 글에서 언제든 풀 수 있어요."
        confirmLabel="차단하기"
        busy={busy}
        problem={problem}
        onConfirm={block}
        onClose={() => setSheet(null)}
      />
      <ConfirmSheet
        visible={sheet === 'close'}
        title={`${josa(plazaCloseLabel(post.kind), '으로', '로')} 바꿀까요?`}
        message="바꾸면 광장 목록에서 빠지고 연락도 더 받지 않아요. 내 글에는 그대로 남아요."
        confirmLabel={`${josa(plazaCloseLabel(post.kind), '으로', '로')} 바꾸기`}
        busy={busy}
        problem={problem}
        onConfirm={close}
        onClose={() => setSheet(null)}
      />
    </Page>
  );
}

const ACTION_H = 52;

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  content: {
    paddingHorizontal: fSpace.md,
    gap: fSpace.sm,
  },
  top: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
  },
  close: {
    width: 44,
    height: 44,
    marginLeft: -fSpace.sm,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeGlass: {
    backgroundColor: fColors.glass,
  },
  closePressed: {
    backgroundColor: fColors.track,
    transform: [{ translateY: 1 }],
  },
  photos: {
    borderRadius: fRadius.card,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: fColors.rule,
    backgroundColor: fColors.track,
  },
  dots: {
    position: 'absolute',
    bottom: fSpace.sm,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: fSpace['2xs'],
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: fColors.glass,
  },
  dotOn: {
    backgroundColor: fColors.solid,
  },
  tags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: fSpace['2xs'],
    marginTop: fSpace['2xs'],
  },
  title: {
    ...fType.moodLine,
  },
  facts: {
    gap: fSpace.xs,
    padding: fSpace.md,
    borderRadius: fRadius.card,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  fact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
  },
  factText: {
    ...fType.label,
    color: fColors.ink,
    flexShrink: 1,
  },
  body: {
    ...fType.body,
  },
  safety: {
    flexDirection: 'row',
    gap: fSpace.xs,
    padding: fSpace.sm,
    borderRadius: fRadius.tile,
    borderWidth: 1,
    borderColor: fColors.rule,
    backgroundColor: fColors.card,
  },
  safetyText: {
    ...fType.caption,
    color: fColors.ink2,
    flex: 1,
  },
  note: {
    ...fType.label,
    color: fColors.ink2,
  },
  ownerRow: {
    flexDirection: 'row',
    gap: fSpace.xs,
    marginTop: fSpace.xs,
  },
  grow: {
    flex: 1,
  },
  action: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: fSpace.sm,
    paddingHorizontal: fSpace.md,
    backgroundColor: fColors.pageDeep,
    borderTopWidth: 1,
    borderTopColor: fColors.rule,
  },
  message: {
    alignItems: 'flex-start',
    gap: fSpace.xs,
    marginTop: fSpace.md,
    padding: fSpace.md,
    borderRadius: fRadius.card,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
});

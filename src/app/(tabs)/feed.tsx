import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MagicalCard } from '@/components/common/MagicalCard';
import { PressableScale } from '@/components/common/PressableScale';
import { ScreenHeader } from '@/components/common/ScreenHeader';
import { SecondaryButton } from '@/components/common/SecondaryButton';
import { SkyBackground } from '@/components/common/SkyBackground';
import { FeedPostCard } from '@/components/feed/FeedPostCard';
import { SegmentedFilter } from '@/components/feed/SegmentedFilter';
import { StoryAvatar } from '@/components/feed/StoryAvatar';
import { STORY_AVATARS } from '@/data/mockData';
import { useAppState } from '@/state/AppState';
import { colors } from '@/theme/colors';
import { radius, shadows, spacing } from '@/theme/spacing';
import { FeedPost } from '@/types';

const FILTERS = [
  { id: 'friends', label: '친구', icon: 'people' as const },
  { id: 'popular', label: '인기 모험', icon: 'star' as const },
  { id: 'guild', label: '길드', icon: 'shield-half' as const },
];

const MOCK_COMMENTS = [
  { author: '민지', avatar: '🧙‍♀️', text: '오늘도 무사히 던전 클리어! 축복을 보냈어요 🙌' },
  { author: '소희', avatar: '🧚', text: '회복 포션 놓고 갈게요. 내일도 함께 모험해요 🧪' },
];

function hasAnyReaction(post: FeedPost): boolean {
  return post.reactions.some((r) => r.count > 0);
}

export default function FeedScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { feedPosts, reactToPost, showToast } = useAppState();

  const [filter, setFilter] = useState('friends');
  const [commentPost, setCommentPost] = useState<FeedPost | null>(null);

  const visiblePosts = useMemo(() => {
    if (filter === 'popular') {
      // 비교 아닌 응원 중심 원칙 — 반응 수로 순위를 매기지 않고, 응원받은 모험만 기존(최신) 순서로 보여준다.
      return feedPosts.filter(hasAnyReaction);
    }
    return feedPosts;
  }, [feedPosts, filter]);

  return (
    <View style={styles.flex}>
      <SkyBackground height={250} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 6 }]}
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader
          title="피드"
          rightIcon="medal"
          onRightPress={() => showToast('길드 훈장은 준비 중이에요 🏅')}
        />

        <SegmentedFilter options={FILTERS} selected={filter} onSelect={setFilter} />

        {/* 스토리 아바타 */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.storyRow}
        >
          {STORY_AVATARS.map((story) => (
            <StoryAvatar
              key={story.id}
              name={story.name}
              avatar={story.avatar}
              colorRole={story.colorRole}
              isMe={story.isMe}
              online={story.online}
              onPress={() =>
                story.isMe
                  ? router.push('/(tabs)')
                  : showToast(`${story.name}의 이야기는 준비 중이에요 ✨`)
              }
            />
          ))}
        </ScrollView>

        {filter === 'guild' ? (
          <MagicalCard style={styles.guildCard}>
            <Text style={styles.guildEmoji}>🏰</Text>
            <Text style={styles.guildTitle}>모닥불 길드</Text>
            <Text style={styles.guildText}>
              이번 주 길드원들이 함께 기록한 모험 23개!{'\n'}서로의 하루에 축복을 나눠주세요.
            </Text>
          </MagicalCard>
        ) : visiblePosts.length === 0 ? (
          <MagicalCard style={styles.emptyCard}>
            <Text style={styles.emptyEmoji}>🌙</Text>
            <Text style={styles.emptyText}>
              {filter === 'popular'
                ? '아직 응원을 받은 모험이 없어요.\n먼저 축복을 보내볼까요? ✨'
                : '아직 피드에 모험이 없어요.\n첫 모험을 공유해 볼까요?'}
            </Text>
            <SecondaryButton label="오늘 기록하러 가기" onPress={() => router.push('/(tabs)')} />
          </MagicalCard>
        ) : (
          <View style={styles.postList}>
            {visiblePosts.map((post) => (
              <FeedPostCard
                key={post.id}
                post={post}
                onReact={(type) => reactToPost(post.id, type)}
                onComment={() => setCommentPost(post)}
              />
            ))}
          </View>
        )}

        <Text style={styles.footerCopy}>비교 대신 응원을 — 모두의 하루가 모험이에요 ✦</Text>
      </ScrollView>

      {/* 글쓰기 플로팅 버튼 */}
      <PressableScale
        onPress={() => router.push('/(tabs)')}
        style={[styles.fab, { bottom: 24 }]}
      >
        <LinearGradient colors={[colors.primaryLight, colors.primary]} style={styles.fabInner}>
          <MaterialCommunityIcons name="feather" size={25} color="#FFF9EC" />
          <Text style={styles.fabSparkle}>✦</Text>
        </LinearGradient>
      </PressableScale>

      {/* 댓글 목 시트 */}
      <Modal
        visible={!!commentPost}
        transparent
        animationType="slide"
        onRequestClose={() => setCommentPost(null)}
      >
        <Pressable style={styles.backdrop} onPress={() => setCommentPost(null)} />
        <View style={styles.commentSheet}>
          <View style={styles.sheetHandle} />
          <Text style={styles.commentTitle}>
            {commentPost?.adventureTitle} <Text style={{ color: colors.accentGold }}>✦</Text>
          </Text>
          <Text style={styles.commentCaption}>동료들의 응원 {commentPost?.commentsCount}개</Text>
          {MOCK_COMMENTS.map((comment) => (
            <View key={comment.author} style={styles.commentRow}>
              <Text style={styles.commentAvatar}>{comment.avatar}</Text>
              <View style={styles.commentBubble}>
                <Text style={styles.commentAuthor}>{comment.author}</Text>
                <Text style={styles.commentText}>{comment.text}</Text>
              </View>
            </View>
          ))}
          <Pressable
            style={styles.commentInputFake}
            onPress={() => {
              setCommentPost(null);
              showToast('따뜻한 응원이 전해졌어요 💌');
            }}
          >
            <Text style={styles.commentInputText}>따뜻한 응원 남기기…</Text>
            <MaterialCommunityIcons name="send" size={17} color={colors.primary} />
          </Pressable>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  content: {
    paddingBottom: 90,
    gap: spacing.md,
  },
  storyRow: {
    gap: 12,
    paddingHorizontal: spacing.screenX,
    paddingVertical: 6,
  },
  postList: {
    paddingHorizontal: spacing.screenX,
    gap: spacing.lg,
  },
  guildCard: {
    marginHorizontal: spacing.screenX,
    alignItems: 'center',
    gap: 8,
    paddingVertical: 26,
  },
  emptyCard: {
    marginHorizontal: spacing.screenX,
    alignItems: 'center',
    gap: 14,
    paddingVertical: 34,
  },
  emptyEmoji: {
    fontSize: 40,
  },
  emptyText: {
    textAlign: 'center',
    fontSize: 15,
    lineHeight: 24,
    color: colors.textPrimary,
    fontWeight: '600',
  },
  guildEmoji: {
    fontSize: 36,
  },
  guildTitle: {
    fontSize: 17,
    fontWeight: '900',
    color: colors.indigo,
  },
  guildText: {
    textAlign: 'center',
    fontSize: 13.5,
    lineHeight: 21,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  footerCopy: {
    textAlign: 'center',
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.textSecondary,
    marginTop: 4,
    paddingHorizontal: spacing.screenX,
  },
  fab: {
    position: 'absolute',
    right: 20,
    borderRadius: 32,
    ...shadows.cta,
  },
  fabInner: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fabSparkle: {
    position: 'absolute',
    top: 8,
    right: 11,
    fontSize: 9,
    color: 'rgba(255,249,236,0.9)',
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(43,38,80,0.35)',
  },
  commentSheet: {
    backgroundColor: colors.card,
    borderTopLeftRadius: radius.xl + 4,
    borderTopRightRadius: radius.xl + 4,
    paddingHorizontal: spacing.xl,
    paddingTop: 10,
    paddingBottom: 38,
    gap: 12,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.border,
    marginBottom: 4,
  },
  commentTitle: {
    fontSize: 16.5,
    fontWeight: '900',
    color: colors.indigo,
  },
  commentCaption: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.textSecondary,
    marginTop: -6,
  },
  commentRow: {
    flexDirection: 'row',
    gap: 9,
    alignItems: 'flex-start',
  },
  commentAvatar: {
    fontSize: 24,
    marginTop: 2,
  },
  commentBubble: {
    flex: 1,
    backgroundColor: colors.cardAlt,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 11,
    gap: 2,
  },
  commentAuthor: {
    fontSize: 12.5,
    fontWeight: '800',
    color: colors.primaryDark,
  },
  commentText: {
    fontSize: 13.5,
    lineHeight: 20,
    color: colors.textPrimary,
  },
  commentInputFake: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1.5,
    borderColor: colors.borderLavender,
    borderRadius: radius.pill,
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginTop: 4,
  },
  commentInputText: {
    fontSize: 14,
    color: colors.textFaint,
    fontWeight: '600',
  },
});

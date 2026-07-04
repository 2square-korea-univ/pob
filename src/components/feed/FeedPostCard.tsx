import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { HeroScene } from '@/components/adventure/HeroScene';
import { MagicalCard } from '@/components/common/MagicalCard';
import { TagChip } from '@/components/common/TagChip';
import { ReactionBar } from '@/components/feed/ReactionBar';
import { colors, roleColors } from '@/theme/colors';
import { radius } from '@/theme/spacing';
import { FeedPost, ReactionType } from '@/types';

interface Props {
  post: FeedPost;
  onReact: (type: ReactionType) => void;
  onComment: () => void;
}

/** 판타지로 변환된 하루가 담기는 피드 카드 */
export function FeedPostCard({ post, onReact, onComment }: Props) {
  const palette = roleColors[post.author.colorRole];
  return (
    <MagicalCard style={styles.card}>
      {/* 작성자 */}
      <View style={styles.authorRow}>
        <View style={[styles.avatar, { backgroundColor: palette.bg }]}>
          <Text style={styles.avatarEmoji}>{post.author.avatar}</Text>
        </View>
        <View style={styles.authorText}>
          <View style={styles.nameRow}>
            <Text style={styles.name}>{post.author.name}</Text>
            {post.isMine ? (
              <View style={styles.mineBadge}>
                <Text style={styles.mineBadgeText}>나의 모험</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.time}>{post.timeAgo}</Text>
        </View>
        <Ionicons name="ellipsis-horizontal" size={18} color={colors.textFaint} />
      </View>

      {/* 제목 + 본문 + 씬 썸네일 */}
      <View style={styles.bodyRow}>
        <View style={styles.textColumn}>
          <Text style={styles.title}>
            {post.adventureTitle} <Text style={styles.titleSparkle}>✦</Text>
          </Text>
          {post.summary.map((line) => (
            <Text key={line} style={styles.summary}>
              {line}
            </Text>
          ))}
        </View>
        <View style={styles.thumb}>
          <HeroScene theme={post.imageVariant} height={124} compact />
        </View>
      </View>

      {/* 태그 */}
      <View style={styles.tagRow}>
        {post.statTags.map((tag) => (
          <TagChip key={tag.label} label={tag.label} colorRole={tag.colorRole} />
        ))}
        {post.lootTags.map((tag) => (
          <TagChip key={tag.label} label={tag.label} icon={tag.icon} colorRole="gold" />
        ))}
      </View>

      <ReactionBar
        reactions={post.reactions}
        commentsCount={post.commentsCount}
        onReact={onReact}
        onComment={onComment}
      />
    </MagicalCard>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 12,
  },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: colors.goldSoft,
  },
  avatarEmoji: {
    fontSize: 21,
  },
  authorText: {
    flex: 1,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  name: {
    fontSize: 15.5,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  mineBadge: {
    backgroundColor: colors.primarySoft,
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  mineBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: colors.primary,
  },
  time: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 1,
  },
  bodyRow: {
    flexDirection: 'row',
    gap: 12,
  },
  textColumn: {
    flex: 1,
    gap: 3,
  },
  title: {
    fontSize: 16.5,
    fontWeight: '900',
    color: colors.indigo,
    lineHeight: 23,
    marginBottom: 4,
  },
  titleSparkle: {
    color: colors.accentGold,
    fontSize: 13,
  },
  summary: {
    fontSize: 13.5,
    color: colors.textPrimary,
    lineHeight: 21,
  },
  thumb: {
    width: 96,
    borderRadius: radius.md,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: colors.cardAlt,
  },
  tagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
});

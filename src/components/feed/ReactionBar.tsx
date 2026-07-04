import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { PressableScale } from '@/components/common/PressableScale';
import { colors } from '@/theme/colors';
import { radius } from '@/theme/spacing';
import { Reaction, ReactionType } from '@/types';

const REACTION_EMOJI: Record<ReactionType, string> = {
  blessing: '🙌',
  potion: '🧪',
  cheer: '🚩',
  comment: '💬',
};

interface Props {
  reactions: Reaction[];
  commentsCount: number;
  onReact: (type: ReactionType) => void;
  onComment: () => void;
}

/** 축복/포션/응원/댓글 — 응원 중심의 파티 리액션 바 */
export function ReactionBar({ reactions, commentsCount, onReact, onComment }: Props) {
  return (
    <View style={styles.row}>
      {reactions.map((reaction) => (
        <PressableScale
          key={reaction.type}
          onPress={() => onReact(reaction.type)}
          style={styles.pill}
        >
          <View style={styles.pillContent}>
            <Text style={styles.emoji}>{REACTION_EMOJI[reaction.type]}</Text>
            <Text style={styles.label}>{reaction.label}</Text>
            <Text style={styles.count}>{reaction.count}</Text>
          </View>
        </PressableScale>
      ))}
      <PressableScale onPress={onComment} style={styles.pill}>
        <View style={styles.pillContent}>
          <Text style={styles.emoji}>{REACTION_EMOJI.comment}</Text>
          <Text style={styles.label}>댓글</Text>
          <Text style={styles.count}>{commentsCount}</Text>
        </View>
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pill: {
    borderRadius: radius.pill,
    backgroundColor: colors.cardAlt,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  pillContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  emoji: {
    fontSize: 13,
  },
  label: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  count: {
    fontSize: 12.5,
    fontWeight: '800',
    color: colors.primary,
  },
});

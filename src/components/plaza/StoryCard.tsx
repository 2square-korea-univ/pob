/**
 * 광장에 올린 내 이야기 — 기록 결과의 "공유 카드 만들기"로 올린 것.
 * 시안 connect.html에는 이 자리가 없어서, 광장 카드 모양(.post)을 그대로 빌려 목록 맨 위에 둔다.
 * 서버가 sanitize한 판타지 요약(제목·서사·능력치)만 보여 준다. 쓴 문장(원문)은 여기 오지 않는다.
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { STAT_LABELS, StatKey } from '../../../packages/shared/src';
import { GainChip } from '@/components/f';
import { LineIcon } from '@/components/f/LineIcon';
import type { FeedPost } from '@/types';
import { fColors, fRadius, fSpace, fType } from '@/theme/f';

import { KindTag } from './parts';

const STAT_BY_LABEL = new Map(
  (Object.keys(STAT_LABELS) as StatKey[]).map((k) => [STAT_LABELS[k], k] as const),
);

/** "의지 +3" → 'will' (점 색) */
function statOf(label: string): StatKey | undefined {
  return STAT_BY_LABEL.get(label.split(' ')[0]);
}

export function StoryCard({ post }: { post: FeedPost }) {
  const lines = post.summary.slice(0, 2);
  return (
    <View style={styles.post} accessibilityLabel={`광장에 올린 내 이야기, ${post.adventureTitle}`}>
      <View style={styles.head}>
        <KindTag label="내 이야기" inline />
        <Text style={fType.caption}>{post.timeAgo}</Text>
      </View>
      <Text style={styles.title} accessibilityRole="header">
        {post.adventureTitle}
      </Text>
      {lines.map((line, i) => (
        <Text key={i} style={styles.line}>
          {line}
        </Text>
      ))}
      {post.statTags.length > 0 ? (
        <View style={styles.gains}>
          {post.statTags.map((t) => (
            <GainChip key={t.label} size="sm" label={t.label} stat={statOf(t.label)} />
          ))}
        </View>
      ) : null}
      <View style={styles.note}>
        <LineIcon name="lock" size={16} color={fColors.muted} />
        <Text style={styles.noteText}>쓴 문장은 나만 봐요. 광장에는 이 요약만 보여요.</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  post: {
    gap: fSpace.xs,
    padding: fSpace.md,
    borderRadius: fRadius.card,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
  },
  title: {
    ...fType.heading,
    letterSpacing: 0,
  },
  line: {
    ...fType.bodySm,
    color: fColors.ink2,
  },
  gains: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: fSpace['2xs'],
    marginTop: fSpace['2xs'],
  },
  note: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['2xs'],
    marginTop: fSpace['2xs'],
    paddingTop: fSpace.sm,
    borderTopWidth: 1,
    borderTopColor: fColors.rule,
  },
  noteText: {
    ...fType.caption,
    flexShrink: 1,
  },
});

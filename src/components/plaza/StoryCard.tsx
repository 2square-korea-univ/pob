/**
 * 광장에 올린 내 이야기 — 기록 결과의 "공유 카드 만들기"로 올린 것.
 * 시안 connect.html에는 이 자리가 없어서, 광장 카드 모양(.post)을 그대로 빌려 목록 맨 위에 둔다.
 * 서버가 sanitize한 판타지 요약(제목·서사·능력치)만 보여 준다. 쓴 문장(원문)은 여기 오지 않는다.
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { FButton, GainChip } from '@/components/f';
import { LineIcon } from '@/components/f/LineIcon';
import type { FeedPost } from '@/types';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { RecordTheme, useAppTheme, useTheme } from '@/theme/ThemeContext';

import { KindTag } from './parts';

/** 카드는 올린 때의 테마로 그린다 (능력치·전리품 이름). onUnshare가 있으면 카드 아래에 "내리기" */
export function StoryCard({ post, onUnshare }: { post: FeedPost; onUnshare?: () => void }) {
  return (
    <RecordTheme themeId={post.themeId}>
      <StoryCardBody post={post} onUnshare={onUnshare} />
    </RecordTheme>
  );
}

function StoryCardBody({ post, onUnshare }: { post: FeedPost; onUnshare?: () => void }) {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  const recordTheme = useTheme();
  const appTheme = useAppTheme();
  const names = recordTheme.text.stats;
  // 지금 테마와 다른 때 올린 내 카드에만 (남의 카드에는 테마 이름을 띄우지 않는다 — 테마가 신분처럼 보이지 않게)
  const themeNote = post.isMine && recordTheme.id !== appTheme.id ? `${recordTheme.text.name} 테마로 쓴 기록` : null;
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
      {themeNote ? <Text style={fType.caption}>{themeNote}</Text> : null}
      {lines.map((line, i) => (
        <Text key={i} style={styles.line}>
          {line}
        </Text>
      ))}
      {post.statTags.length > 0 ? (
        <View style={styles.gains}>
          {post.statTags.map((t) => (
            <GainChip key={t.key} size="sm" label={`${names[t.key]} +${t.delta}`} stat={t.key} />
          ))}
        </View>
      ) : null}
      <View style={styles.note}>
        <LineIcon name="lock" size={16} color={fColors.muted} />
        <Text style={styles.noteText}>쓴 문장은 나만 봐요. 광장에는 이 요약만 보여요.</Text>
        {onUnshare ? (
          <FButton
            tone="line"
            size="sm"
            label="내리기"
            onPress={onUnshare}
            accessibilityLabel="광장에서 내리기"
            accessibilityHint="기록은 일지에 나만 보기로 남아요"
          />
        ) : null}
      </View>
    </View>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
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
    flex: 1,
  },
});

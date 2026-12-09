import React from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View, type TextStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Page } from '@/components/common/Page';
import { Text } from '@/components/common/ScaledText';
import { LineIcon } from '@/components/f/LineIcon';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { LEGAL_DOCS, LEGAL_DRAFT_NOTE, LEGAL_UPDATED, type LegalDocId, type LegalLine } from './legalDocs';

/** 글 폭 상한 — 넓은 화면에서도 한 줄이 너무 길어지지 않게 */
const MEASURE = 640;

/** 한글을 낱말 가운데서 끊지 않는다 — 웹은 keep-all, iOS는 Text의 hangul-word */
const KEEP_WORDS = Platform.OS === 'web' ? ({ wordBreak: 'keep-all' } as TextStyle) : null;

/** 처리방침·약관 읽기. 닫기는 부르는 쪽이 정한다 (나이 확인 화면 안, 또는 쌓인 화면 legal/[doc]) */
export function LegalDocView({ doc, onClose, closeLabel }: { doc: LegalDocId; onClose: () => void; closeLabel: string }) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const insets = useSafeAreaInsets();
  const content = LEGAL_DOCS[doc];

  return (
    <Page>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: Math.max(insets.top, fSpace.sm), paddingBottom: Math.max(fSpace.xl, insets.bottom + fSpace.lg) },
        ]}
      >
        <View style={styles.column}>
          <View style={styles.top}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={closeLabel}
              onPress={onClose}
              style={({ pressed }) => [styles.close, pressed && styles.pressed]}
            >
              <LineIcon name="close" size={24} />
            </Pressable>
          </View>

          <Text style={fType.screenTitle} accessibilityRole="header">
            {content.title}
          </Text>
          <Text style={styles.lead} lineBreakStrategyIOS="hangul-word">
            {content.lead}
          </Text>
          <View style={styles.note}>
            <Text style={styles.noteText}>{LEGAL_DRAFT_NOTE}</Text>
            <Text style={styles.updated}>{`${LEGAL_UPDATED} 고침`}</Text>
          </View>

          {content.sections.map((section) => (
            <View key={section.heading} style={styles.section}>
              <Text style={fType.section} accessibilityRole="header">
                {section.heading}
              </Text>
              {section.lines.map((line, i) => (
                <Line key={i} line={line} />
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
    </Page>
  );
}

function Line({ line }: { line: LegalLine }) {
  const styles = useFStyles(makeStyles);
  if (typeof line === 'string')
    return (
      <Text style={styles.text} lineBreakStrategyIOS="hangul-word">
        {line}
      </Text>
    );
  const [term, text] = line;
  return (
    <View style={styles.pair}>
      <Text style={styles.term}>{term}</Text>
      <Text style={styles.text} lineBreakStrategyIOS="hangul-word">
        {text}
      </Text>
    </View>
  );
}

const makeStyles = ({ fColors, fType }: FLook) =>
  StyleSheet.create({
    content: {
      paddingHorizontal: fSpace.md,
      alignItems: 'center',
    },
    column: {
      width: '100%',
      maxWidth: MEASURE,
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
    pressed: {
      backgroundColor: fColors.track,
    },
    lead: {
      ...fType.body,
      ...KEEP_WORDS,
      color: fColors.ink2,
    },
    note: {
      gap: fSpace['3xs'],
      paddingVertical: fSpace.sm,
      paddingHorizontal: fSpace.md,
      borderRadius: fRadius.tile,
      borderWidth: 1,
      borderColor: fColors.rule,
      backgroundColor: fColors.card,
    },
    noteText: {
      ...fType.labelBold,
    },
    updated: {
      ...fType.caption,
    },
    section: {
      marginTop: fSpace.md,
      gap: fSpace.xs,
    },
    pair: {
      gap: fSpace['3xs'],
    },
    term: {
      ...fType.labelBold,
    },
    text: {
      ...fType.bodySm,
      ...KEEP_WORDS,
      color: fColors.ink2,
    },
  });

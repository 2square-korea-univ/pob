import React from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View, type TextStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { NO_OUTLINE } from '@/components/ai/useTitleFocus';
import { Page } from '@/components/common/Page';
import { Text } from '@/components/common/ScaledText';
import { LineIcon } from '@/components/f/LineIcon';
import { useNewTerms } from '@/state/Features';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { koreanDay } from '../../../packages/shared/src';
import { LEGAL_DOCS, LEGAL_DRAFT_NOTE, LEGAL_UPDATED, type LegalLine } from './legalDocs';
import { DocLink } from './LegalLinks';
import {
  LEGAL_CHANGES,
  LEGAL_CHANGES_TITLE,
  legalChangesLead,
  legalNextNote,
  NEXT_LEGAL_DOCS,
  type LegalPageId,
} from './legalNext';

/** 글 폭 상한 — 넓은 화면에서도 한 줄이 너무 길어지지 않게 */
const MEASURE = 640;

/** 한글을 낱말 가운데서 끊지 않는다 — 웹은 keep-all, iOS는 Text의 hangul-word */
const KEEP_WORDS = Platform.OS === 'web' ? ({ wordBreak: 'keep-all' } as TextStyle) : null;

/** 그 화면의 제목·한 문장·절 */
function contentOf(page: LegalPageId, day: string, inForce: boolean) {
  if (inForce && page === 'privacy-next') return NEXT_LEGAL_DOCS.privacy;
  if (inForce && page === 'terms-next') return NEXT_LEGAL_DOCS.terms;
  switch (page) {
    case 'changes':
      return { title: LEGAL_CHANGES_TITLE, lead: inForce ? `${day} 0시부터 바뀌었습니다.` : legalChangesLead(day), sections: LEGAL_CHANGES };
    case 'privacy-next':
      return { ...NEXT_LEGAL_DOCS.privacy, title: `바뀔 ${NEXT_LEGAL_DOCS.privacy.title}` };
    case 'terms-next':
      return { ...NEXT_LEGAL_DOCS.terms, title: `바뀔 ${NEXT_LEGAL_DOCS.terms.title}` };
    default:
      return (inForce ? NEXT_LEGAL_DOCS : LEGAL_DOCS)[page];
  }
}

/**
 * 처리방침·약관 읽기. 닫기와 다른 문서 열기는 부르는 쪽이 정한다 (나이 확인 화면 안, 또는 쌓인 화면 legal/[doc]).
 * 바뀐 약관의 시행일 전에는 지금 전문 맨 위에 바뀌는 내용으로 가는 줄이 붙고, 시행되면 처리방침·약관이 바뀐 전문이 된다.
 * 읽는 동안 시행되면 그 자리에서 바뀐다. children은 바뀌는 내용 맨 아래 (계정 지우기)
 */
export function LegalDocView({
  page,
  onOpen,
  onClose,
  closeLabel,
  titleRef,
  children,
}: {
  page: LegalPageId;
  onOpen: (page: LegalPageId) => void;
  onClose: () => void;
  closeLabel: string;
  /** 시트 안에서 열 때 — 제목으로 초점을 옮긴다 (ai/useTitleFocus) */
  titleRef?: React.Ref<React.ComponentRef<typeof Text>>;
  children?: React.ReactNode;
}) {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  const insets = useSafeAreaInsets();
  const { day: startDay, inForce } = useNewTerms();
  const day = koreanDay(startDay);
  const content = contentOf(page, day, inForce);
  const next = !inForce && (page === 'privacy-next' || page === 'terms-next');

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

          <Text ref={titleRef} tabIndex={titleRef ? -1 : undefined} style={[fType.screenTitle, KEEP_WORDS, titleRef ? NO_OUTLINE : null]} accessibilityRole="header">
            {content.title}
          </Text>
          <Text style={styles.lead} lineBreakStrategyIOS="hangul-word">
            {content.lead}
          </Text>
          {page === 'changes' ? null : (
            <View style={styles.note}>
              {next ? <Text style={styles.noteText}>{legalNextNote(day)}</Text> : null}
              <Text style={next ? styles.updated : styles.noteText}>{LEGAL_DRAFT_NOTE}</Text>
              {next ? null : <Text style={styles.updated}>{inForce ? `시행 ${day}` : `${LEGAL_UPDATED} 고침`}</Text>}
            </View>
          )}
          {(page === 'privacy' || page === 'terms') && !inForce ? (
            <Pressable
              accessibilityRole="link"
              onPress={() => onOpen('changes')}
              style={({ pressed }) => [styles.change, pressed && styles.pressed]}
            >
              <Text style={styles.changeText}>{`${day}부터 바뀝니다`}</Text>
              <LineIcon name="chev" size={16} color={fColors.muted} />
            </Pressable>
          ) : null}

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

          {page === 'changes' ? (
            <View style={styles.links}>
              <DocLink label={inForce ? '이용약관 전문' : '바뀔 이용약관 전문'} onPress={() => onOpen('terms-next')} />
              <DocLink label={inForce ? '처리방침 전문' : '바뀔 처리방침 전문'} onPress={() => onOpen('privacy-next')} />
              {children}
            </View>
          ) : null}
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
      ...KEEP_WORDS,
    },
    updated: {
      ...fType.caption,
    },
    change: {
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: fSpace.xs,
      paddingHorizontal: fSpace.md,
      borderRadius: fRadius.tile,
      borderWidth: 1,
      borderColor: fColors.rule,
    },
    changeText: {
      ...fType.labelBold,
      flexShrink: 1,
    },
    links: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      marginTop: fSpace.sm,
      marginLeft: -fSpace.sm,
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

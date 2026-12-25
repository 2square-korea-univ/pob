/**
 * 외부 AI로 보내도 되는지 묻는 글과 단추 둘 (packages/shared/src/aiConsent.ts의 글을 그대로 보인다).
 *
 * 시트 틀에서 떼어 둔다: 셀카는 이미 떠 있는 시트(내 모습)나 첫 하루 화면 안의 한 단계로, 설정은 같은 시트 안에서 보인다.
 * iOS는 모달 위에 다른 모달을 띄우지 못한다. 두 단추는 크기도 모양도 같다 — 어느 쪽으로도 떠밀지 않는다.
 */
import React, { useEffect } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { FButton, FCard } from '@/components/f';
import { LineIcon, type LineIconName } from '@/components/f/LineIcon';
import { DocLink } from '@/components/legal/LegalLinks';
import { SheetGrab, type SheetDrag } from '@/components/sheet/SheetGrab';
import { AI_CONSENT_UI, noticeBlocks, type ConsentNote } from '@/state/aiConsentFlow';
import { fFonts, fLayout, fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { AI_CONSENT, AI_CONSENT_LATER, type AiConsentScope } from '../../../packages/shared/src';

import { MoreScroll } from './MoreScroll';
import { PolicyReader, type PolicyReading } from './PolicyReader';
import { NO_OUTLINE, useTitleFocus } from './useTitleFocus';

interface Props {
  scope: AiConsentScope;
  /** 답을 저장하는 중 */
  busy: boolean;
  note: ConsentNote | null;
  onAnswer: (granted: boolean) => void;
  /** 답하지 않고 닫기 */
  onClose: () => void;
  /** 이 자리에서 읽는 처리방침 (usePolicyReading) */
  reading: PolicyReading;
  /** 시트 안이면 제목 줄을 잡고 내릴 수 있게 */
  drag?: SheetDrag;
  /** 설정에서 켜는 중 — 보낼 것이 없으니 단추 글이 다르고, 어디서 바꾸는지는 말하지 않는다 */
  settings?: boolean;
  /** 화면 전체를 쓰는 자리 (첫 하루) — 단추를 화면 아래에 붙인다 */
  fill?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function ConsentNotice({ scope, busy, note, onAnswer, onClose, reading, drag, settings, fill, style }: Props) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const notice = AI_CONSENT[scope];
  const labels = settings ? AI_CONSENT_UI.settings : notice;
  // 기다리는 것은 동의를 저장할 때뿐이다 (거절은 바로 넘어간다)
  const waiting = busy ? <ActivityIndicator size="small" color={fColors.ink2} /> : undefined;
  if (reading.pages.length > 0) {
    return (
      <View style={[styles.root, fill && styles.fill, style]}>
        {drag ? <SheetGrab drag={drag} /> : null}
        <PolicyReader reading={reading} fill={fill} />
      </View>
    );
  }
  return (
    <View style={[styles.root, fill && styles.fill, style]}>
      <AiSheetHead title={notice.title} onClose={onClose} drag={drag} />
      {/* 글만 스크롤된다 — 작은 화면과 큰 글씨에서도 단추 둘은 늘 보인다 */}
      <MoreScroll fill={fill} contentContainerStyle={styles.listContent}>
        {noticeBlocks(notice.rows).map((block) => (
          <FCard key={block.to} style={styles.block}>
            <View style={styles.line}>
              <LineIcon name="cloud" size={ICON} />
              <Text style={styles.to} accessibilityLabel={`${AI_CONSENT_UI.to} ${block.to}`} lineBreakStrategyIOS="hangul-word">
                {block.to}
              </Text>
            </View>
            {block.items.map((item, i) => (
              <View key={item.what} style={[styles.item, i > 0 && styles.nextItem]}>
                <NoticeLine icon="send" lead={AI_CONSENT_UI.what} text={item.what} />
                <NoticeLine icon="spark" lead={AI_CONSENT_UI.why} text={item.why} />
                {item.then ? <NoticeLine icon="route" text={item.then} /> : null}
              </View>
            ))}
          </FCard>
        ))}
        <Text style={styles.body} lineBreakStrategyIOS="hangul-word">
          {notice.without}
        </Text>
        {settings ? null : (
          <Text style={styles.small} lineBreakStrategyIOS="hangul-word">
            {AI_CONSENT_LATER}
          </Text>
        )}
        <View style={styles.policy}>
          {/* 답을 저장하는 동안은 열지 않는다 — 읽는 사이 답이 끝나 화면이 바뀐다 */}
          <DocLink label={AI_CONSENT_UI.policy} onPress={() => (busy ? undefined : reading.open('privacy'))} />
        </View>
      </MoreScroll>
      <View style={styles.footer}>
        <AiNote note={note} />
        <FButton label={labels.agree} tone="line" disabled={busy} icon={waiting} onPress={() => onAnswer(true)} />
        <FButton label={labels.refuse} tone="line" disabled={busy} onPress={() => onAnswer(false)} />
      </View>
    </View>
  );
}

/** 그림 + 짧은 이름표 + 글. 이름표를 글 앞에 붙여 써서 큰 글씨에서도 칸이 좁아지지 않는다 */
function NoticeLine({ icon, lead, text }: { icon: LineIconName; lead?: string; text: string }) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  return (
    <View style={styles.line}>
      <LineIcon name={icon} size={ICON} color={fColors.ink2} />
      <Text style={styles.lineText} lineBreakStrategyIOS="hangul-word">
        {lead ? <Text style={styles.lead}>{`${lead}  `}</Text> : null}
        {text}
      </Text>
    </View>
  );
}

/** 제목과 닫기 단추. 닫기는 바깥 누르기와 같다 — 화면 읽기로도 답하지 않고 나갈 수 있어야 한다 */
export function AiSheetHead({ title, onClose, drag }: { title: string; onClose: () => void; drag?: SheetDrag }) {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  const titleRef = useTitleFocus();
  const head = (
    <View style={styles.head}>
      <Text ref={titleRef} tabIndex={-1} style={[fType.subheading, styles.title]} accessibilityRole="header" lineBreakStrategyIOS="hangul-word">
        {title}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={AI_CONSENT_UI.close}
        onPress={onClose}
        style={({ pressed }) => [styles.close, pressed && styles.closePressed]}
      >
        <LineIcon name="close" size={ICON} color={fColors.ink2} />
      </Pressable>
    </View>
  );
  return drag ? (
    <SheetGrab drag={drag} gap={fSpace['2xs']}>
      {head}
    </SheetGrab>
  ) : (
    head
  );
}

/** 저장하지 못했을 때의 한 줄. 전역 토스트는 iOS에서 시트 뒤에 가려서 시트 안에 둔다 */
export function AiNote({ note }: { note: ConsentNote | null }) {
  const styles = useFStyles(makeStyles);
  const text = note ? AI_CONSENT_UI.note[note] : null;
  useEffect(() => {
    // accessibilityLiveRegion은 안드로이드와 웹만 읽는다
    if (text && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(text);
  }, [text]);
  return (
    <View accessibilityLiveRegion="polite">
      {text ? (
        <Text style={styles.body} lineBreakStrategyIOS="hangul-word">
          {text}
        </Text>
      ) : null}
    </View>
  );
}

const ICON = 20;
/** 한글을 낱말 가운데서 끊지 않는다 — 웹은 keep-all, iOS는 Text의 hangul-word */
export const KEEP_WORDS = Platform.OS === 'web' ? ({ wordBreak: 'keep-all' } as TextStyle) : null;

const makeStyles = ({ fColors, fType }: FLook) =>
  StyleSheet.create({
    root: {
      flexShrink: 1,
      gap: fSpace.sm,
    },
    fill: {
      flex: 1,
    },
    head: {
      minHeight: fLayout.hit,
      flexDirection: 'row',
      alignItems: 'center',
      gap: fSpace.xs,
    },
    title: {
      ...KEEP_WORDS,
      ...NO_OUTLINE,
      flex: 1,
    },
    close: {
      width: fLayout.hit,
      height: fLayout.hit,
      marginRight: -fSpace.sm,
      borderRadius: fRadius.pill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    closePressed: {
      backgroundColor: fColors.track,
    },
    listContent: {
      gap: fSpace.sm,
      paddingBottom: fSpace.xs,
    },
    block: {
      gap: fSpace.xs,
    },
    line: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: fSpace.xs,
    },
    to: {
      ...fType.bodyBold,
      ...KEEP_WORDS,
      flex: 1,
      // 아이콘(20)과 첫 줄 가운데를 맞춘다
      marginTop: -fSpace['3xs'],
    },
    item: {
      gap: fSpace['2xs'],
    },
    nextItem: {
      paddingTop: fSpace.xs,
      borderTopWidth: 1,
      borderTopColor: fColors.rule,
    },
    lineText: {
      ...fType.label,
      ...KEEP_WORDS,
      flex: 1,
      color: fColors.ink,
    },
    lead: {
      fontFamily: fFonts.bold,
      color: fColors.ink2,
    },
    body: {
      ...fType.label,
      ...KEEP_WORDS,
      color: fColors.ink,
    },
    small: {
      ...fType.caption,
      ...KEEP_WORDS,
      color: fColors.ink2,
    },
    policy: {
      flexDirection: 'row',
      marginLeft: -fSpace.sm,
    },
    footer: {
      gap: fSpace.xs,
    },
  });

import React, { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';

import { TextInput } from '@/components/common/ScaledText';
import { fFonts, fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';

import { LineIcon } from '@/components/f/LineIcon';

const MAX_LENGTH = 300;

interface SayLineProps {
  /** 보낸 뒤 true를 돌려주면 입력칸을 비운다 */
  onSend: (text: string) => Promise<boolean>;
  busy: boolean;
  /** 빈 칸 글·화면 읽기 이름 (첫 하루는 "방금까지 한 일"·"이따가 할 일") */
  placeholder?: string;
  label?: string;
}

/**
 * 아래 한 줄 입력 (시안 .say-line): 알약 입력칸(52) + 둥근 버튼(52).
 * 버튼은 늘 보내기 화살표다. 비어 있으면 흐려지기만 해서 글을 써도 줄이 움직이지 않는다. 키보드의 '보내기'로도 보낸다.
 */
export function SayLine({
  onSend,
  busy,
  placeholder = '오늘 한 일, 한 줄이면 충분해요',
  label = '오늘 한 일 한 줄',
}: SayLineProps) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const line = text.trim();
  const empty = !line;

  const submit = async () => {
    if (empty || busy) return;
    if (await onSend(line)) setText('');
  };

  return (
    <View style={styles.row}>
      <View style={styles.field}>
        {/* 포커스 고리 (시안 outline 2px, 2px 띄움) — 늘 그려 두고 색만 바꾼다 */}
        <View style={[styles.ring, focused && styles.ringOn]} />
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={placeholder}
          placeholderTextColor={fColors.muted}
          accessibilityLabel={label}
          maxLength={MAX_LENGTH}
          editable={!busy}
          returnKeyType="send"
          submitBehavior="blurAndSubmit"
          onSubmitEditing={submit}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          autoComplete="off"
          style={styles.input}
        />
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="보내기"
        accessibilityState={{ disabled: empty || busy, busy }}
        disabled={empty || busy}
        onPress={submit}
        style={({ pressed }) => [styles.round, pressed && styles.roundPressed, empty && !busy && styles.roundDisabled]}
      >
        {busy ? (
          <ActivityIndicator color={fColors.onSolid} />
        ) : (
          <LineIcon name="send" size={24} color={fColors.onSolid} />
        )}
      </Pressable>
    </View>
  );
}

/** 시안 .say-line: 입력칸·버튼 높이 */
const LINE_H = 52;
/** 포커스 고리: 절대 위치는 테두리 안쪽에서 잰다 — 테두리 1 + 띄움 2 + 고리 2 */
const RING_GAP = 5;

const makeStyles = ({ fColors }: FLook) => StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
    paddingVertical: fSpace.sm,
    paddingHorizontal: fSpace.md,
  },
  field: {
    flex: 1,
    height: LINE_H,
    borderRadius: fRadius.pill,
    borderWidth: 1,
    borderColor: fColors.muted,
    backgroundColor: fColors.card,
  },
  ring: {
    position: 'absolute',
    top: -RING_GAP,
    bottom: -RING_GAP,
    left: -RING_GAP,
    right: -RING_GAP,
    borderRadius: fRadius.pill,
    borderWidth: 2,
    borderColor: 'transparent',
    pointerEvents: 'none',
  },
  ringOn: {
    borderColor: fColors.focus,
  },
  input: {
    flex: 1,
    paddingHorizontal: fSpace.md,
    fontFamily: fFonts.body,
    fontSize: 16,
    color: fColors.ink,
    // 웹 기본 포커스 고리를 지운다 — 포커스는 바깥 고리(ring)가 보여 준다
    ...Platform.select({ web: { outlineStyle: 'solid' as const, outlineWidth: 0 }, default: {} }),
  },
  round: {
    width: LINE_H,
    height: LINE_H,
    borderRadius: LINE_H / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: fColors.solid,
  },
  roundPressed: {
    backgroundColor: fColors.ink2,
    transform: [{ scale: 0.96 }],
  },
  // FButton의 disabled와 같은 흐림
  roundDisabled: {
    opacity: 0.55,
  },
});

/** 입력 줄 전체 높이 (스크롤 아래 여백용) */
export const SAY_LINE_HEIGHT = LINE_H + fSpace.sm * 2;

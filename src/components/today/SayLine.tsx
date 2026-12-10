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
  /** 음성 입력은 아직 없다 — 눌러도 안내만 */
  onMic: () => void;
  busy: boolean;
  /** 빈 칸 글·화면 읽기 이름 (첫 하루는 "방금까지 한 일"·"이따가 할 일") */
  placeholder?: string;
  label?: string;
}

/**
 * 아래 한 줄 입력 (시안 .say-line): 알약 입력칸(52) + 둥근 버튼(52).
 * 비어 있으면 마이크, 한 글자라도 쓰면 같은 자리가 보내기 화살표로 바뀐다. 키보드의 '보내기'로도 보낸다.
 */
export function SayLine({
  onSend,
  onMic,
  busy,
  placeholder = '오늘 한 일, 한 줄이면 충분해요',
  label = '오늘 한 일 한 줄',
}: SayLineProps) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const line = text.trim();

  const submit = async () => {
    if (!line || busy) return;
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
        accessibilityLabel={line ? '보내기' : '말로 남기기'}
        accessibilityState={{ disabled: busy, busy }}
        disabled={busy}
        onPress={line ? submit : onMic}
        style={({ pressed }) => [styles.round, pressed && styles.roundPressed]}
      >
        {busy ? (
          <ActivityIndicator color={fColors.onSolid} />
        ) : (
          <LineIcon name={line ? 'send' : 'mic'} size={24} color={fColors.onSolid} />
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
});

/** 입력 줄 전체 높이 (스크롤 아래 여백용) */
export const SAY_LINE_HEIGHT = LINE_H + fSpace.sm * 2;

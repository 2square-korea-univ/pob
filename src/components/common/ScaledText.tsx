/**
 * 앱의 모든 글은 이 Text·TextInput으로 그린다 — 기기 글자 크기를 FONT_SCALE_MAX(1.35배)까지만 따른다 (theme/fontScale.ts).
 * react-native의 Text·TextInput을 바로 가져오면 린트가 막는다. 한 자리에서 다르게 하려면 maxFontSizeMultiplier를 넘긴다.
 */
import React from 'react';
import { Platform, Text as RNText, TextInput as RNTextInput } from 'react-native';

import { FONT_SCALE_MAX } from '@/theme/fontScale';

export function Text(props: React.ComponentPropsWithRef<typeof RNText>) {
  return <RNText maxFontSizeMultiplier={FONT_SCALE_MAX} {...props} />;
}

/** 안드로이드 입력칸은 위아래 여백을 기본으로 가져서, 40~44pt 칸에서는 글이 위아래로 잘린다 */
const NO_DEFAULT_PADDING = Platform.OS === 'android' ? { paddingVertical: 0 } : null;

function ScaledTextInput({ style, ...props }: React.ComponentPropsWithRef<typeof RNTextInput>) {
  return <RNTextInput maxFontSizeMultiplier={FONT_SCALE_MAX} {...props} style={[NO_DEFAULT_PADDING, style]} />;
}

/** TextInput.State(지금 입력 중인 칸 찾기)는 react-native 그대로 */
export const TextInput = Object.assign(ScaledTextInput, { State: RNTextInput.State });

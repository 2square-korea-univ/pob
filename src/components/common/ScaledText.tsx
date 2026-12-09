/**
 * 앱의 모든 글은 이 Text·TextInput으로 그린다 — 기기 글자 크기를 FONT_SCALE_MAX(1.35배)까지만 따른다 (theme/fontScale.ts).
 * react-native의 Text·TextInput을 바로 가져오면 린트가 막는다. 한 자리에서 다르게 하려면 maxFontSizeMultiplier를 넘긴다.
 */
import React from 'react';
import { Text as RNText, TextInput as RNTextInput } from 'react-native';

import { FONT_SCALE_MAX } from '@/theme/fontScale';

export function Text(props: React.ComponentPropsWithRef<typeof RNText>) {
  return <RNText maxFontSizeMultiplier={FONT_SCALE_MAX} {...props} />;
}

function ScaledTextInput(props: React.ComponentPropsWithRef<typeof RNTextInput>) {
  return <RNTextInput maxFontSizeMultiplier={FONT_SCALE_MAX} {...props} />;
}

/** TextInput.State(지금 입력 중인 칸 찾기)는 react-native 그대로 */
export const TextInput = Object.assign(ScaledTextInput, { State: RNTextInput.State });

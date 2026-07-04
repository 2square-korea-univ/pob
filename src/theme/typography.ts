import { TextStyle } from 'react-native';
import { colors } from './colors';

/**
 * 타이포그래피 스케일.
 * 시스템 한글 산세리프(Apple SD Gothic Neo / Roboto)를 그대로 사용하고,
 * 한글 가독성을 위해 본문 line-height는 넉넉하게 잡는다.
 */
export const typography = {
  display: {
    fontSize: 26,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: 0.2,
  } as TextStyle,
  title: {
    fontSize: 21,
    fontWeight: '800',
    color: colors.textPrimary,
    lineHeight: 30,
  } as TextStyle,
  heading: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.textPrimary,
    lineHeight: 24,
  } as TextStyle,
  subheading: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
    lineHeight: 22,
  } as TextStyle,
  body: {
    fontSize: 15,
    fontWeight: '400',
    color: colors.textPrimary,
    lineHeight: 24,
  } as TextStyle,
  bodySmall: {
    fontSize: 13,
    fontWeight: '400',
    color: colors.textSecondary,
    lineHeight: 20,
  } as TextStyle,
  caption: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textSecondary,
    lineHeight: 17,
  } as TextStyle,
  tiny: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
    lineHeight: 15,
  } as TextStyle,
} as const;

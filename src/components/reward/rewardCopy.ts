import { Platform, type TextStyle } from 'react-native';

import { XP_BOOST_DAYS, XP_BOOST_MULTIPLIER } from '../../../packages/shared/src';

/**
 * 첫 레벨업 선물 화면의 글 (GAME_SYSTEM 24절). 물건 이름·설명은 테마(ThemeText.keepsakes)에 있다.
 * 윤슬의 말은 튜토리얼 말풍선과 같은 반말 한 줄.
 */
export const REWARD_SAY = {
  /** 막 Lv 2가 됐으면 레벨을 함께 (오늘 탭 선물 상자로 늦게 여는 사람은 그냥) */
  open: (level: number) => (level === 2 ? `Lv 2! 선물이야` : '선물이야!'),
  coat: '따뜻해!',
  held: '로그인하면 버프 시작!',
  boost: `${XP_BOOST_DAYS}일 동안 경험치 ${XP_BOOST_MULTIPLIER}배!`,
  invite: '친구도 불러 볼까?',
  later: '선물은 오늘 탭에 둘게',
};

/** 버프권 칩: "경험치 ×1.5" */
export const BOOST_CHIP = `경험치 ×${XP_BOOST_MULTIPLIER}`;

/** 한글을 낱말 가운데서 끊지 않는다 ("아공간 주 / 머니") — 웹은 keep-all, iOS는 Text의 hangul-word */
export const KEEP_WORDS = Platform.OS === 'web' ? ({ wordBreak: 'keep-all' } as TextStyle) : null;

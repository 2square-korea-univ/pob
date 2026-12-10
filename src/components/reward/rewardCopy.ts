import { XP_BOOST_DAYS, XP_BOOST_MULTIPLIER } from '../../../packages/shared/src';

/**
 * 첫 레벨업 선물 화면의 글 (GAME_SYSTEM 24절). 물건 이름·설명은 테마(ThemeText.keepsakes)에 있다.
 * 윤슬의 말은 튜토리얼 말풍선과 같은 반말 한 줄.
 */
export const REWARD_SAY = {
  open: (level: number) => `Lv ${level}! 선물이야`,
  coat: '따뜻해!',
  held: '로그인하면 버프 시작!',
  boost: `${XP_BOOST_DAYS}일 동안 경험치 ${XP_BOOST_MULTIPLIER}배!`,
  invite: '친구도 불러 볼까?',
  later: '선물은 오늘 탭에 둘게',
};

/** 버프권 칩: "경험치 ×1.5" */
export const BOOST_CHIP = `경험치 ×${XP_BOOST_MULTIPLIER}`;

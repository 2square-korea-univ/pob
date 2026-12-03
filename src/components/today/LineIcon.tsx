import React from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { fColors } from '@/theme/f';

/**
 * 시안 F의 선 아이콘 (today.html·result.html의 <symbol>을 그대로 옮김).
 * 24 격자, 선 굵기 1.75, 둥근 끝. 오늘·기록 결과 화면에서만 쓴다.
 */
export type LineIconName = 'mic' | 'calendar' | 'close' | 'chev' | 'lock' | 'share' | 'route' | 'send' | 'shield';

export function LineIcon({
  name,
  size = 20,
  color = fColors.ink,
}: {
  name: LineIconName;
  size?: number;
  color?: string;
}) {
  const stroke = { stroke: color, strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' } as const;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      {SHAPES[name](stroke)}
    </Svg>
  );
}

type Stroke = {
  stroke: string;
  strokeWidth: number;
  strokeLinecap: 'round';
  strokeLinejoin: 'round';
  fill: 'none';
};

const SHAPES: Record<LineIconName, (s: Stroke) => React.ReactNode> = {
  mic: (s) => (
    <>
      <Rect x={9} y={3} width={6} height={11} rx={3} {...s} />
      <Path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" {...s} />
    </>
  ),
  calendar: (s) => (
    <>
      <Rect x={4} y={5} width={16} height={16} rx={2} {...s} />
      <Path d="M4 10h16M9 3v4M15 3v4" {...s} />
    </>
  ),
  close: (s) => <Path d="M6 6l12 12M18 6L6 18" {...s} />,
  chev: (s) => <Path d="M9 5l7 7-7 7" {...s} />,
  lock: (s) => (
    <>
      <Rect x={5} y={11} width={14} height={10} rx={2} {...s} />
      <Path d="M8 11V8a4 4 0 0 1 8 0v3" {...s} />
    </>
  ),
  share: (s) => <Path d="M12 15V3.5M7.5 8L12 3.5 16.5 8M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" {...s} />,
  route: (s) => (
    <>
      <Circle cx={6} cy={18.5} r={2} {...s} />
      <Circle cx={18} cy={5.5} r={2} {...s} />
      <Path d="M8 18.5h6.5a3 3 0 0 0 0-6h-5a3 3 0 0 1 0-6H16" {...s} />
    </>
  ),
  // 시안에는 없다: 한 줄을 쓰면 마이크 자리가 보내기로 바뀐다
  send: (s) => <Path d="M12 19V5M5.5 11.5L12 5l6.5 6.5" {...s} />,
  // 시안에는 없다: 공유 전 안내
  shield: (s) => <Path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" {...s} />,
};

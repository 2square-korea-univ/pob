/**
 * 시안 F의 선 아이콘 — today·result·planner·connect.html의 <symbol> 경로 그대로.
 * 24 격자, 선 굵기 1.75, 둥근 끝. 탭바는 Ionicons를 쓴다.
 * 장식 아이콘이라 옆 글자가 뜻을 말한다. 숨김 표시는 Svg가 아니라 감싼 View에 둔다(웹에서 DOM 속성으로 새지 않게).
 */
import React from 'react';
import { View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { useF } from '@/theme/surface';

type Shape =
  | { d: string }
  | { cx: number; cy: number; r: number }
  | { x: number; y: number; w: number; h: number; rx: number };

const SHAPES = {
  // 오늘·기록 결과 (mic은 지금 노래 취미 아이콘으로만 쓴다)
  mic: [{ x: 9, y: 3, w: 6, h: 11, rx: 3 }, { d: 'M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7' }],
  calendar: [{ x: 4, y: 5, w: 16, h: 16, rx: 2 }, { d: 'M4 10h16M9 3v4M15 3v4' }],
  close: [{ d: 'M6 6l12 12M18 6L6 18' }],
  chev: [{ d: 'M9 5l7 7-7 7' }],
  lock: [{ x: 5, y: 11, w: 14, h: 10, rx: 2 }, { d: 'M8 11V8a4 4 0 0 1 8 0v3' }],
  share: [{ d: 'M12 15V3.5M7.5 8L12 3.5 16.5 8M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6' }],
  route: [{ cx: 6, cy: 18.5, r: 2 }, { cx: 18, cy: 5.5, r: 2 }, { d: 'M8 18.5h6.5a3 3 0 0 0 0-6h-5a3 3 0 0 1 0-6H16' }],
  // 시안에 없다: 한 줄 입력의 보내기 / 공유 전 안내
  send: [{ d: 'M12 19V5M5.5 11.5L12 5l6.5 6.5' }],
  shield: [{ d: 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z' }],
  // 계획
  music: [{ d: 'M9 17.5V5.5l10.5-2v12' }, { cx: 6.5, cy: 17.5, r: 2.5 }, { cx: 17, cy: 15.5, r: 2.5 }],
  pot: [{ d: 'M4.5 11h15v3a6 6 0 0 1-6 6h-3a6 6 0 0 1-6-6zM2.5 11h19M9.5 7.5c0-1 1-1.5 1-2.5M14 7.5c0-1 1-1.5 1-2.5' }],
  leaf: [{ d: 'M5 19C5 11 10 6 19.5 5 19.5 14 14.5 19 6 19zM5 19c3-4 6-7 9.5-9.5' }],
  moon: [{ d: 'M19.5 14.5A7.8 7.8 0 1 1 9.5 4.5a6.2 6.2 0 0 0 10 10z' }],
  clock: [{ cx: 12, cy: 12, r: 8.5 }, { d: 'M12 7.5V12l3 2' }],
  cup: [{ d: 'M6 4h12v4a6 6 0 0 1-12 0zM12 14v4M8 20.5h8' }],
  chat: [{ d: 'M4 5h16v11H9.5L4 20z' }],
  sun: [
    { cx: 12, cy: 12, r: 4 },
    { d: 'M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6' },
  ],
  pen: [{ d: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4' }],
  check: [{ d: 'M5 12.5l4.5 4.5L19 7.5' }],
  // 퀘스트 (다음 걸음의 깃발)
  flag: [{ d: 'M6 21V3.5M6 4.5h11l-2.5 4 2.5 4H6' }],
  people: [
    { cx: 9, cy: 8.5, r: 3.2 },
    { d: 'M3 19.5c0-3.3 2.7-5.2 6-5.2s6 1.9 6 5.2' },
    { cx: 17, cy: 9.5, r: 2.4 },
    { d: 'M16.5 14.4c2.6.1 4.5 1.7 4.5 4.6' },
  ],
  book: [{ d: 'M3 5h6a3 3 0 0 1 3 3v12a2 2 0 0 0-2-2H3zM21 5h-6a3 3 0 0 0-3 3v12a2 2 0 0 1 2-2h7z' }],
  cloud: [{ d: 'M7.5 18.5h9.5a4 4 0 0 0 .6-8 5.6 5.6 0 0 0-10.9 1.7A3.2 3.2 0 0 0 7.5 18.5z' }],
  // 광장
  pin: [{ d: 'M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z' }, { cx: 12, cy: 9.5, r: 2.5 }],
  spark: [{ d: 'M11 3l1.9 5.6L18.5 10.5l-5.6 1.9L11 18l-1.9-5.6L3.5 10.5l5.6-1.9zM18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z' }],
  plus: [{ d: 'M12 5v14M5 12h14' }],
  tag: [{ d: 'M3.5 11.5V3.5h8l9 9-8 8z' }, { cx: 7.8, cy: 7.8, r: 1.5 }],
  cap: [{ d: 'M2.5 9.5L12 5l9.5 4.5L12 14zM6.5 11.5v4.5c0 1.5 2.5 3 5.5 3s5.5-1.5 5.5-3v-4.5M21.5 9.5v5' }],
} satisfies Record<string, Shape[]>;

export type LineIconName = keyof typeof SHAPES;

export function LineIcon({
  name,
  size = 20,
  color,
}: {
  name: LineIconName;
  size?: number;
  color?: string;
}) {
  const { fColors } = useF();
  const stroke = { fill: 'none', stroke: color ?? fColors.ink, strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  return (
    <View style={{ width: size, height: size, pointerEvents: 'none' }} aria-hidden>
      <Svg width={size} height={size} viewBox="0 0 24 24">
        {(SHAPES[name] as readonly Shape[]).map((s, i) => {
          if ('d' in s) return <Path key={i} d={s.d} {...stroke} />;
          if ('r' in s) return <Circle key={i} cx={s.cx} cy={s.cy} r={s.r} {...stroke} />;
          return <Rect key={i} x={s.x} y={s.y} width={s.w} height={s.h} rx={s.rx} {...stroke} />;
        })}
      </Svg>
    </View>
  );
}

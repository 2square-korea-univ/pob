/**
 * 계획 화면 선 아이콘 — 시안 F planner.html의 <symbol> 경로 그대로 (24 격자, 선 1.75, 둥근 끝).
 */
import React from 'react';
import Svg, { Circle, Path } from 'react-native-svg';

import type { PlanIconName } from '@/data/planMock';

type Shape = { d: string } | { cx: number; cy: number; r: number };

const SHAPES: Record<PlanIconName, Shape[]> = {
  music: [{ d: 'M9 17.5V5.5l10.5-2v12' }, { cx: 6.5, cy: 17.5, r: 2.5 }, { cx: 17, cy: 15.5, r: 2.5 }],
  pot: [{ d: 'M4.5 11h15v3a6 6 0 0 1-6 6h-3a6 6 0 0 1-6-6zM2.5 11h19M9.5 7.5c0-1 1-1.5 1-2.5M14 7.5c0-1 1-1.5 1-2.5' }],
  route: [{ cx: 6, cy: 18.5, r: 2 }, { cx: 18, cy: 5.5, r: 2 }, { d: 'M8 18.5h6.5a3 3 0 0 0 0-6h-5a3 3 0 0 1 0-6H16' }],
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
  people: [
    { cx: 9, cy: 8.5, r: 3.2 },
    { d: 'M3 19.5c0-3.3 2.7-5.2 6-5.2s6 1.9 6 5.2' },
    { cx: 17, cy: 9.5, r: 2.4 },
    { d: 'M16.5 14.4c2.6.1 4.5 1.7 4.5 4.6' },
  ],
  book: [{ d: 'M3 5h6a3 3 0 0 1 3 3v12a2 2 0 0 0-2-2H3zM21 5h-6a3 3 0 0 0-3 3v12a2 2 0 0 1 2-2h7z' }],
  cloud: [{ d: 'M7.5 18.5h9.5a4 4 0 0 0 .6-8 5.6 5.6 0 0 0-10.9 1.7A3.2 3.2 0 0 0 7.5 18.5z' }],
};

export function PlanIcon({ name, size = 20, color }: { name: PlanIconName; size?: number; color: string }) {
  const stroke = { fill: 'none', stroke: color, strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {SHAPES[name].map((s, i) =>
        'd' in s ? <Path key={i} d={s.d} {...stroke} /> : <Circle key={i} cx={s.cx} cy={s.cy} r={s.r} {...stroke} />,
      )}
    </Svg>
  );
}

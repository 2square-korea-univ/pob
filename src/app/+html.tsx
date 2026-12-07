import { ScrollViewStyleReset } from 'expo-router/html';
import React, { type PropsWithChildren } from 'react';

import { firstPaintScript, type FirstPaintColors } from '@/theme/firstPaint';
import { getThemePack, THEME_LOOKS } from '@/theme/packs';
import { lookOf } from '@/theme/surface';

/**
 * 웹 페이지 틀 (정적 렌더링 때만 돈다). expo-router 기본 틀에 첫 칠 스크립트 하나를 더했다 —
 * 앱이 뜨기 전의 빈 바탕을 흰색 대신 앱 첫 그림과 같은 바탕(고른 테마 × 지금 때)으로 (src/theme/firstPaint.ts).
 */

/** 테마마다 낮·밤 화면 바탕 — 앱이 그리는 것과 같은 값(lookOf) */
function firstPaintColors(): FirstPaintColors {
  const colors: FirstPaintColors = {};
  for (const look of Object.values(THEME_LOOKS)) {
    if (!look) continue;
    colors[look.id] = {
      day: lookOf(look, 'day', 'day').fColors.paper,
      night: lookOf(look, 'night', 'night').fColors.paper,
    };
  }
  return colors;
}

const FIRST_PAINT = firstPaintScript(firstPaintColors(), getThemePack(null).id, __DEV__);

export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="ko">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />
        <ScrollViewStyleReset />
        <script dangerouslySetInnerHTML={{ __html: FIRST_PAINT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}

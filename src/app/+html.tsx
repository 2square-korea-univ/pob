import { ScrollViewStyleReset } from 'expo-router/html';
import React, { type PropsWithChildren } from 'react';

import { loginReturnScript } from '@/api/webLogin';
import { firstPaintScript, type FirstPaintColors } from '@/theme/firstPaint';
import { getThemePack, THEME_LOOKS } from '@/theme/packs';
import { lookOf } from '@/theme/surface';
import { webUpdateScript } from '@/utils/webUpdate';

/**
 * 웹 페이지 틀 (정적 렌더링 때만 돈다). expo-router 기본 틀에 더한 것:
 * - 첫 칠 스크립트 — 앱이 뜨기 전의 빈 바탕을 흰색 대신 앱 첫 그림과 같은 바탕(고른 테마 × 지금 때)으로 (src/theme/firstPaint.ts).
 * - 홈 화면에 추가하는 웹 앱(PWA) — manifest·아이콘(public/, scripts/pwa/make_icons.py), 꽉 찬 화면, iOS 상태 막대·이름.
 * - 새 버전 확인 — 오래 가려졌다가 다시 보일 때 새 버전이면 새로 연다 (src/utils/webUpdate.ts, 운영 빌드만).
 * - 로그인에서 돌아온 주소 — 앱보다 먼저 주소창의 토큰·코드를 옮겨 두고 지운다 (src/api/webLogin.ts).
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
const DAY_PAPER = firstPaintColors()[getThemePack(null).id]!.day;

export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="ko">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover" />
        <meta name="description" content="한 줄 일상 기록이 아늑한 판타지 모험 일지가 되는 곳" />
        <meta name="theme-color" content={DAY_PAPER} />
        <meta name="application-name" content="하루던전" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="하루던전" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
        <ScrollViewStyleReset />
        <script dangerouslySetInnerHTML={{ __html: loginReturnScript() }} />
        <script dangerouslySetInnerHTML={{ __html: FIRST_PAINT }} />
        {__DEV__ ? null : <script dangerouslySetInnerHTML={{ __html: webUpdateScript() }} />}
      </head>
      <body>{children}</body>
    </html>
  );
}

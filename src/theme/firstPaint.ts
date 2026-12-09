import { sceneLightOf, sceneTimeAt } from '../../packages/shared/src';
import type { SurfaceMode } from './palette';

/**
 * 첫 화면 (2026-12-08) — 앱을 열 때 처음 비치는 색을 앱 첫 그림의 바탕과 잇는다.
 *
 * - iOS·Android: 네이티브 스플래시(app.json expo-splash-screen)는 그림 한 장이라 기기 모드(밝은·다크)만 안다.
 *   시각도, 고른 테마도 모른다. 그래서 노말 낮·밤 바탕 + 가운데 노말 윤슬로 두고, JS가 뜨자마자
 *   BootSplash(src/components/common/BootSplash.tsx)가 같은 모양으로 이어받아 고른 테마 × 지금 때의 바탕으로 옮긴다.
 * - 웹: 스플래시가 없다. HTML 머리의 짧은 스크립트(src/app/+html.tsx)가 첫 칠 전에 같은 규칙으로 바탕색을 고른다.
 *
 * 순수 TS다 (RN을 부르지 않는다) — 서버 테스트가 app.json과 이 값을 맞춰 본다 (server/tests/surfaces.test.ts).
 */

/** 기기에 적어 두는 마지막 테마 id (앱은 AsyncStorage, 웹은 같은 이름의 localStorage) */
export const LAST_THEME_KEY = 'haru.theme.id';

/** 네이티브 스플래시의 윤슬 크기(pt) — app.json `imageWidth`와 같아야 BootSplash가 같은 자리에 그린다 */
export const SPLASH_HERO_PT = 160;

/** 시각(0–23)마다 밤 바탕인지 — 장면 때 고르기(packages/shared scene.ts)와 같은 표 */
export const NIGHT_BY_HOUR: readonly boolean[] = Array.from({ length: 24 }, (_, h) => sceneLightOf(sceneTimeAt(h)) === 'night');

/** 테마 id → 낮·밤 화면 바탕(page) */
export type FirstPaintColors = Record<string, Record<SurfaceMode, string>>;

/**
 * 웹 첫 칠 스크립트 — HTML 머리에서 앱보다 먼저 돈다. 마지막 테마(localStorage), 지금 시각(개발 중이면 ?hour=),
 * 브라우저 다크 모드로 앱 첫 그림과 같은 바탕색을 html·body에 칠한다. 못 읽으면 노말 낮 바탕.
 * 같은 색을 theme-color에도 넣는다 — 홈 화면 웹 앱(iOS)의 상태 막대와 브라우저 테두리가 바탕과 잇게 (뒤로는 surface.tsx가 맞춘다).
 */
export function firstPaintScript(colors: FirstPaintColors, defaultThemeId: string, dev: boolean): string {
  const night = NIGHT_BY_HOUR.map((n) => (n ? 1 : 0));
  return `(function(){try{
var C=${JSON.stringify(colors)},N=${JSON.stringify(night)},t=null;
try{t=localStorage.getItem(${JSON.stringify(LAST_THEME_KEY)})}catch(e){}
if(!t||!C[t])t=${JSON.stringify(defaultThemeId)};
var h=new Date().getHours();
${dev ? 'var q=/[?&]hour=([0-9]{1,2})(?:&|$)/.exec(location.search);if(q&&+q[1]<24)h=+q[1];' : ''}
var d=!!(window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches);
var c=C[t][N[h]||d?'night':'day'];
var s=document.createElement('style');s.id='first-paint';s.textContent='html,body{background-color:'+c+'}';
document.head.appendChild(s);
var m=document.querySelector&&document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute('content',c);
}catch(e){}})();`;
}

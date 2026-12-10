/**
 * 넓은 화면의 웹 (2026-12-10 오너 결정: "처음엔 모바일 뷰로 통일") — 앱 전체를 폰 폭 한 줄로 가운데에 두고 바깥은 바탕색만.
 *
 * 한 줄 폭은 가장 큰 아이폰(440pt) 폭까지라서, 홈 화면에 추가한 웹 앱(PWA)과 폰 브라우저에서는 전처럼 화면을 꽉 채운다.
 * 앱(iOS·안드로이드)은 한 줄로 묶지 않는다. 화면 폭으로 그림 크기를 정하는 자리는 창 폭 대신 이 한 줄 폭을 쓴다
 * (`useAppWidth`, src/components/common/AppColumn.tsx). RN에 기대지 않아 서버 검사가 바로 부른다.
 */
export const APP_COLUMN_MAX = 440;

/** 그림·장면 크기를 정할 폭: 웹은 창 폭과 한 줄 폭 중 좁은 것, 앱은 창 폭 그대로 */
export function appColumnWidth(windowWidth: number, web: boolean): number {
  return web ? Math.min(windowWidth, APP_COLUMN_MAX) : windowWidth;
}

/** 한 줄 양옆 테두리 (pt) — 바깥에 바탕이 드러날 때만 긋고, 한 줄 폭은 그대로 둔다 */
export const COLUMN_EDGE = 1;

/** 한 줄 바깥에 바탕이 드러나는지 (창이 한 줄과 양옆 테두리보다 넓은 웹) */
export function columnFramed(windowWidth: number, web: boolean): boolean {
  return web && windowWidth >= APP_COLUMN_MAX + 2 * COLUMN_EDGE;
}

/**
 * 광장 요청이 실패했을 때 보일 말. 분당 제한(서버 429 rate_limited)이면 지금 테마의 광장 말
 * (ThemeText.plaza.tooFast — 노말 "광장이 붐비는 중 · 잠시 뒤 다시")을 쓴다. 서버의 기본 안내
 * "모험이 너무 빨라요!"는 기록 쓰기의 말이라 신고·연락 중에 "모험"이 나오지 않게 (2026-12-10 오너 결정).
 * RN에 기대지 않는 모듈이라 서버 검사(server/tests/plazaMessage.test.ts)가 바로 부른다.
 */
import { userMessage } from '../../api/http';
import { ApiError } from '../../api/session';
import type { ThemeText } from '../../../packages/shared/src';

/** 분당 제한에 걸렸다 */
export function isTooFast(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'rate_limited';
}

/** 서버 안내를 그대로 보이던 자리(글 올리기·연락하기)의 말: 분당 제한이면 광장 말, 아니면 보통 안내 */
export function plazaErrorMessage(error: unknown, fallback: string, text: Pick<ThemeText, 'plaza'>): string {
  return isTooFast(error) ? text.plaza.tooFast : userMessage(error, fallback);
}

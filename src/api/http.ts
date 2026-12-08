import { ApiError, type Send } from './session';

/**
 * 서버에 한 번 보내기 — 시간 초과·닿지 않음·오류 응답을 화면에 보여도 되는 오류로 바꾼다.
 * React Native에 기대지 않는다(fetch를 받는다) — 서버 시험이 "닿지 않음"과 "시간 초과"를 흉내 낸다.
 */

/** 서버에 닿지 못했을 때 화면에 보이는 말. 브라우저·기기의 원문("Failed to fetch", "Network request failed")은 보이지 않는다 */
export const NETWORK_COPY = {
  offline: '서버에 닿지 않아요. 연결을 확인하고 다시 해 주세요.',
  timeout: '서버가 답하지 않아요. 잠시 뒤에 다시 해 주세요.',
} as const;

/**
 * 서버에 닿지 못했다(연결 없음·서버 꺼짐) 또는 답을 기다리다 끝났다. ApiError가 아니다 — 앱은 이것을 "서버가 거절함"이
 * 아니라 "아직 닿지 않음"으로 보고 쌓아 둔 일을 지우지 않는다.
 */
export class NetworkError extends Error {
  constructor(public reason: keyof typeof NETWORK_COPY) {
    super(NETWORK_COPY[reason]);
    this.name = 'NetworkError';
  }
}

/**
 * 오류를 화면에 보일 한 줄로. 서버가 준 안내(4xx의 message)와 닿지 못함은 그대로, 나머지(서버 오류 5xx, 앱 안의 오류,
 * 기기 원문 오류)는 부르는 쪽의 말(fallback)로 — 영어 원문이나 "요청 실패 (500)" 같은 말이 화면에 나오지 않게.
 */
export function userMessage(error: unknown, fallback: string): string {
  if (error instanceof NetworkError) return error.message;
  if (error instanceof ApiError && error.status >= 400 && error.status < 500 && error.code !== 'http_error') return error.message;
  return fallback;
}

type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string; signal: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export function createSend({
  baseUrl,
  fetch,
  timeoutMs,
}: {
  baseUrl: string;
  fetch: FetchLike;
  timeoutMs: number;
}): Send {
  return async (path, init) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? timeoutMs);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (init.token) headers.Authorization = `Bearer ${init.token}`;
      let res: Awaited<ReturnType<FetchLike>>;
      try {
        res = await fetch(`${baseUrl}${path}`, {
          method: init.method ?? 'GET',
          headers,
          body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
          signal: controller.signal,
        });
      } catch {
        // fetch는 닿지 못하면 TypeError(웹 "Failed to fetch", iOS "Network request failed"), 시간 초과면 AbortError를 던진다
        throw new NetworkError(controller.signal.aborted ? 'timeout' : 'offline');
      }
      if (!res.ok) {
        let code = 'http_error';
        let message = `요청 실패 (${res.status})`;
        try {
          const data = (await res.json()) as { error?: { code?: string; message?: string } };
          code = data.error?.code ?? code;
          message = data.error?.message ?? message;
        } catch {
          // JSON이 아닌 에러 응답 — 기본 메시지 유지
        }
        throw new ApiError(code, message, res.status);
      }
      try {
        return await res.json();
      } catch (error) {
        // 본문을 받다가 시간이 다 됐거나 연결이 끊겼다. 본문이 JSON이 아니면(SyntaxError) 그대로 던진다
        if (controller.signal.aborted) throw new NetworkError('timeout');
        if (error instanceof TypeError) throw new NetworkError('offline');
        throw error;
      }
    } finally {
      clearTimeout(timer);
    }
  };
}

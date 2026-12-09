import { describe, expect, it } from 'vitest';

import { NETWORK_COPY, NetworkError, createSend, userMessage } from '../../src/api/http.js';
import { ApiError, createSession, type StoredSession } from '../../src/api/session.js';

/**
 * 서버에 닿지 않을 때 화면에 브라우저·기기의 영어 원문 오류("Failed to fetch", "Network request failed")가 나오지 않는다
 * (2026-12-09 점검: 서버를 끈 채 광장 → 글 올리기를 누르면 "Failed to fetch"가 그대로 보였다).
 */

type FakeFetch = Parameters<typeof createSend>[0]['fetch'];

const json = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });

describe('보내기 — 닿지 않음과 시간 초과', () => {
  it.each(['Failed to fetch', 'Network request failed', 'Load failed'])('fetch가 "%s"로 던지면 한국어 안내', async (raw) => {
    const send = createSend({
      baseUrl: 'http://x',
      fetch: async () => {
        throw new TypeError(raw);
      },
      timeoutMs: 1000,
    });
    const error = await send('/plaza/me', {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NetworkError);
    expect((error as NetworkError).reason).toBe('offline');
    expect((error as Error).message).toBe(NETWORK_COPY.offline);
    expect((error as Error).message).not.toMatch(/[A-Za-z]/);
    // 서버가 거절한 것이 아니다 — 쌓아 둔 일을 지우는 판단(ApiError 4xx)에 걸리지 않는다
    expect(error).not.toBeInstanceOf(ApiError);
  });

  it('답이 없어 시간이 다 되면 "답하지 않아요"', async () => {
    const hang: FakeFetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')));
      });
    const send = createSend({ baseUrl: 'http://x', fetch: hang, timeoutMs: 20 });
    const error = await send('/plaza/me', {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NetworkError);
    expect((error as NetworkError).reason).toBe('timeout');
    expect((error as Error).message).toBe(NETWORK_COPY.timeout);
  });

  it('본문을 받다가 끊기면 닿지 않음', async () => {
    const send = createSend({
      baseUrl: 'http://x',
      fetch: async () => ({
        ok: true,
        status: 200,
        json: async () => {
          throw new TypeError('Network request failed');
        },
      }),
      timeoutMs: 1000,
    });
    await expect(send('/plaza/me', {})).rejects.toBeInstanceOf(NetworkError);
  });

  it('서버의 오류 응답은 그대로 ApiError (code·message·status)', async () => {
    const send = createSend({
      baseUrl: 'http://x',
      fetch: async () => json(429, { error: { code: 'rate_limited', message: '잠깐 쉬었다가 다시 해 주세요.' } }),
      timeoutMs: 1000,
    });
    const error = (await send('/plaza/posts', { method: 'POST', body: {} }).catch((e: unknown) => e)) as ApiError;
    expect(error).toBeInstanceOf(ApiError);
    expect([error.code, error.status, error.message]).toEqual(['rate_limited', 429, '잠깐 쉬었다가 다시 해 주세요.']);
  });
});

describe('화면에 보일 한 줄 (userMessage)', () => {
  const fallback = '올리지 못했어요. 잠시 뒤 다시 해 주세요.';

  it('닿지 않음·시간 초과는 그 안내', () => {
    expect(userMessage(new NetworkError('offline'), fallback)).toBe(NETWORK_COPY.offline);
    expect(userMessage(new NetworkError('timeout'), fallback)).toBe(NETWORK_COPY.timeout);
  });

  it('서버가 준 4xx 안내는 그대로', () => {
    expect(userMessage(new ApiError('blocked_text', '전화번호는 연락 칸에 적어 주세요.', 400), fallback)).toBe(
      '전화번호는 연락 칸에 적어 주세요.',
    );
  });

  it('원문 오류·서버 오류·본문 없는 오류 응답은 부르는 쪽의 말', () => {
    expect(userMessage(new TypeError('Failed to fetch'), fallback)).toBe(fallback);
    expect(userMessage(new TypeError('Network request failed'), fallback)).toBe(fallback);
    expect(userMessage(new SyntaxError('Unexpected token < in JSON'), fallback)).toBe(fallback);
    expect(userMessage(new ApiError('internal', 'Internal Server Error', 500), fallback)).toBe(fallback);
    expect(userMessage(new ApiError('http_error', '요청 실패 (404)', 404), fallback)).toBe(fallback);
    expect(userMessage('boom', fallback)).toBe(fallback);
  });
});

describe('세션 — 닿지 않으면 토큰을 지키고 새 계정을 만들지 않는다', () => {
  it('앱을 열 때 서버에 닿지 않으면 NetworkError를 던지고 기기의 토큰은 그대로', async () => {
    let stored: StoredSession | null = { token: 'a.eyJpYXQiOjB9.b', account: 'user-1' };
    const calls: string[] = [];
    const send = createSend({
      baseUrl: 'http://x',
      fetch: async (url) => {
        calls.push(url);
        throw new TypeError('Failed to fetch');
      },
      timeoutMs: 1000,
    });
    const session = createSession({
      store: {
        load: async () => stored,
        save: async (next) => {
          stored = next;
        },
        clear: async () => {
          stored = null;
        },
        archive: async () => {
          throw new Error('닿지 않을 때는 옛 토큰을 남길 일도 없다');
        },
      },
      send,
      now: () => 1000,
    });
    await expect(session.ensure()).rejects.toBeInstanceOf(NetworkError);
    expect(stored).toEqual({ token: 'a.eyJpYXQiOjB9.b', account: 'user-1' });
    expect(calls.some((u) => u.endsWith('/auth/anonymous'))).toBe(false);
  });
});

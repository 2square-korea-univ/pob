import type { Context, MiddlewareHandler } from 'hono';
import { routePath } from 'hono/route';

/**
 * 로그에 내보내도 되는 것만 고른다 (docs/OPERATIONS.md "상태 점검").
 *
 * 오류의 message는 쓰지 않는다: DB 오류(DrizzleQueryError)에는 SQL 값(기록 원문·닉네임)이, 머리글 오류에는 키가,
 * JSON 오류에는 본문 조각이 그대로 들어간다. 요청 주소도 쓰지 않는다: 초대 코드·기록 id가 주소에 있다.
 */

const SAFE_WORD = /^[A-Za-z0-9_-]{1,60}$/;
const safeWord = (value: unknown) => (typeof value === 'string' && SAFE_WORD.test(value) ? value : null);

/** 오류의 종류 — 이름과 code·kind·HTTP 상태만. 예: `DrizzleQueryError < SqliteError SQLITE_BUSY`, `OpenAiCallError quota 429` */
export function errorKind(error: unknown): string {
  const parts: string[] = [];
  for (let e = error; e instanceof Error && parts.length < 3; e = e.cause) {
    const { kind, code, status } = e as Error & { kind?: unknown; code?: unknown; status?: unknown };
    const words = [safeWord(e.name) ?? 'Error', safeWord(kind), safeWord(code), typeof status === 'number' ? status : null];
    parts.push(words.filter((w) => w !== null).join(' '));
  }
  return parts.join(' < ') || 'unknown';
}

/** 예상하지 못한 오류 — 종류와 코드 위치(스택 줄)만. 스택 앞에 붙는 message는 떼어 낸다 */
export function errorTrace(error: unknown): string {
  if (!(error instanceof Error) || !error.stack) return errorKind(error);
  const at = error.stack.indexOf(error.message);
  const frames = (at < 0 ? '' : error.stack.slice(at + error.message.length))
    .split('\n')
    .filter((line) => /^\s+at /.test(line))
    .slice(0, 8);
  return [errorKind(error), ...frames].join('\n');
}

/** 요청이 맞은 라우트 모양 (`/adventures/:id`). 실제 주소와 질의는 내보내지 않는다 */
const routeOf = (c: Context) => routePath(c, -1) || '/*';

/** 저절로 되풀이되는 길 (컨테이너가 30초마다, 앱마다 1분마다) — 로그를 채우고 5xx 비율을 옅게 하므로 뺀다 */
const PROBES = new Set(['/health', '/status', '/admin/status', '/features']);

/** 요청 한 줄 로그와 5xx 세기 */
export function requestLog(seen: (status: number) => void, log: ((line: string) => void) | null): MiddlewareHandler {
  return async (c, next) => {
    const started = performance.now();
    await next();
    const route = routeOf(c);
    if (PROBES.has(route)) return;
    seen(c.res.status);
    log?.(`${c.req.method} ${route} ${c.res.status} ${Math.round(performance.now() - started)}ms`);
  };
}

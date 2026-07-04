import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { z } from 'zod';

/**
 * 일관된 에러 응답 형태:
 * { error: { code, message, details? } }
 */
export function errorResponse(
  c: Context,
  status: ContentfulStatusCode,
  code: string,
  message: string,
  details?: unknown,
) {
  return c.json({ error: { code, message, ...(details !== undefined ? { details } : {}) } }, status);
}

/** zod로 요청 body를 검증하고, 실패 시 표준 에러 형태로 응답한다. */
export async function parseBody<T extends z.ZodType>(
  c: Context,
  schema: T,
): Promise<{ ok: true; data: z.infer<T> } | { ok: false; response: Response }> {
  let raw: unknown;
  const rawText = await c.req.text();
  if (rawText.trim() === '') {
    // 본문이 비어 있으면 undefined로 검증한다 — 스키마에 .default()가 있으면 여기서 적용된다.
    raw = undefined;
  } else {
    try {
      raw = JSON.parse(rawText);
    } catch {
      return {
        ok: false,
        response: errorResponse(c, 400, 'invalid_json', '요청 본문이 올바른 JSON이 아니에요.'),
      };
    }
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      response: errorResponse(
        c,
        400,
        'validation_error',
        '요청 형식이 올바르지 않아요.',
        parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      ),
    };
  }
  return { ok: true, data: parsed.data };
}

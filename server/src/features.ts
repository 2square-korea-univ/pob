import type { MiddlewareHandler } from 'hono';
import { readFeatures, type Feature, type Features } from '../../packages/shared/src/features.js';
import { errorResponse } from './errors.js';

const FEATURE_ENV = { social: 'FEATURE_SOCIAL', party: 'FEATURE_PARTY', guardian: 'FEATURE_GUARDIAN' } as const;

/** 환경변수 → 스위치. `on`만 켠다 (대소문자·앞뒤 빈칸은 봐준다). 다른 말이 적혀 있으면 끈 채로 알린다 */
export function featuresFromEnv(
  env: Partial<Record<(typeof FEATURE_ENV)[Feature], string>>,
  warn: (message: string) => void = (m) => console.warn(m),
): Features {
  const flags: Partial<Record<Feature, boolean>> = {};
  for (const [key, name] of Object.entries(FEATURE_ENV) as [Feature, (typeof FEATURE_ENV)[Feature]][]) {
    const value = env[name]?.trim().toLowerCase() ?? '';
    flags[key] = value === 'on';
    if (!['', 'on', 'off'].includes(value)) warn(`[env] ${name}은 on 또는 off만 알아듣는다 — 꺼 둔다`);
  }
  return readFeatures(flags);
}

export function requireFeature(features: Features, key: Feature): MiddlewareHandler {
  return async (c, next) => {
    if (!features[key]) return errorResponse(c, 404, 'feature_disabled', '지금은 열 수 없어요.');
    await next();
  };
}

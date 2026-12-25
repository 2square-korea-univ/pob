import type { MiddlewareHandler } from 'hono';
import type { Feature, Features } from '../../packages/shared/src/features.js';
import { errorResponse } from './errors.js';

export function requireFeature(features: Features, key: Feature): MiddlewareHandler {
  return async (c, next) => {
    if (!features[key]) return errorResponse(c, 404, 'feature_disabled', '지금은 열 수 없어요.');
    await next();
  };
}

import { NestExpressApplication } from '@nestjs/platform-express';

/**
 * Number of reverse proxies in front of the API. With 0, the default, X-Forwarded-For is ignored:
 * any client can send it.
 */
export function applyTrustProxy(app: NestExpressApplication, hops: unknown): void {
  // Express reads a string as a list of addresses, so the count must be a number.
  app.set('trust proxy', Number(hops) || 0);
}

export interface RateLimitConfig {
  ttlMs: number;
  userLimit: number;
  anonymousLimit: number;
  authLimit: number;
}

const DEFAULTS: RateLimitConfig = {
  ttlMs: 60_000,
  userLimit: 300,
  anonymousLimit: 60,
  authLimit: 5,
};

function positiveInt(raw: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

// Read on every call so limits follow the current environment (and tests can use small values).
export function getRateLimitConfig(env: NodeJS.ProcessEnv = process.env): RateLimitConfig {
  return {
    ttlMs: positiveInt(env.RATE_LIMIT_TTL_MS, DEFAULTS.ttlMs),
    userLimit: positiveInt(env.RATE_LIMIT_USER_LIMIT, DEFAULTS.userLimit),
    anonymousLimit: positiveInt(env.RATE_LIMIT_ANONYMOUS_LIMIT, DEFAULTS.anonymousLimit),
    authLimit: positiveInt(env.RATE_LIMIT_AUTH_LIMIT, DEFAULTS.authLimit),
  };
}

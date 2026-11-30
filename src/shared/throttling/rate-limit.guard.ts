import { ExecutionContext, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  Throttle,
  ThrottlerGuard,
  ThrottlerModuleOptions,
  ThrottlerRequest,
  ThrottlerStorage,
} from '@nestjs/throttler';
import { createHash } from 'crypto';
import { getRateLimitConfig } from './rate-limit.config';

const USER_PREFIX = 'user:';
const IP_PREFIX = 'ip:';
const SKIPPED_PATH = /(^|\/)(health|docs)(\/|$|\?)/;

export const ipTracker = async (req: Record<string, any>): Promise<string> =>
  `${IP_PREFIX}${req.ip}`;

/**
 * Strict per-IP limit for credential and token routes. Keys stay per route so
 * signin and signup do not share a budget.
 */
export const StrictRateLimit = () =>
  Throttle({
    default: {
      limit: () => getRateLimitConfig().authLimit,
      ttl: () => getRateLimitConfig().ttlMs,
      getTracker: ipTracker,
      generateKey: (context, tracker) =>
        createHash('sha256')
          .update(`${context.getClass().name}-${context.getHandler().name}-${tracker}`)
          .digest('hex'),
    },
  });

@Injectable()
export class RateLimitGuard extends ThrottlerGuard {
  // The AuthGuard may run after this guard, so the token is verified here instead of trusting req.auth order.
  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storageService: ThrottlerStorage,
    reflector: Reflector,
    private readonly jwtService: JwtService,
  ) {
    super(options, storageService, reflector);
  }

  protected async shouldSkip(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    return SKIPPED_PATH.test(req.path ?? req.originalUrl ?? req.url ?? '');
  }

  protected async getTracker(req: Record<string, any>): Promise<string> {
    const userId = await this.resolveUserId(req);
    return userId ? `${USER_PREFIX}${userId}` : `${IP_PREFIX}${req.ip}`;
  }

  protected generateKey(_context: ExecutionContext, tracker: string, name: string): string {
    return createHash('sha256').update(`${name}-${tracker}`).digest('hex');
  }

  protected async handleRequest(props: ThrottlerRequest): Promise<boolean> {
    const { req } = this.getRequestResponse(props.context);
    const tracker = await props.getTracker(req, props.context);
    const limit = tracker.startsWith(USER_PREFIX) ? getRateLimitConfig().userLimit : props.limit;
    return super.handleRequest({ ...props, limit, getTracker: async () => tracker });
  }

  private async resolveUserId(req: Record<string, any>): Promise<string | undefined> {
    if (req.auth?.sub) return String(req.auth.sub);

    const [type, token] = String(req.headers?.authorization ?? '').split(' ');
    if (type !== 'Bearer' || !token) return undefined;

    try {
      const payload = await this.jwtService.verifyAsync<{ sub?: string }>(token);
      return payload?.sub ? String(payload.sub) : undefined;
    } catch {
      return undefined;
    }
  }
}

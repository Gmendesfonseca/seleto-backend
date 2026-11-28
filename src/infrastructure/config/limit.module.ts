import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { RateLimitGuard } from '../../shared/throttling/rate-limit.guard';
import { getRateLimitConfig } from '../../shared/throttling/rate-limit.config';

// Storage is in-memory (the throttler default): counters are per instance, see docs/security/threat-model.md.
@Module({
  imports: [
    // Same secret as the auth guard, so the tracker only trusts tokens the auth guard would accept.
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: (config: ConfigService) => ({ secret: config.get('JWT_SECRET') }),
      inject: [ConfigService],
    }),
    ThrottlerModule.forRoot([
      {
        name: 'default',
        ttl: () => getRateLimitConfig().ttlMs,
        limit: () => getRateLimitConfig().anonymousLimit,
      },
    ]),
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: RateLimitGuard,
    },
  ],
})
export class LimitModule {}

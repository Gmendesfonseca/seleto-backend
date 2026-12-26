import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { RateLimitGuard } from '../../shared/throttling/rate-limit.guard';
import { getRateLimitConfig } from '../../shared/throttling/rate-limit.config';
import { RedisThrottlerStorage } from '../../shared/throttling/redis-throttler.storage';
import { RateLimitStorageModule } from './rate-limit-storage.module';

// Counters live in Redis so instances share one budget, see redis-throttler.storage.ts.
@Module({
  imports: [
    // Same secret as the auth guard, so the tracker only trusts tokens the auth guard would accept.
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: (config: ConfigService) => ({ secret: config.get('JWT_SECRET') }),
      inject: [ConfigService],
    }),
    ThrottlerModule.forRootAsync({
      imports: [RateLimitStorageModule],
      inject: [RedisThrottlerStorage],
      useFactory: (storage: RedisThrottlerStorage) => ({
        storage,
        throttlers: [
          {
            name: 'default',
            ttl: () => getRateLimitConfig().ttlMs,
            limit: () => getRateLimitConfig().anonymousLimit,
          },
        ],
      }),
    }),
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: RateLimitGuard,
    },
  ],
})
export class LimitModule {}

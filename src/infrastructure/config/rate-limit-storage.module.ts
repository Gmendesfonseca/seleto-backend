import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { RedisThrottlerStorage } from '../../shared/throttling/redis-throttler.storage';

// Commands fail at once instead of queueing, so a Redis outage never delays a request.
function createClient(config: ConfigService): Redis | undefined {
  const host = config.get<string>('REDIS_HOST');
  if (!host) return undefined;

  const client = new Redis({
    host,
    port: Number(config.get('REDIS_PORT') ?? 6379),
    enableOfflineQueue: false,
    maxRetriesPerRequest: 0,
    commandTimeout: 250,
  });
  // The storage reports the outage; without a listener ioredis prints every reconnect attempt.
  client.on('error', () => undefined);
  return client;
}

@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: RedisThrottlerStorage,
      useFactory: (config: ConfigService) => new RedisThrottlerStorage(createClient(config)),
      inject: [ConfigService],
    },
  ],
  exports: [RedisThrottlerStorage],
})
export class RateLimitStorageModule {}

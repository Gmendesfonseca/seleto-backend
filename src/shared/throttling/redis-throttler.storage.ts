import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import type Redis from 'ioredis';

// Counts a hit in a fixed window and, past the limit, blocks the key; atomic across instances.
const INCREMENT = `
local blocked = redis.call('PTTL', KEYS[2])
if blocked > 0 then
  return { tonumber(ARGV[2]) + 1, blocked, 1, blocked }
end
local hits = redis.call('INCR', KEYS[1])
local left = redis.call('PTTL', KEYS[1])
if left < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  left = tonumber(ARGV[1])
end
if hits > tonumber(ARGV[2]) then
  redis.call('SET', KEYS[2], 1, 'PX', ARGV[3])
  redis.call('DEL', KEYS[1])
  return { hits, left, 1, tonumber(ARGV[3]) }
end
return { hits, left, 0, 0 }
`;

type Client = Pick<Redis, 'eval' | 'disconnect'>;

/** Rate limit counters shared through Redis, kept in memory while Redis is unreachable. */
@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage, OnApplicationShutdown {
  private readonly logger = new Logger(RedisThrottlerStorage.name);
  private readonly memory = new ThrottlerStorageService();
  private degraded = false;

  constructor(private readonly redis?: Client) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ) {
    if (this.redis) {
      try {
        const [totalHits, expiresIn, isBlocked, blockedFor] = (await this.redis.eval(
          INCREMENT,
          2,
          `rate:{${key}}:hits`,
          `rate:{${key}}:block`,
          ttl,
          limit,
          blockDuration,
        )) as number[];
        this.degraded = false;
        return {
          totalHits,
          timeToExpire: Math.ceil(expiresIn / 1000),
          isBlocked: isBlocked === 1,
          timeToBlockExpire: Math.ceil(blockedFor / 1000),
        };
      } catch (error) {
        if (!this.degraded) {
          this.logger.warn(`Redis unavailable, rate limiting per instance: ${error.message}`);
        }
        this.degraded = true;
      }
    }
    return this.memory.increment(key, ttl, limit, blockDuration, throttlerName);
  }

  onApplicationShutdown() {
    this.memory.onApplicationShutdown();
    this.redis?.disconnect();
  }
}

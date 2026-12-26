import Redis from 'ioredis';
import { RedisThrottlerStorage } from '../../src/shared/throttling/redis-throttler.storage';

describe('rate limit counters (real Redis)', () => {
  const url = process.env.TEST_REDIS_URL ?? 'redis://127.0.0.1:6379';
  const instances = [new Redis(url), new Redis(url)];
  const [first, second] = instances.map((client) => new RedisThrottlerStorage(client));
  const key = `test-${Date.now()}`;
  const hit = (storage: RedisThrottlerStorage) => storage.increment(key, 1000, 2, 1000, 'default');

  afterAll(() => {
    first.onApplicationShutdown();
    second.onApplicationShutdown();
  });

  it('shares one budget between instances and frees it after the block', async () => {
    await instances[0].ping();
    await instances[1].ping();

    expect(await hit(first)).toMatchObject({ totalHits: 1, isBlocked: false });
    expect(await hit(second)).toMatchObject({ totalHits: 2, isBlocked: false });
    expect(await hit(first)).toMatchObject({ isBlocked: true });
    expect(await hit(second)).toMatchObject({ isBlocked: true, timeToBlockExpire: 1 });

    await new Promise((resolve) => setTimeout(resolve, 1100));

    expect(await hit(second)).toMatchObject({ totalHits: 1, isBlocked: false });
  });
});

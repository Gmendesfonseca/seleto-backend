import { RedisThrottlerStorage } from './redis-throttler.storage';

describe('RedisThrottlerStorage', () => {
  const redis = { eval: jest.fn(), disconnect: jest.fn() };
  let storage: RedisThrottlerStorage;

  const hit = () => storage.increment('key', 60_000, 2, 60_000, 'default');

  beforeEach(() => {
    jest.clearAllMocks();
    storage = new RedisThrottlerStorage(redis);
  });

  afterEach(() => storage.onApplicationShutdown());

  it('reports the shared counter, with times in seconds', async () => {
    redis.eval.mockResolvedValue([3, 59_001, 1, 60_000]);

    await expect(hit()).resolves.toEqual({
      totalHits: 3,
      timeToExpire: 60,
      isBlocked: true,
      timeToBlockExpire: 60,
    });
  });

  it('keeps limiting from memory while Redis is down', async () => {
    redis.eval.mockRejectedValue(new Error('Connection is closed.'));

    const results = [await hit(), await hit(), await hit()];

    expect(results.map((result) => result.isBlocked)).toEqual([false, false, true]);
  });

  it('works without any Redis configured', async () => {
    storage = new RedisThrottlerStorage();

    await expect(hit()).resolves.toMatchObject({ totalHits: 1, isBlocked: false });
  });
});

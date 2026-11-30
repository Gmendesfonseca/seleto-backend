import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import { ThrottlerModuleOptions, ThrottlerStorage } from '@nestjs/throttler';
import { RateLimitGuard } from './rate-limit.guard';

describe('RateLimitGuard.getTracker', () => {
  const jwt = new JwtService({ secret: 'unit-secret' });
  const guard = new RateLimitGuard(
    [{ name: 'default', ttl: 1000, limit: 1 }] as ThrottlerModuleOptions,
    {} as ThrottlerStorage,
    new Reflector(),
    jwt,
  );
  const tracker = (req: Record<string, any>): Promise<string> => (guard as any).getTracker(req);

  it('uses the verified user id when the token is valid', async () => {
    const token = await jwt.signAsync({ sub: 'user-1' });
    await expect(
      tracker({ ip: '10.0.0.1', headers: { authorization: `Bearer ${token}` } }),
    ).resolves.toBe('user:user-1');
  });

  it('uses the user already set on the request by the auth guard', async () => {
    await expect(tracker({ ip: '10.0.0.1', headers: {}, auth: { sub: 'user-2' } })).resolves.toBe(
      'user:user-2',
    );
  });

  it('falls back to the IP when there is no token', async () => {
    await expect(tracker({ ip: '10.0.0.1', headers: {} })).resolves.toBe('ip:10.0.0.1');
  });

  it('falls back to the IP when the token signature is forged', async () => {
    const forged = await new JwtService({ secret: 'other-secret' }).signAsync({ sub: 'victim' });
    await expect(
      tracker({ ip: '10.0.0.1', headers: { authorization: `Bearer ${forged}` } }),
    ).resolves.toBe('ip:10.0.0.1');
  });

  it('falls back to the IP when the token is expired or malformed', async () => {
    const expired = await jwt.signAsync({ sub: 'user-1' }, { expiresIn: -10 });
    await expect(
      tracker({ ip: '10.0.0.1', headers: { authorization: `Bearer ${expired}` } }),
    ).resolves.toBe('ip:10.0.0.1');
    await expect(
      tracker({ ip: '10.0.0.1', headers: { authorization: 'Bearer garbage' } }),
    ).resolves.toBe('ip:10.0.0.1');
  });
});

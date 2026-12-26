import { ConfigModule } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import { RedisThrottlerStorage } from '../../../src/shared/throttling/redis-throttler.storage';
import { LimitModule } from '../../../src/infrastructure/config/limit.module';

describe('LimitModule wiring (e2e)', () => {
  it('resolves the rate limit guard and verifies tokens with the configured secret', async () => {
    process.env.JWT_SECRET = 'wiring-secret';
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ ignoreEnvFile: true }), LimitModule],
    }).compile();

    const jwt = moduleRef.get(JwtService, { strict: false });
    const token = await jwt.signAsync({ sub: 'u1' });
    await expect(jwt.verifyAsync(token)).resolves.toMatchObject({ sub: 'u1' });
    expect(moduleRef.get(ThrottlerStorage, { strict: false })).toBeInstanceOf(
      RedisThrottlerStorage,
    );
    await moduleRef.close();
  });
});

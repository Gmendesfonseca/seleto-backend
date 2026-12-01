import { Controller, Get, INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import * as request from 'supertest';
import { AuthController } from '../../../src/domain/auth/auth.controller';
import { AuthServiceInterface } from '../../../src/domain/auth/interfaces/auth-service.interface';
import { getRateLimitConfig } from '../../../src/shared/throttling/rate-limit.config';
import { RateLimitGuard } from '../../../src/shared/throttling/rate-limit.guard';
import { Public } from '../../../src/shared/decorators/authorization.decorator';
import { authGuardProvider } from '../../helpers/auth-guard.provider';

@Controller('ping')
class PingController {
  @Get()
  ping() {
    return { ok: true };
  }
}

@Controller('health')
@Public()
class FakeHealthController {
  @Get()
  health() {
    return { status: 'ok' };
  }
}

describe('Rate limit policy (e2e)', () => {
  let app: INestApplication;
  let jwt: JwtService;
  const original = { ...process.env };

  beforeAll(async () => {
    process.env.RATE_LIMIT_TTL_MS = '60000';
    process.env.RATE_LIMIT_USER_LIMIT = '80';
    process.env.RATE_LIMIT_ANONYMOUS_LIMIT = '3';
    process.env.RATE_LIMIT_AUTH_LIMIT = '5';

    const moduleRef = await Test.createTestingModule({
      imports: [
        JwtModule.register({ secret: 'test-secret', signOptions: { expiresIn: '1h' } }),
        ThrottlerModule.forRoot([
          {
            name: 'default',
            ttl: () => getRateLimitConfig().ttlMs,
            limit: () => getRateLimitConfig().anonymousLimit,
          },
        ]),
      ],
      controllers: [AuthController, PingController, FakeHealthController],
      providers: [
        // Same order as AppModule: the rate limit guard runs before the auth guard.
        { provide: APP_GUARD, useClass: RateLimitGuard },
        authGuardProvider,
        {
          provide: AuthServiceInterface,
          useValue: {
            signIn: jest.fn().mockRejectedValue(new Error('unused')),
            signUp: jest.fn().mockResolvedValue(undefined),
            refreshToken: jest.fn().mockResolvedValue({}),
            forgotPassword: jest.fn().mockResolvedValue(undefined),
            resetPassword: jest.fn().mockResolvedValue(undefined),
            checkSecretKey: jest.fn().mockResolvedValue(undefined),
          },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe());
    app.getHttpAdapter().getInstance().set('trust proxy', true);
    await app.init();
    jwt = moduleRef.get(JwtService);
  });

  afterAll(async () => {
    await app.close();
    process.env = original;
  });

  const bearer = async (sub: string) => `Bearer ${await jwt.signAsync({ sub, typ: 'access' })}`;
  const ping = (ip: string, auth?: string) => {
    const req = request(app.getHttpServer()).get('/ping').set('X-Forwarded-For', ip);
    return auth ? req.set('Authorization', auth) : req;
  };

  it('returns 429 with Retry-After on the 6th signin from one IP in a window', async () => {
    const send = () =>
      request(app.getHttpServer())
        .post('/auth/signin')
        .set('X-Forwarded-For', '10.1.0.1')
        .send({ email: 'a@b.com', password: 'whatever12' });

    for (let i = 0; i < 5; i++) {
      expect((await send()).status).not.toBe(429);
    }
    const blocked = await send();
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('does not throttle signin from a different IP', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/signin')
      .set('X-Forwarded-For', '10.1.0.2')
      .send({ email: 'a@b.com', password: 'whatever12' });
    expect(res.status).not.toBe(429);
  });

  it('applies the strict limit to refresh, forgot-password, reset-password and signup', async () => {
    const routes: Array<['post' | 'patch', string, object]> = [
      ['post', '/auth/refresh', { refreshToken: 'x' }],
      ['post', '/auth/signup', {}],
      ['patch', '/auth/forgot-password', { email: 'a@b.com' }],
      ['patch', '/auth/reset-password', { secretKey: 'k', newPassword: 'Password123!' }],
      ['patch', '/auth/password', { secretKey: 'k' }],
    ];
    for (const [method, path, body] of routes) {
      const ip = `10.2.${routes.findIndex((r) => r[1] === path)}.1`;
      for (let i = 0; i < 5; i++) {
        const ok = await request(app.getHttpServer())
          [method](path)
          .set('X-Forwarded-For', ip)
          .send(body);
        expect(ok.status).not.toBe(429);
      }
      const blocked = await request(app.getHttpServer())
        [method](path)
        .set('X-Forwarded-For', ip)
        .send(body);
      expect([path, blocked.status]).toEqual([path, 429]);
    }
  });

  it('does not throttle an authenticated user above the anonymous limit, up to the user limit', async () => {
    const auth = await bearer('user-heavy');
    for (let i = 0; i < 70; i++) {
      const res = await ping('10.3.0.1', auth);
      expect(res.status).toBe(200);
    }
  });

  it('throttles an authenticated user beyond the user limit', async () => {
    const auth = await bearer('user-limit');
    for (let i = 0; i < 80; i++) {
      expect((await ping('10.3.0.9', auth)).status).toBe(200);
    }
    expect((await ping('10.3.0.9', auth)).status).toBe(429);
  });

  it('does not share a budget between two users behind the same IP', async () => {
    const a = await bearer('user-a');
    const b = await bearer('user-b');
    for (let i = 0; i < 80; i++) {
      expect((await ping('10.4.0.1', a)).status).toBe(200);
    }
    expect((await ping('10.4.0.1', a)).status).toBe(429);
    expect((await ping('10.4.0.1', b)).status).toBe(200);
  });

  it('tracks unauthenticated requests per IP', async () => {
    for (let i = 0; i < 3; i++) {
      expect((await ping('10.5.0.1')).status).toBe(401);
    }
    expect((await ping('10.5.0.1')).status).toBe(429);
    expect((await ping('10.5.0.2')).status).toBe(401);
  });

  it('does not let a forged token rotate the tracker key', async () => {
    const forge = async (sub: string) =>
      `Bearer ${await new JwtService({ secret: 'attacker' }).signAsync({ sub })}`;
    for (let i = 0; i < 3; i++) {
      expect((await ping('10.6.0.1', await forge(`victim-${i}`))).status).toBe(401);
    }
    expect((await ping('10.6.0.1', await forge('victim-new'))).status).toBe(429);
  });

  it('skips /health', async () => {
    for (let i = 0; i < 10; i++) {
      const res = await request(app.getHttpServer())
        .get('/health')
        .set('X-Forwarded-For', '10.7.0.1');
      expect(res.status).toBe(200);
    }
  });
});

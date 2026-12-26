import { Controller, Get, Req } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { Request } from 'express';
import * as request from 'supertest';
import { applyTrustProxy } from '../../../src/infrastructure/config/trust-proxy';

@Controller('ip')
class IpController {
  @Get()
  ip(@Req() req: Request) {
    return { ip: req.ip };
  }
}

describe('trusted proxy hops (e2e)', () => {
  const seenWith = async (hops: unknown) => {
    const moduleRef = await Test.createTestingModule({ controllers: [IpController] }).compile();
    const app = moduleRef.createNestApplication<NestExpressApplication>();
    applyTrustProxy(app, hops);
    await app.init();
    const response = await request(app.getHttpServer())
      .get('/ip')
      .set('X-Forwarded-For', '203.0.113.9, 198.51.100.7');
    await app.close();
    return response.body.ip as string;
  };

  it.each([undefined, 0, '0'])('ignores X-Forwarded-For when the count is %p', async (hops) => {
    expect(await seenWith(hops)).toMatch(/127\.0\.0\.1$/);
  });

  it.each([1, '1'])('reads the address the one trusted proxy saw (%p)', async (hops) => {
    expect(await seenWith(hops)).toBe('198.51.100.7');
  });
});

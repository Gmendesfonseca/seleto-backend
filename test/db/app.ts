import { INestApplication } from '@nestjs/common';
import { createValidationPipe } from '../../src/infrastructure/config/validation-pipe';
import { Test } from '@nestjs/testing';
import { MailerService } from '@nestjs-modules/mailer';
import * as request from 'supertest';
import { connect, database, resetDatabase } from './database';

export interface SentMail {
  to: string;
  template: string;
  context: Record<string, string>;
}

export interface TestApp {
  app: INestApplication;
  db: ReturnType<typeof connect>;
  mails: SentMail[];
  close(): Promise<void>;
}

export async function startApp(env: Record<string, string> = {}): Promise<TestApp> {
  Object.assign(process.env, {
    DB_HOST: database.host,
    DB_PORT: database.port,
    DB_USERNAME: database.username,
    DB_PASSWORD: database.password,
    DB_DATABASE: database.name,
    DB_LOGGING: 'false',
    JWT_SECRET: 'db-test-secret',
    CORS_ORIGINS: '*',
    FROM_EMAIL: 'noreply@example.com',
    FROM_HOST: 'https://example.com',
    FRONTEND_URL: 'http://localhost:3500',
    // Nothing listens here: the API must work without Redis.
    REDIS_HOST: '127.0.0.1',
    REDIS_PORT: '1',
    OUTBOX_RELAY_ENABLED: 'false',
    RATE_LIMIT_ANONYMOUS_LIMIT: '100000',
    RATE_LIMIT_USER_LIMIT: '100000',
    RATE_LIMIT_AUTH_LIMIT: '100000',
    ...env,
  });

  const db = connect();
  await resetDatabase(db);

  const mails: SentMail[] = [];
  // Required after the environment is set: the config module reads it on import.
  const { AppModule } = await import('../../src/app.module');
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MailerService)
    .useValue({ sendMail: async (mail: SentMail) => void mails.push(mail) })
    .compile();

  const app = moduleRef.createNestApplication({ logger: false });
  app.useGlobalPipes(createValidationPipe());
  await app.init();

  return {
    app,
    db,
    mails,
    close: async () => {
      await app.close();
      await db.close();
    },
  };
}

export async function signUp(
  { app }: TestApp,
  type: 'PERSON' | 'COMPANY',
  name: string,
  overrides: Record<string, string> = {},
) {
  const digits = String(Math.floor(Math.random() * 1e11)).padStart(11, '0');
  const body = {
    type,
    name,
    username: name,
    email: `${name}@example.com`,
    password: 'test-password',
    phone: '+5511999999999',
    ...(type === 'COMPANY' ? { cnpj: `${digits}000` } : { cpf: digits }),
    ...overrides,
  };
  const response = await request(app.getHttpServer()).post('/auth/signup').send(body);
  return { body, response };
}

export async function signIn({ app }: TestApp, email: string, password = 'test-password') {
  const response = await request(app.getHttpServer())
    .post('/auth/signin')
    .send({ email, password })
    .expect(200);
  return response.body as {
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
    user: { id: string; profileId: string };
  };
}

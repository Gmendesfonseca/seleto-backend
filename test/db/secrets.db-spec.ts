import { createHash, randomUUID } from 'node:crypto';
import * as request from 'supertest';
import { signIn, signUp, startApp, TestApp } from './app';

describe('reset and activation secrets (real database)', () => {
  let ctx: TestApp;
  const email = 'ana@example.com';

  const http = () => request(ctx.app.getHttpServer());
  const rows = async (sql: string) => (await ctx.db.query(sql))[0] as Record<string, any>[];
  const forgot = (address: string) =>
    http().patch('/auth/forgot-password').send({ email: address });
  const check = (secretKey: string) => http().patch('/auth/password').send({ secretKey });
  const reset = (secretKey: string) =>
    http().patch('/auth/reset-password').send({ secretKey, newPassword: 'test-password' });
  const requestKey = async () => {
    await forgot(email).expect(200);
    return ctx.mails.at(-1)!.context.link.split('/').at(-1)!;
  };
  // Nothing in the API issues activation secrets yet, so one is written the way it is stored.
  const issueEmailSecret = async (userId: string) => {
    const secret = randomUUID();
    await ctx.db.query(
      `INSERT INTO secrets (id, secret, type, user_id, expires_at)
       VALUES ('${randomUUID()}', '${createHash('sha256').update(secret).digest('hex')}',
               'EMAIL', '${userId}', now() + interval '1 hour')`,
    );
    return secret;
  };
  const account = async (name: string) => {
    const { body } = await signUp(ctx, 'PERSON', name);
    const session = await signIn(ctx, body.email);
    return { id: session.user.id, auth: `Bearer ${session.accessToken}` };
  };

  beforeAll(async () => {
    ctx = await startApp();
    await signUp(ctx, 'PERSON', 'ana');
  });

  afterAll(async () => {
    await ctx?.close();
  });

  it('stores only a hash of the reset key', async () => {
    const key = await requestKey();

    expect(JSON.stringify(await rows('SELECT * FROM secrets'))).not.toContain(key);
    await check(key).expect(204);
  });

  it('accepts a reset key once', async () => {
    const key = await requestKey();

    await reset(key).expect(200);

    await reset(key).expect(401);
    await check(key).expect(401);
  });

  it('lets only one of two concurrent resets use a key', async () => {
    const key = await requestKey();

    const results = await Promise.all([reset(key), reset(key)]);

    expect(results.map((result) => result.status).sort()).toEqual([200, 401]);
  });

  it('refuses an expired reset key', async () => {
    const key = await requestKey();
    await ctx.db.query("UPDATE secrets SET expires_at = now() - interval '1 second'");

    await check(key).expect(401);
    await reset(key).expect(401);
  });

  it('keeps only the newest reset key of an account', async () => {
    const first = await requestKey();
    const second = await requestKey();

    await check(first).expect(401);
    await check(second).expect(204);
  });

  it('answers forgot-password the same way for an unknown email', async () => {
    const known = await forgot(email);
    const sent = ctx.mails.length;

    const unknown = await forgot('nobody@example.com');

    expect([unknown.status, unknown.body]).toEqual([known.status, known.body]);
    expect(ctx.mails).toHaveLength(sent);
  });

  it('activates an account only with its own secret, once', async () => {
    const carla = await account('carla');
    const diego = await account('diego');
    const secret = await issueEmailSecret(carla.id);
    const activate = (user: { id: string; auth: string }, value: string) =>
      http().post('/users').set('Authorization', user.auth).send({ id: user.id, secret: value });

    await activate(carla, 'made-up').expect(400);
    await activate(diego, secret).expect(400);
    await activate(carla, secret).expect(201);
    await activate(carla, secret).expect(400);
  });

  it('does not change an email with another account secret', async () => {
    const elisa = await account('elisa');
    const fabio = await account('fabio');
    const secret = await issueEmailSecret(elisa.id);

    await http()
      .put(`/users/${fabio.id}/email`)
      .set('Authorization', fabio.auth)
      .send({ email: 'new@example.com', secret })
      .expect(404);

    expect(await rows("SELECT 1 FROM users WHERE email = 'new@example.com'")).toHaveLength(0);
  });
});

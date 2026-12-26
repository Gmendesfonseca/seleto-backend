import * as request from 'supertest';
import { signIn, signUp, startApp, TestApp } from './app';

describe('refresh token sessions (real database)', () => {
  let ctx: TestApp;
  const email = 'ana@example.com';

  const http = () => request(ctx.app.getHttpServer());
  const refresh = (refreshToken: string) => http().post('/auth/refresh').send({ refreshToken });
  const claims = (token: string) =>
    JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
  const rows = async (sql: string) => (await ctx.db.query(sql))[0] as Record<string, any>[];
  const ageRotations = () =>
    ctx.db.query("UPDATE refresh_tokens SET rotated_at = rotated_at - interval '1 minute'");

  beforeAll(async () => {
    ctx = await startApp();
    await signUp(ctx, 'PERSON', 'ana');
  });

  afterAll(async () => {
    await ctx?.close();
  });

  it('stores only a hash of the refresh token', async () => {
    const session = await signIn(ctx, email);

    const stored = await rows('SELECT * FROM refresh_tokens');

    expect(stored.length).toBeGreaterThan(0);
    expect(JSON.stringify(stored)).not.toContain(session.refreshToken);
  });

  it('issues a 15 minute access token', async () => {
    const session = await signIn(ctx, email);
    const { exp, iat } = claims(session.accessToken);

    expect(exp - iat).toBe(900);
    expect(session.expiresIn).toBe(900);
  });

  it('returns a new refresh token on every refresh, within the same session', async () => {
    const session = await signIn(ctx, email);

    const first = await refresh(session.refreshToken).expect(200);
    const second = await refresh(first.body.refreshToken).expect(200);

    const tokens = [session.refreshToken, first.body.refreshToken, second.body.refreshToken];
    expect(new Set(tokens).size).toBe(3);
    expect(new Set(tokens.map((token) => claims(token).sid)).size).toBe(1);
    expect(Object.keys(second.body).sort()).toEqual(Object.keys(session).sort());
  });

  it('revokes the whole session when a rotated token comes back after the grace window', async () => {
    const stolen = await signIn(ctx, email);
    const other = await signIn(ctx, email);
    const current = await refresh(stolen.refreshToken).expect(200);
    await ageRotations();

    await refresh(stolen.refreshToken).expect(401);

    await refresh(current.body.refreshToken).expect(401);
    await refresh(other.refreshToken).expect(200);
  });

  it('serves both of two requests that present the same token at once', async () => {
    const session = await signIn(ctx, email);

    const [first, second] = await Promise.all([
      refresh(session.refreshToken),
      refresh(session.refreshToken),
    ]);

    expect([first.status, second.status]).toEqual([200, 200]);
    await refresh(first.body.refreshToken).expect(200);
    await refresh(second.body.refreshToken).expect(200);
  });

  it('refuses the refresh token after logout', async () => {
    const session = await signIn(ctx, email);
    const rotated = await refresh(session.refreshToken).expect(200);

    await http()
      .post('/auth/logout')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .expect(204);

    await refresh(rotated.body.refreshToken).expect(401);
    await refresh(session.refreshToken).expect(401);
  });

  it('leaves no live token behind when logout races a refresh', async () => {
    const session = await signIn(ctx, email);

    const [refreshed] = await Promise.all([
      refresh(session.refreshToken),
      http().post('/auth/logout').set('Authorization', `Bearer ${session.accessToken}`),
    ]);

    if (refreshed.status === 200) await refresh(refreshed.body.refreshToken).expect(401);
    await refresh(session.refreshToken).expect(401);
  });

  it('revokes every session when the password is reset', async () => {
    const first = await signIn(ctx, email);
    const second = await signIn(ctx, email);
    await http().patch('/auth/forgot-password').send({ email }).expect(200);
    const secretKey = ctx.mails.at(-1)!.context.link.split('/').at(-1)!;

    await http()
      .patch('/auth/reset-password')
      .send({ secretKey, newPassword: 'test-password' })
      .expect(200);

    await refresh(first.refreshToken).expect(401);
    await refresh(second.refreshToken).expect(401);
  });

  it('revokes every session when the account is deleted', async () => {
    const { body } = await signUp(ctx, 'PERSON', 'bruno');
    const session = await signIn(ctx, body.email);

    await http()
      .delete(`/users/${session.user.id}`)
      .set('Authorization', `Bearer ${session.accessToken}`)
      .expect(204);

    await refresh(session.refreshToken).expect(401);
    const live = await rows(
      `SELECT 1 FROM refresh_tokens WHERE user_id = '${session.user.id}' AND revoked_at IS NULL`,
    );
    expect(live).toHaveLength(0);
  });

  it('deletes expired rows when a session is opened', async () => {
    await signIn(ctx, email);
    await ctx.db.query("UPDATE refresh_tokens SET expires_at = now() - interval '1 day'");

    await signIn(ctx, email);

    expect(await rows('SELECT 1 FROM refresh_tokens WHERE expires_at < now()')).toHaveLength(0);
    expect(await rows('SELECT 1 FROM refresh_tokens')).toHaveLength(1);
  });
});

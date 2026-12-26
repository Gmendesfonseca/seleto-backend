import { createHash, randomUUID } from 'node:crypto';
import * as SequelizeLib from 'sequelize';
import * as request from 'supertest';
import { SentMail, signIn, signUp, startApp, TestApp } from './app';
import { loadMigrations } from './database';

describe('change of email address (real database)', () => {
  let ctx: TestApp;

  const http = () => request(ctx.app.getHttpServer());
  const rows = async (sql: string) => (await ctx.db.query(sql))[0] as Record<string, any>[];
  const account = async (name: string) => {
    const { body } = await signUp(ctx, 'PERSON', name);
    const session = await signIn(ctx, body.email);
    return {
      id: session.user.id,
      email: body.email,
      auth: `Bearer ${session.accessToken}`,
      session,
    };
  };
  type Account = Awaited<ReturnType<typeof account>>;

  const ask = (user: Account, email: string, password = 'test-password') =>
    http()
      .post(`/users/${user.id}/email`)
      .set('Authorization', user.auth)
      .send({ email, password });
  const confirm = (secretKey: string, extra: object = {}) =>
    http()
      .patch('/auth/confirm-email')
      .send({ secretKey, ...extra });
  const signInStatus = async (email: string) =>
    (await http().post('/auth/signin').send({ email, password: 'test-password' })).status;
  const emailOf = async (user: Account) =>
    (await rows(`SELECT email FROM users WHERE id = '${user.id}'`))[0].email as string;
  const keyIn = (mail: SentMail) => mail.context.link.split('/').at(-1)!;
  const requested = async (user: Account, email: string) => {
    const from = ctx.mails.length;
    await ask(user, email).expect(204);
    return keyIn(ctx.mails.slice(from).find((mail) => mail.to === email)!);
  };
  const forgot = async (email: string) => {
    await http().patch('/auth/forgot-password').send({ email }).expect(200);
    return keyIn(ctx.mails.at(-1)!);
  };
  const checkResetKey = (secretKey: string) => http().patch('/auth/password').send({ secretKey });

  // Holds the account's row until every request is queued behind it, so that they truly overlap.
  const queued = async (user: Account, requests: request.Test[]) => {
    const transaction = await ctx.db.transaction();
    const responses: Promise<request.Response>[] = [];
    try {
      await ctx.db.query(`SELECT 1 FROM users WHERE id = '${user.id}' FOR UPDATE`, {
        transaction,
      });
      for (const pending of requests) {
        responses.push(pending.then((response) => response));
        let waiting = 0;
        for (let tries = 0; waiting < responses.length && tries < 600; tries++) {
          await new Promise((resolve) => setTimeout(resolve, 50));
          waiting = Number(
            (await rows('SELECT count(*) FROM pg_locks WHERE NOT granted'))[0].count,
          );
        }
        expect(waiting).toBe(responses.length);
      }
    } finally {
      await transaction.commit();
    }
    return Promise.all(responses);
  };

  beforeAll(async () => {
    ctx = await startApp();
  });

  afterAll(async () => {
    await ctx?.close();
  });

  it('does not change the address through a user update', async () => {
    const user = await account('update');

    await http()
      .put(`/users/${user.id}`)
      .set('Authorization', user.auth)
      .send({ name: 'Renamed', email: 'direct@example.com' })
      .expect(200);

    expect(await emailOf(user)).toBe(user.email);
  });

  it('sends the key to the new address and keeps only its hash, with the address', async () => {
    const user = await account('request');
    const from = ctx.mails.length;

    const key = await requested(user, 'request.new@example.com');

    const stored = await rows(`SELECT * FROM secrets WHERE user_id = '${user.id}'`);
    expect(stored).toEqual([
      expect.objectContaining({ type: 'EMAIL', email: 'request.new@example.com' }),
    ]);
    expect(JSON.stringify(stored)).not.toContain(key);
    expect(await emailOf(user)).toBe(user.email);
    expect(ctx.mails.slice(from).map(({ to, template }) => [to, template])).toEqual(
      expect.arrayContaining([
        ['request.new@example.com', './change-email'],
        [user.email, './email-change-requested'],
      ]),
    );
  });

  it('asks for the current password', async () => {
    const user = await account('password');
    const from = ctx.mails.length;

    await ask(user, 'password.new@example.com', 'wrong').expect(403);
    await http()
      .post(`/users/${user.id}/email`)
      .set('Authorization', user.auth)
      .send({ email: 'password.new@example.com' })
      .expect(422);

    expect(await rows(`SELECT 1 FROM secrets WHERE user_id = '${user.id}'`)).toHaveLength(0);
    expect(ctx.mails).toHaveLength(from);
  });

  it('lets only the signed-in owner ask', async () => {
    const owner = await account('owner');
    const other = await account('other');
    const body = { email: 'taken.over@example.com', password: 'test-password' };

    await http().post(`/users/${owner.id}/email`).send(body).expect(401);
    await http()
      .post(`/users/${owner.id}/email`)
      .set('Authorization', other.auth)
      .send(body)
      .expect(403);
    await http().put(`/users/${owner.id}/email`).set('Authorization', owner.auth).expect(404);
  });

  it('answers a request for a taken address like one for a free address', async () => {
    const user = await account('same');
    const holder = await account('holder');
    const from = ctx.mails.length;

    const free = await ask(user, 'same.new@example.com');
    const freeMails = ctx.mails.slice(from).map((mail) => mail.template);
    const taken = await ask(user, holder.email);
    const takenMails = ctx.mails.slice(from + freeMails.length).map((mail) => mail.template);

    expect(free.status).toBe(204);
    expect([taken.status, taken.body]).toEqual([free.status, free.body]);
    expect(takenMails).toEqual(freeMails);
  });

  it('cancels the older key when a new one is asked for, also at the same time', async () => {
    const user = await account('newer');
    const first = await requested(user, 'newer.one@example.com');
    const second = await requested(user, 'newer.two@example.com');

    await confirm(first).expect(401);

    await requested(user, 'newer.kept@example.com');
    await queued(user, [ask(user, 'newer.three@example.com'), ask(user, 'newer.four@example.com')]);
    expect(await rows(`SELECT 1 FROM secrets WHERE user_id = '${user.id}'`)).toHaveLength(1);
    await confirm(second).expect(401);
  });

  it('confirms without a token, to the stored address only, once', async () => {
    const user = await account('once');
    const key = await requested(user, 'once.new@example.com');

    await confirm(key, { email: 'evil@example.com' }).expect(204);

    expect(await emailOf(user)).toBe('once.new@example.com');
    await confirm(key).expect(401);
    await confirm('made-up').expect(401);
  });

  it('lets only one of two confirmations of one key through', async () => {
    const user = await account('twice');
    const key = await requested(user, 'twice.new@example.com');

    const results = await Promise.all([confirm(key), confirm(key)]);

    expect(results.map((result) => result.status).sort()).toEqual([204, 401]);
  });

  it('refuses a key after 24 hours', async () => {
    const user = await account('expired');
    const key = await requested(user, 'expired.new@example.com');
    const [{ hours }] = await rows(
      `SELECT EXTRACT(EPOCH FROM expires_at - created_at) / 3600 AS hours
         FROM secrets WHERE user_id = '${user.id}'`,
    );
    expect(Math.round(Number(hours))).toBe(24);
    await ctx.db.query(
      `UPDATE secrets SET expires_at = now() - interval '1 second' WHERE user_id = '${user.id}'`,
    );

    await confirm(key).expect(401);

    expect(await emailOf(user)).toBe(user.email);
  });

  it('answers 409 and changes nothing when the address was taken meanwhile', async () => {
    const user = await account('late');
    const key = await requested(user, 'late.new@example.com');
    const resetKey = await forgot(user.email);
    await signUp(ctx, 'PERSON', 'quick', { email: 'late.new@example.com' });
    const mails = ctx.mails.length;

    await confirm(key).expect(409);

    expect(await emailOf(user)).toBe(user.email);
    expect(ctx.mails).toHaveLength(mails);
    await checkResetKey(resetKey).expect(204);
    await http()
      .post('/auth/refresh')
      .send({ refreshToken: user.session.refreshToken })
      .expect(200);
    await confirm(key).expect(409);
  });

  it('gives an address to only one of two accounts confirming at once', async () => {
    const first = await account('racer1');
    const second = await account('racer2');
    const keys = [
      await requested(first, 'prize@example.com'),
      await requested(second, 'prize@example.com'),
    ];

    const results = await Promise.all(keys.map((key) => confirm(key)));

    expect(results.map((result) => result.status).sort()).toEqual([204, 409]);
    expect(await rows("SELECT 1 FROM users WHERE email = 'prize@example.com'")).toHaveLength(1);
  });

  it('ends every session and the open reset keys, and moves the sign-in', async () => {
    const user = await account('ends');
    const other = await signIn(ctx, user.email);
    const key = await requested(user, 'ends.new@example.com');
    const resetKey = await forgot(user.email);
    expect(await signInStatus(user.email)).toBe(200);
    expect(await signInStatus('ends.new@example.com')).toBe(401);
    const from = ctx.mails.length;

    await confirm(key).expect(204);

    for (const { refreshToken } of [user.session, other]) {
      await http().post('/auth/refresh').send({ refreshToken }).expect(401);
    }
    await checkResetKey(resetKey).expect(401);
    expect(await signInStatus(user.email)).toBe(401);
    expect(await signInStatus('ends.new@example.com')).toBe(200);
    expect(ctx.mails.slice(from).map(({ to, template }) => [to, template])).toEqual([
      [user.email, './email-changed'],
    ]);
  });

  it('keeps the key and the new address out of the notices to the old address', async () => {
    const user = await account('notice');
    const from = ctx.mails.length;
    const key = await requested(user, 'notice.new@example.com');
    await confirm(key).expect(204);

    const notices = ctx.mails.slice(from).filter((mail) => mail.to === user.email);

    expect(notices).toHaveLength(2);
    expect(JSON.stringify(notices)).not.toContain(key);
    expect(JSON.stringify(notices)).not.toContain('notice.new@');
  });

  it('takes a confirmation and a password reset of one account in turns', async () => {
    const user = await account('cross');
    const key = await requested(user, 'cross.new@example.com');
    const resetKey = await forgot(user.email);

    const results = await queued(user, [
      confirm(key),
      http()
        .patch('/auth/reset-password')
        .send({ secretKey: resetKey, newPassword: 'test-password' }),
    ]);

    expect(results.map((result) => result.status)).toEqual([204, 401]);
  });

  const reset = (secretKey: string) =>
    http().patch('/auth/reset-password').send({ secretKey, newPassword: 'another-password' });

  it('cancels an open change when the password is reset', async () => {
    const user = await account('cancel');
    const key = await requested(user, 'cancel.new@example.com');

    await reset(await forgot(user.email)).expect(200);

    await confirm(key).expect(401);
    expect(await emailOf(user)).toBe(user.email);
  });

  it('refuses a change whose password was checked before a reset', async () => {
    const user = await account('stale');
    const resetKey = await forgot(user.email);

    const [resetAnswer, asked] = await queued(user, [
      reset(resetKey),
      ask(user, 'stale.new@example.com'),
    ]);

    expect([resetAnswer.status, asked.status]).toEqual([200, 403]);
    expect(await rows(`SELECT id FROM secrets WHERE user_id = '${user.id}'`)).toEqual([]);
  });

  it('does not take a change key as an activation secret', async () => {
    const user = await account('activation');
    const key = await requested(user, 'activation.new@example.com');

    await http()
      .post('/users')
      .set('Authorization', user.auth)
      .send({ id: user.id, secret: key })
      .expect(400);

    await confirm(key).expect(204);
  });

  it('migrates forward and back, dropping the open email keys both times', async () => {
    const migration = (await loadMigrations()).find(({ name }) =>
      name.startsWith('20240101000041'),
    )!;
    const query = ctx.db.getQueryInterface();
    const user = await account('migrated');
    const columns = async () =>
      (
        await rows(
          "SELECT column_name FROM information_schema.columns WHERE table_name = 'secrets'",
        )
      ).map((row) => row.column_name);
    const insert = (type: string) =>
      ctx.db.query(
        `INSERT INTO secrets (id, secret, type, user_id, expires_at)
         VALUES ('${randomUUID()}', '${createHash('sha256').update(randomUUID()).digest('hex')}',
                 '${type}', '${user.id}', now() + interval '1 hour')`,
      );
    const types = async () =>
      (await rows(`SELECT type FROM secrets WHERE user_id = '${user.id}'`)).map((row) => row.type);

    await requested(user, 'migrated.new@example.com');
    await insert('PASSWORD');
    await migration.down(query, SequelizeLib);
    expect(await columns()).not.toContain('email');
    expect(await types()).toEqual(['PASSWORD']);

    await insert('EMAIL');
    await migration.up(query, SequelizeLib);
    expect(await columns()).toContain('email');
    expect(await types()).toEqual(['PASSWORD']);
  });

  // Last: it leaves the request and confirm routes blocked for this address.
  it('limits how often an address asks and confirms', async () => {
    const user = await account('limited');
    process.env.RATE_LIMIT_AUTH_LIMIT = '2';
    try {
      const asks: number[] = [];
      const confirms: number[] = [];
      for (let i = 0; i < 3; i++) {
        asks.push((await ask(user, 'limited.new@example.com', 'wrong')).status);
        confirms.push((await confirm('made-up')).status);
      }

      expect(asks.at(-1)).toBe(429);
      expect(confirms.at(-1)).toBe(429);
    } finally {
      process.env.RATE_LIMIT_AUTH_LIMIT = '100000';
    }
  });
});

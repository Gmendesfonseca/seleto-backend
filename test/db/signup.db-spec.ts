import { signUp, startApp, TestApp } from './app';

describe('signup with data already taken (real database)', () => {
  let ctx: TestApp;

  const users = async () =>
    (await ctx.db.query('SELECT count(*)::int AS total FROM users'))[0] as { total: number }[];

  beforeAll(async () => {
    ctx = await startApp();
    await signUp(ctx, 'COMPANY', 'acme', { cnpj: '12345678000199' });
    await signUp(ctx, 'PERSON', 'ana', { cpf: '12345678901' });
  });

  afterAll(async () => {
    await ctx?.close();
  });

  it.each([
    ['CNPJ', 'COMPANY', { cnpj: '12345678000199' }],
    ['CPF', 'PERSON', { cpf: '12345678901' }],
    ['username', 'PERSON', { username: 'ana' }],
    ['email', 'PERSON', { email: 'ana@example.com' }],
  ] as const)('answers 409 for a duplicate %s and creates nothing', async (field, type, taken) => {
    const before = await users();

    const { response } = await signUp(ctx, type, `other-${field}`, taken);

    expect(response.status).toBe(409);
    expect(await users()).toEqual(before);
  });

  it.each([
    ['email', { email: 'race@example.com' }],
    ['username', { username: 'racer' }],
    ['CPF', { cpf: '98765432100' }],
  ] as const)('answers 201 and 409 when two requests race on one %s', async (field, shared) => {
    const results = await Promise.all([
      signUp(ctx, 'PERSON', `${field}-first`, shared),
      signUp(ctx, 'PERSON', `${field}-second`, shared),
    ]);

    expect(results.map(({ response }) => response.status).sort()).toEqual([201, 409]);
  });
});

import * as SequelizeLib from 'sequelize';
import { Model, ModelStatic } from 'sequelize';
import * as request from 'supertest';
import { Permission } from '../../src/domain/permissions/permission.model';
import { Role } from '../../src/domain/roles/role.model';
import { VacancyTemplate } from '../../src/domain/templates/vacancy-template.model';
import { models } from '../../src/infrastructure/config/database.module';
import { signIn, signUp, startApp, TestApp } from './app';
import { loadMigrations } from './database';

describe('models against the migrated schema (real database)', () => {
  let ctx: TestApp;

  const columnsOf = async (table: string) => {
    const [rows] = await ctx.db.query(
      `SELECT column_name FROM information_schema.columns WHERE table_name = '${table}'`,
    );
    return (rows as { column_name: string }[]).map((row) => row.column_name);
  };
  const companyAccount = async (name: string) => {
    const { body } = await signUp(ctx, 'COMPANY', name);
    const session = await signIn(ctx, body.email);
    const auth = { Authorization: `Bearer ${session.accessToken}` };
    return { companyId: session.user.profileId, auth };
  };

  beforeAll(async () => {
    ctx = await startApp();
  });

  afterAll(async () => {
    await ctx?.close();
  });

  it('declares only columns that exist', async () => {
    const missing: string[] = [];
    for (const model of models) {
      const table = model.getTableName() as string;
      const columns = await columnsOf(table);
      for (const { field } of Object.values(
        (model as unknown as ModelStatic<Model>).getAttributes(),
      )) {
        if (!columns.includes(field!)) missing.push(`${table}.${field}`);
      }
    }

    expect(missing).toEqual([]);
  });

  it('inserts permissions, roles and vacancy templates', async () => {
    const { companyId } = await companyAccount('initech');
    await Permission.create({ name: 'vacancy.read', module: 'vacancies' } as Permission);
    await Role.create({ name: 'recruiter', company_id: companyId } as Role);
    await VacancyTemplate.create({ name: 'engineering', company_id: companyId } as VacancyTemplate);
  });

  it('lists vacancy templates and the steps of one, for the owning company only', async () => {
    const owner = await companyAccount('acme');
    const intruder = await companyAccount('globex');
    const http = () => request(ctx.app.getHttpServer());

    const template = await http()
      .post('/vacancy-templates')
      .set(owner.auth)
      .send({ name: 'sales' })
      .expect(201);
    for (const name of ['screening call', 'interview']) {
      await http()
        .post('/steps')
        .set(owner.auth)
        .send({ name, type: 'interview', estimatedDuration: 'PT1H', templateId: template.body.id })
        .expect(201);
    }

    const list = await http().get('/vacancy-templates').set(owner.auth).expect(200);
    const steps = await http()
      .get(`/steps/template/${template.body.id}`)
      .set(owner.auth)
      .expect(200);
    const foreign = await http()
      .get(`/steps/template/${template.body.id}`)
      .set(intruder.auth)
      .expect(200);

    expect(list.body.map((row: { name: string }) => row.name)).toContain('sales');
    expect(steps.body.map((row: { name: string }) => row.name)).toEqual([
      'screening call',
      'interview',
    ]);
    expect(foreign.body).toEqual([]);
  });

  it('rolls every migration added for sessions and secrets back and forward', async () => {
    const added = (await loadMigrations()).filter(({ name }) => /^202401010000(39|40)-/.test(name));
    expect(added).toHaveLength(2);
    const query = ctx.db.getQueryInterface();

    for (const migration of [...added].reverse()) await migration.down(query, SequelizeLib);
    expect(await columnsOf('refresh_tokens')).toContain('token');
    expect(await columnsOf('secrets')).not.toContain('expires_at');

    for (const migration of added) await migration.up(query, SequelizeLib);
    expect(await columnsOf('refresh_tokens')).toContain('token_hash');
    expect(await columnsOf('secrets')).toContain('expires_at');
  });
});

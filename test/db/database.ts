import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import * as SequelizeLib from 'sequelize';

const url = new URL(
  process.env.TEST_DATABASE_URL ?? 'postgres://db_user:db_pass@127.0.0.1:5432/db_database_test',
);

export const database = {
  host: url.hostname,
  port: url.port || '5432',
  username: decodeURIComponent(url.username),
  password: decodeURIComponent(url.password),
  name: url.pathname.slice(1),
};

const MIGRATIONS = join(__dirname, '../../migrations');

export async function loadMigrations(): Promise<{ name: string; up: any; down: any }[]> {
  const files = readdirSync(MIGRATIONS).filter((file) => file.endsWith('.ts'));
  return Promise.all(
    files.sort().map(async (name) => {
      const loaded = await import(join(MIGRATIONS, name));
      const { up, down } = loaded.default ?? loaded;
      return { name, up, down };
    }),
  );
}

export function connect(): SequelizeLib.Sequelize {
  // The schema is dropped before every suite, so only a database named for tests is accepted.
  if (!database.name.endsWith('_test')) {
    throw new Error(`Refusing to reset "${database.name}": the name must end in _test`);
  }
  return new SequelizeLib.Sequelize(database.name, database.username, database.password, {
    host: database.host,
    port: Number(database.port),
    dialect: 'postgres',
    logging: false,
  });
}

export async function resetDatabase(sequelize: SequelizeLib.Sequelize): Promise<void> {
  await sequelize.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  for (const migration of await loadMigrations()) {
    await migration.up(sequelize.getQueryInterface(), SequelizeLib);
  }
}

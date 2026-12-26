// Sends every email of the built app to a local SMTP server and checks what arrives.
// Run after `npm run build`: the templates only exist as .js files in dist.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';

const require = createRequire(import.meta.url);
const FRONTEND_URL = 'https://app.example.test';
const received = [];

const server = createServer((socket) => {
  let data = null;
  let pending = '';
  const reply = (line) => socket.write(`${line}\r\n`);
  reply('220 test');
  socket.on('error', () => {});
  socket.on('data', (chunk) => {
    pending += chunk;
    for (let at; (at = pending.indexOf('\r\n')) >= 0; ) {
      const line = pending.slice(0, at);
      pending = pending.slice(at + 2);
      if (data !== null) {
        if (line === '.') {
          received.push(data);
          data = null;
          reply('250 stored');
        } else data += `${line}\n`;
      } else if (/^DATA/i.test(line)) {
        data = '';
        reply('354 go on');
      } else if (/^QUIT/i.test(line)) {
        reply('221 bye');
        socket.end();
      } else reply('250 ok');
    }
  });
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

Object.assign(process.env, {
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: String(server.address().port),
  SMTP_SECURE: 'false',
  SMTP_USERNAME: '',
});

require('reflect-metadata');
const { NestFactory } = require('@nestjs/core');
const { MailerService } = require('@nestjs-modules/mailer');
const { MailerModule } = require('../dist/domain/mailers/mailer.module.js');
const { AuthService } = require('../dist/domain/auth/auth.service.js');
const { UsersService } = require('../dist/domain/users/users.service.js');

const app = await NestFactory.createApplicationContext(MailerModule, { logger: ['error'] });
const mailer = app.get(MailerService);
const config = { get: (key) => ({ FRONTEND_URL })[key] };
const secrets = { generateSecret: () => 'secret-123', createSecret: async () => {} };
const user = { id: 'u1', username: 'jane' };
const users = {
  findByEmail: async (email) => (email === 'jane@example.test' ? user : null),
  create: async () => user,
};
const sequelize = { transaction: (work) => work({}) };
const profile = { create: async () => ({ id: 'p1' }) };

const auth = new AuthService(
  {},
  users,
  secrets,
  mailer,
  profile,
  profile,
  profile,
  sequelize,
  {},
  config,
);
const accounts = new UsersService(
  mailer,
  config,
  secrets,
  { findOne: async ({ id }) => (id ? user : null) },
  {},
  sequelize,
);

// Quoted-printable: soft line breaks, then escaped bytes.
const decode = (mail) =>
  mail
    .replace(/=\n/g, '')
    .replace(/=([0-9A-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));

async function delivered(name, send, expected) {
  const count = received.length;
  await send();
  for (let tries = 0; received.length === count && tries < 100; tries++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(received.length, count + 1, `${name}: no email arrived`);
  const mail = decode(received.at(-1));
  for (const text of expected) assert.ok(mail.includes(text), `${name}: "${text}" is missing`);
  assert.ok(!/undefined|href=""/.test(mail), `${name}: a value is missing`);
  assert.match(mail, /href="/, `${name}: there is no link`);
  console.log(`ok ${name}`);
}

let failures = 0;
const check = (...args) =>
  delivered(...args).catch((error) => {
    failures++;
    console.error(`FAIL ${error.message}`);
  });

const signUp = {
  username: 'jane',
  email: 'first@example.test',
  password: 'x',
  type: 'PERSON',
  name: 'Jane',
  cpf: '1',
  phone: '1',
};
await check('welcome', () => auth.signUp(signUp), ['jane', `href="${FRONTEND_URL}"`]);
await check('password reset', () => auth.forgotPassword('jane@example.test'), [
  `href="${FRONTEND_URL}/reset-password/secret-123"`,
]);
await check(
  'change email',
  () => accounts.requestChangeEmail({ id: 'u1', email: 'new@example.test' }),
  [`href="${FRONTEND_URL}/change-email/secret-123"`],
);

await app.close();
server.close();
process.exit(failures ? 1 : 0);

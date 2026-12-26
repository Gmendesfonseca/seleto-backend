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
const secrets = {
  generateSecret: () => 'secret-123',
  createSecret: async () => {},
  createEmailChange: async () => true,
  revokeSecrets: async () => {},
  consumeEmailChange: async () => ({
    userId: 'u1',
    email: 'new@example.test',
    previousEmail: 'jane@example.test',
  }),
};
const bcrypt = require('bcrypt');
const user = {
  id: 'u1',
  username: 'jane',
  email: 'jane@example.test',
  password: bcrypt.hashSync('x', 4),
};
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
  { findOne: async () => user, update: async () => user },
  { revokeAll: async () => {} },
  sequelize,
);

// Quoted-printable: soft line breaks, then escaped bytes.
const decode = (mail) =>
  mail
    .replace(/=\n/g, '')
    .replace(/=([0-9A-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));

// One action may send several emails: each expectation is matched to the one for its recipient.
async function delivered(name, send, expected) {
  const count = received.length;
  await send();
  for (let tries = 0; received.length < count + expected.length && tries < 100; tries++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(received.length, count + expected.length, `${name}: an email did not arrive`);
  const mails = received.slice(count).map(decode);
  for (const [to, texts, hidden = []] of expected) {
    const mail = mails.find((candidate) => candidate.split('\n').includes(`To: ${to}`));
    assert.ok(mail, `${name}: nothing was sent to ${to}`);
    for (const text of texts) assert.ok(mail.includes(text), `${name}: "${text}" is missing`);
    for (const text of hidden) assert.ok(!mail.includes(text), `${name}: "${text}" leaked`);
    assert.ok(!/undefined|href=""/.test(mail), `${name}: a value is missing`);
    assert.match(mail, /href="/, `${name}: there is no link`);
  }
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
await check('welcome', () => auth.signUp(signUp), [
  ['first@example.test', ['jane', `href="${FRONTEND_URL}"`]],
]);
await check('password reset', () => auth.forgotPassword('jane@example.test'), [
  ['jane@example.test', [`href="${FRONTEND_URL}/reset-password/secret-123"`]],
]);
// The old address must learn neither the key nor the new address.
const secretFromOld = ['secret-123', 'new@example.test'];
await check(
  'change of email requested',
  () => accounts.requestEmailChange({ id: 'u1', email: 'new@example.test', password: 'x' }),
  [
    ['new@example.test', [`href="${FRONTEND_URL}/change-email/secret-123"`]],
    ['jane@example.test', ['Email change requested'], secretFromOld],
  ],
);
await check('email changed', () => accounts.confirmEmailChange('secret-123'), [
  ['jane@example.test', ['Your email address changed'], secretFromOld],
]);

await app.close();
server.close();
process.exit(failures ? 1 : 0);

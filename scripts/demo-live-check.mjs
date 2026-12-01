// Live status check against a running demo (compose.demo.yaml), with no dependency beyond Node 22+:
// signs in as the demo recruiter, joins the company topic on the notifications socket, changes an
// application's status through the API and expects the broadcast for that application. A join to
// another company's topic must be refused.
//   node scripts/demo-live-check.mjs            run the two checks
//   node scripts/demo-live-check.mjs --canary   run them with deliberately wrong expectations and
//                                               exit 0 only if both fail
import { randomUUID } from 'node:crypto';

const API = process.env.API_URL ?? 'http://localhost:15000/api/v1';
const SOCKET = process.env.NOTIFICATIONS_SOCKET_URL ?? 'ws://localhost:15400/socket';
const EMAIL = process.env.DEMO_LOGIN_EMAIL ?? 'talent@acme.example.com';
const PASSWORD = process.env.DEMO_PASSWORD ?? 'demo-only-not-a-secret';
const EVENT_TIMEOUT_MS = Number(process.env.LIVE_TIMEOUT_MS ?? 15000);
const CANARY = process.argv.includes('--canary');
const STATUSES = ['pending', 'reviewing', 'interview', 'approved', 'rejected', 'withdrawn'];

async function api(method, path, body, token) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}: ${text}`);
  return text ? JSON.parse(text) : undefined;
}

// Phoenix v2 JSON frames are [join_ref, ref, topic, event, payload].
class Channel {
  #socket;
  #pending = new Map();
  #listeners = [];
  #ref = 0;

  static async connect(token) {
    const socket = new WebSocket(`${SOCKET}/websocket?vsn=2.0.0&token=${encodeURIComponent(token)}`);
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('error', () => reject(new Error('socket connection failed')), {
        once: true,
      });
    });
    return new Channel(socket);
  }

  constructor(socket) {
    this.#socket = socket;
    socket.addEventListener('message', ({ data }) => {
      const [, ref, topic, event, payload] = JSON.parse(data);
      if (event === 'phx_reply' && this.#pending.has(ref)) {
        this.#pending.get(ref)(payload);
        this.#pending.delete(ref);
      } else {
        this.#listeners.forEach((listener) => listener({ topic, event, payload }));
      }
    });
  }

  join(topic) {
    const ref = String(++this.#ref);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`no reply to joining ${topic}`)), 5000);
      this.#pending.set(ref, (payload) => {
        clearTimeout(timer);
        resolve(payload);
      });
      this.#socket.send(JSON.stringify([ref, ref, topic, 'phx_join', {}]));
    });
  }

  waitFor(predicate, timeoutMs) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`no matching event within ${timeoutMs} ms`)),
        timeoutMs,
      );
      this.#listeners.push((message) => {
        if (predicate(message)) {
          clearTimeout(timer);
          resolve(message);
        }
      });
    });
  }

  close() {
    this.#socket.close();
  }
}

function claims(token) {
  return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
}

async function context() {
  const { accessToken: token } = await api('POST', '/auth/signin', {
    email: EMAIL,
    password: PASSWORD,
  });
  const { companyId } = claims(token);
  const [vacancy] = (await api('GET', '/vacancies', undefined, token)).data ?? [];
  if (!vacancy) throw new Error('the demo company has no vacancy: is the seed done?');
  const { data: applications } = await api('GET', `/vacancies/${vacancy.id}/applications`, undefined, token);
  if (!applications?.length) throw new Error('the demo vacancy has no application');
  return { token, companyId, application: applications[0] };
}

const nextStatus = (current) => STATUSES[(STATUSES.indexOf(current) + 1) % STATUSES.length];

async function checkBroadcast({ token, companyId, application }, expectedApplicationId) {
  const channel = await Channel.connect(token);
  try {
    const reply = await channel.join(`company:${companyId}`);
    if (reply.status !== 'ok') throw new Error(`joining the own company topic failed: ${JSON.stringify(reply)}`);
    const status = nextStatus(application.status);
    const event = channel.waitFor(
      ({ event: name, payload }) =>
        name === 'application_status_changed' && payload.applicationId === expectedApplicationId,
      EVENT_TIMEOUT_MS,
    );
    await api('PUT', `/applications/${application.id}`, { status }, token);
    const { payload } = await event;
    if (payload.status !== status) throw new Error(`event carries ${payload.status}, expected ${status}`);
    return `application_status_changed for ${payload.applicationId}: ${payload.previousStatus} -> ${payload.status}`;
  } finally {
    channel.close();
  }
}

async function checkForbiddenJoin({ token }, expectRefusal) {
  const channel = await Channel.connect(token);
  try {
    const reply = await channel.join(`company:${randomUUID()}`);
    const refused = reply.status === 'error' && reply.response?.reason === 'forbidden';
    if (refused !== expectRefusal) {
      throw new Error(`join to another company answered ${JSON.stringify(reply)}`);
    }
    return `join to another company topic answered ${JSON.stringify(reply)}`;
  } finally {
    channel.close();
  }
}

async function main() {
  const ctx = await context();
  if (CANARY) {
    // Each check is fed an expectation that cannot hold; it must fail for the check to be trusted.
    const wrongApplication = await checkBroadcast(ctx, randomUUID()).then(
      () => 'passed',
      (error) => error.message,
    );
    const joinTreatedAsSuccess = await checkForbiddenJoin(ctx, false).then(
      () => 'passed',
      (error) => error.message,
    );
    console.log(`canary broadcast for the wrong application: ${wrongApplication}`);
    console.log(`canary join treated as the expected result: ${joinTreatedAsSuccess}`);
    process.exit(wrongApplication !== 'passed' && joinTreatedAsSuccess !== 'passed' ? 0 : 1);
  }
  console.log(`ok    ${await checkBroadcast(ctx, ctx.application.id)}`);
  console.log(`ok    ${await checkForbiddenJoin(ctx, true)}`);
}

main().catch((error) => {
  console.error(`FAIL  ${error.message}`);
  process.exit(1);
});

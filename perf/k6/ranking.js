// Load test for GET /api/v1/vacancies/:id/best-candidates
// Env: BASE_URL, VACANCY_ID (hot vacancy), EMAIL, PASSWORD, LIMIT (optional), RATE, DURATION, VUS
import http from 'k6/http';
import { check, fail } from 'k6';

const BASE = __ENV.BASE_URL || 'http://127.0.0.1:5056';
const VACANCY_ID = __ENV.VACANCY_ID;
const EMAIL = __ENV.EMAIL || 'perf-company@seleto.test';
const PASSWORD = __ENV.PASSWORD || 'Perf#12345';
const RATE = parseInt(__ENV.RATE || '20');
const DURATION = __ENV.DURATION || '60s';
const WARMUP = __ENV.WARMUP || '15s';
const QS = __ENV.LIMIT ? `?limit=${__ENV.LIMIT}` : '';

export const options = {
  scenarios: {
    warmup: {
      executor: 'constant-arrival-rate',
      rate: RATE,
      timeUnit: '1s',
      duration: WARMUP,
      preAllocatedVUs: 20,
      maxVUs: 200,
      exec: 'ranking',
      tags: { phase: 'warmup' },
    },
    measured: {
      executor: 'constant-arrival-rate',
      rate: RATE,
      timeUnit: '1s',
      duration: DURATION,
      startTime: WARMUP,
      preAllocatedVUs: 20,
      maxVUs: 200,
      exec: 'ranking',
      tags: { phase: 'measured' },
    },
  },
  // Informational only: they never gate the baseline.
  thresholds: {
    'http_req_duration{phase:measured}': ['p(95)<500'],
    'http_req_failed{phase:measured}': ['rate<0.01'],
  },
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

export function setup() {
  if (!VACANCY_ID) fail('VACANCY_ID is required');
  const res = http.post(
    `${BASE}/api/v1/auth/signin`,
    JSON.stringify({ email: EMAIL, password: PASSWORD }),
    { headers: { 'Content-Type': 'application/json' } },
  );
  if (res.status !== 200 && res.status !== 201) fail(`signin failed: ${res.status} ${res.body}`);
  const body = res.json();
  const token = body.accessToken || body.access_token || (body.data && body.data.accessToken);
  if (!token) fail(`no token in signin response: ${res.body}`);
  // Sanity check: the endpoint must return a non-empty ranking before the load starts.
  const probe = http.get(`${BASE}/api/v1/vacancies/${VACANCY_ID}/best-candidates${QS}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (probe.status !== 200 || probe.json().length === 0) fail(`probe failed: ${probe.status}`);
  return { token };
}

export function ranking(data) {
  const res = http.get(`${BASE}/api/v1/vacancies/${VACANCY_ID}/best-candidates${QS}`, {
    headers: { Authorization: `Bearer ${data.token}` },
  });
  check(res, {
    'status is 200': (r) => r.status === 200,
    'non-empty array': (r) => r.status === 200 && r.json().length > 0,
  });
}

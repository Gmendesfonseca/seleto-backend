import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { expect, type Page } from '@playwright/test';

export const API_URL = process.env.DEMO_API_URL ?? 'http://localhost:15000/api/v1';
export const UI_URL = process.env.DEMO_UI_URL ?? 'http://localhost:15173';
// The ledger's own published port, an independent oracle: the browser path goes through the marketplace.
export const LEDGER_URL = process.env.DEMO_LEDGER_URL ?? 'http://localhost:15401';
export const PASSWORD = process.env.DEMO_PASSWORD ?? 'demo-only-not-a-secret';
export const EMAIL = {
  company: 'talent@acme.example.com',
  candidate: 'ana@candidates.example.com',
} as const;

export type Role = keyof typeof EMAIL;

export async function signIn(page: Page, role: Role) {
  await page.getByLabel('Email').fill(EMAIL[role]);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

export async function openAs(page: Page, role: Role, route: string) {
  await page.goto(route);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await signIn(page, role);
  await expect(page).toHaveURL(new RegExp(`${route}$`));
}

export async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
}

export async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflow).toBe(false);
}

async function json<T>(url: string, init: RequestInit = {}, token?: string): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
    },
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${init.method ?? 'GET'} ${url} -> ${response.status} ${text}`);
  return (text ? JSON.parse(text) : undefined) as T;
}

export async function apiSignIn(email: string, password = PASSWORD) {
  const { accessToken } = await json<{ accessToken: string }>(`${API_URL}/auth/signin`, {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  return accessToken;
}

export function claims(token: string): { companyId?: string; profileId: string } {
  return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
}

function cnpj(): string {
  const digits = Array.from({ length: 8 }, () => Math.floor(Math.random() * 10)).concat(0, 0, 0, 1);
  for (const weights of [
    [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2],
    [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2],
  ]) {
    const sum = weights.reduce((total, weight, i) => total + weight * digits[i], 0);
    const rest = sum % 11;
    digits.push(rest < 2 ? 0 : 11 - rest);
  }
  return digits.join('');
}

export async function createOtherCompany(): Promise<string> {
  const suffix = Math.random().toString(36).slice(2, 10);
  const email = `other-${suffix}@rival.example.com`;
  await json(`${API_URL}/auth/signup`, {
    method: 'POST',
    body: JSON.stringify({
      username: `rival-${suffix}`,
      name: `Rival ${suffix}`,
      email,
      type: 'COMPANY',
      cnpj: cnpj(),
      phone: `+55119${Math.floor(10000000 + Math.random() * 89999999)}`,
      password: PASSWORD,
    }),
  });
  return apiSignIn(email);
}

export async function postGigAs(token: string, title: string): Promise<number> {
  const gig = await json<{ id: number }>(
    `${UI_URL}/marketplace-api/gigs`,
    {
      method: 'POST',
      body: JSON.stringify({ title, description: 'Not yours', budget_cents: 5000 }),
    },
    token,
  );
  return gig.id;
}

export async function ledgerBalance(account: string): Promise<number> {
  const response = await fetch(`${LEDGER_URL}/balances/${encodeURIComponent(account)}`);
  if (response.status === 404) return 0;
  if (!response.ok) throw new Error(`ledger ${account} -> ${response.status}`);
  return ((await response.json()) as { balanceCents: number }).balanceCents;
}

export async function marketplaceGet<T>(path: string, token: string): Promise<T> {
  return json<T>(`${UI_URL}/marketplace-api${path}`, {}, token);
}

export function moneyPattern(cents: number): RegExp {
  const formatted = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
    .format(cents / 100)
    .replace(/\u00a0/g, ' ');
  return new RegExp(formatted.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s'));
}

const COMPOSE_FILE = path.resolve(__dirname, '../../compose.demo.yaml');

/**
 * Stops a demo service, or brings it back and waits until it is healthy. The project name comes
 * from COMPOSE_PROJECT_NAME when set.
 */
export function service(action: 'stop' | 'restore', name: string) {
  const args = action === 'stop' ? ['stop', name] : ['up', '-d', '--wait', '--no-recreate', name];
  execFileSync('docker', ['compose', '-f', COMPOSE_FILE, ...args], { stdio: 'inherit' });
}

export async function awardGig(companyToken: string, candidateToken: string): Promise<number> {
  const gigId = await postGigAs(companyToken, `Awarded gig ${Date.now()}`);
  const bid = await json<{ id: number }>(
    `${UI_URL}/marketplace-api/gigs/${gigId}/bids`,
    { method: 'POST', body: JSON.stringify({ amount_cents: 7000, message: 'Ready' }) },
    candidateToken,
  );
  await json(
    `${UI_URL}/marketplace-api/gigs/${gigId}/bids/${bid.id}/accept`,
    { method: 'POST' },
    companyToken,
  );
  return gigId;
}

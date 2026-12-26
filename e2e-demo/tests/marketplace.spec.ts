import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  apiSignIn,
  claims,
  EMAIL,
  ledgerBalance,
  marketplaceGet,
  moneyPattern,
  UI_URL,
  openAs,
  signIn,
  signOut,
} from './helpers';

const BID_CENTS = 90_000;
// Lets the canary run assert a wrong amount to prove the spec can fail.
const EXPECTED_PAYABLE_OFFSET = Number(process.env.E2E_EXPECTED_PAYABLE_OFFSET ?? 0);

function balance(ledger: Locator, page: Page, account: string) {
  return ledger.locator('div', { has: page.getByText(account, { exact: true }) }).locator('dd');
}

test('company posts a gig, a candidate bids, the company accepts, funds and releases', async ({
  page,
}) => {
  const title = `Landing page ${Date.now()}`;
  const profileId = claims(await apiSignIn(EMAIL.candidate)).profileId;
  const companyToken = await apiSignIn(EMAIL.company);
  const payable = `candidate_payable:${profileId}`;
  const payableBefore = await ledgerBalance(payable);

  await openAs(page, 'company', '/marketplace');
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Description').fill('One page, responsive');
  await page.getByLabel('Budget (cents, BRL)').fill('100000');
  await page.getByRole('button', { name: 'Post gig' }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await signOut(page);

  await signIn(page, 'candidate');
  await page.getByRole('link', { name: 'Marketplace' }).click();
  const card = page.getByRole('listitem').filter({ hasText: title });
  await card.getByRole('link', { name: /View and bid/ }).click();
  await page.getByLabel('Your price (cents, BRL)').fill(String(BID_CENTS));
  await page.getByLabel('Message (optional)').fill('I can start Monday');
  await page.getByRole('button', { name: 'Send bid' }).click();
  await expect(page.getByRole('status')).toContainText('pending');
  await signOut(page);

  await signIn(page, 'company');
  await page.getByRole('link', { name: 'Marketplace' }).click();
  await page
    .getByRole('listitem')
    .filter({ hasText: title })
    .getByRole('link', { name: /Bids and payment/ })
    .click();
  const gigId = Number(new URL(page.url()).pathname.split('/').pop());
  await expect(page.getByText('I can start Monday')).toBeVisible();
  await page.getByRole('button', { name: /Accept bid/ }).click();

  const escrow = page.getByRole('region', { name: 'Escrow' });
  await expect(escrow).toContainText('pending');
  await escrow.getByRole('button', { name: 'Fund escrow' }).click();
  await expect(escrow.getByRole('status')).toContainText('payment provider');
  // The button only exists once the payment provider's webhook marked the escrow funded.
  await expect(escrow.getByRole('button', { name: 'Release to candidate' })).toBeVisible({
    timeout: 60_000,
  });
  await expect(escrow).toContainText('funded');

  const ledger = page.getByRole('region', { name: 'Ledger balances' });
  await expect(balance(ledger, page, `escrow:${gigId}`)).toContainText(moneyPattern(BID_CENTS));

  await escrow.getByRole('button', { name: 'Release to candidate' }).click();
  await page.getByRole('button', { name: 'Confirm release' }).click();
  await expect(escrow).toContainText('released to the candidate', { timeout: 60_000 });
  await expect(balance(ledger, page, `escrow:${gigId}`)).toContainText(moneyPattern(0));
  await expect(balance(ledger, page, payable)).toContainText(
    moneyPattern(payableBefore + BID_CENTS + EXPECTED_PAYABLE_OFFSET),
  );

  // The list is read from the server (mine=true), so a reload keeps the awarded gig.
  const [{ status }] = (
    await marketplaceGet<{ id: number; status: string }[]>('/gigs?mine=true', companyToken)
  ).filter((gig) => gig.id === gigId);
  expect(status).not.toBe('open');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Ledger balances' })).toBeVisible();
  await page.getByRole('link', { name: 'Marketplace' }).click();
  const awarded = page.getByRole('listitem').filter({ hasText: title });
  await expect(awarded.locator('.mkt-badge')).toHaveText(status);
  await signOut(page);

  await signIn(page, 'candidate');
  await page.getByRole('link', { name: 'Marketplace' }).click();
  const myBids = page.getByRole('region', { name: 'My bids' });
  const myBid = myBids.getByRole('listitem').filter({ hasText: title });
  await expect(myBid).toContainText('accepted');
  await expect(myBid).toContainText(moneyPattern(BID_CENTS));

  // The browser no longer reaches the ledger: only the marketplace reads it, server-side.
  const account = encodeURIComponent(`escrow:${gigId}`);
  const proxied = await fetch(`${UI_URL}/ledger-api/balances/${account}`);
  expect(proxied.status).toBe(404);
});

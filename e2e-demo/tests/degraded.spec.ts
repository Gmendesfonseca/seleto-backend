import { expect, test, type Page } from '@playwright/test';
import { apiSignIn, awardGig, EMAIL, ledgerBalance, openAs, service } from './helpers';

// Matches the bid amount awardGig accepts.
const AWARDED_CENTS = 7_000;

// These tests stop a demo service, so they must not run next to anything else.
test.describe.configure({ mode: 'serial' });

async function openAwardedGig(page: Page) {
  const gigId = await awardGig(await apiSignIn(EMAIL.company), await apiSignIn(EMAIL.candidate));
  await openAs(page, 'company', `/marketplace/gigs/${gigId}`);
  return { gigId, escrow: page.getByRole('region', { name: 'Escrow' }) };
}

test('funding is refused with a clear message while the payment provider is down', async ({
  page,
}) => {
  const { escrow } = await openAwardedGig(page);
  service('stop', 'psp');
  try {
    await escrow.getByRole('button', { name: 'Fund escrow' }).click();
    await expect(page.getByRole('alert')).toContainText('The payment provider is unavailable');
    await expect(escrow.getByRole('button', { name: 'Fund escrow' })).toBeEnabled();
  } finally {
    service('restore', 'psp');
  }
});

test('funding with a lagging ledger keeps the timeout message and a retry that funds once', async ({
  page,
}) => {
  const { gigId, escrow } = await openAwardedGig(page);
  const account = `escrow:${gigId}`;
  // The ledger is fed by the marketplace's outbox relay. With the relay stopped the escrow still
  // becomes funded, but its balance never reaches the ledger, which is the case the message is for.
  service('stop', 'marketplace-relay');
  try {
    await escrow.getByRole('button', { name: 'Fund escrow' }).click();
    await expect(escrow.getByRole('status')).toContainText('payment provider');
    // The page only re-reads the escrow when its polling gives up, so "funded" shows up together
    // with the timeout message, and the message must survive that status change.
    const timeout = page.getByRole('alert');
    await expect(timeout).toContainText('This is taking longer than expected', { timeout: 60_000 });
    await expect(escrow).toContainText('funded');
    await expect(timeout).toContainText('This is taking longer than expected');
    await expect(page.getByRole('button', { name: 'Retry funding' })).toBeVisible();
    expect(await ledgerBalance(account)).toBe(0);
  } finally {
    service('restore', 'marketplace-relay');
  }

  await page.getByRole('button', { name: 'Retry funding' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0, { timeout: 30_000 });
  await expect(escrow.getByRole('button', { name: 'Release to candidate' })).toBeVisible();
  await expect.poll(() => ledgerBalance(account), { timeout: 30_000 }).toBe(AWARDED_CENTS);
  // A second charge would add another funding to the escrow account.
  await page.waitForTimeout(5_000);
  expect(await ledgerBalance(account)).toBe(AWARDED_CENTS);
});

test('balances show the unavailable message while the ledger is down and recover on retry', async ({
  page,
}) => {
  const { escrow } = await openAwardedGig(page);
  await expect(escrow).toContainText('pending');
  const balances = page.getByRole('region', { name: 'Ledger balances' });
  service('stop', 'ledger');
  try {
    await balances.getByRole('button', { name: 'Refresh' }).click();
    await expect(balances.getByRole('alert')).toContainText('balances are unavailable');
  } finally {
    service('restore', 'ledger');
  }

  // The ledger accepts connections shortly after the container is up.
  await expect(async () => {
    await balances.getByRole('button', { name: 'Try again' }).click();
    await expect(balances.getByText('No entries yet').first()).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
});

import { expect, test, type Page } from '@playwright/test';
import { apiSignIn, awardGig, claims, EMAIL, ledgerBalance, openAs, signIn, signOut } from './helpers';

const CENTS = 7_000;
const panel = (page: Page) => page.getByRole('region', { name: 'Escrow' });
const click = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();

async function fundedGig(page: Page) {
  const gigId = await awardGig(await apiSignIn(EMAIL.company), await apiSignIn(EMAIL.candidate));
  await openAs(page, 'company', `/marketplace/gigs/${gigId}`);
  await click(page, 'Fund escrow');
  await expect(panel(page)).toContainText('The escrow is funded', { timeout: 60_000 });
  await expect.poll(() => ledgerBalance(`escrow:${gigId}`), { timeout: 30_000 }).toBe(CENTS);
  return gigId;
}

async function switchTo(page: Page, role: 'company' | 'candidate', gigId: number) {
  await signOut(page);
  await signIn(page, role);
  await page.getByRole('link', { name: 'Marketplace' }).click();
  await page.locator(`a[href$="/marketplace/gigs/${gigId}"]`).first().click();
}

test('company disputes, candidate concedes and the company is refunded', async ({ page }) => {
  const payable = `candidate_payable:${claims(await apiSignIn(EMAIL.candidate)).profileId}`;
  const before = await ledgerBalance(payable);
  const gigId = await fundedGig(page);
  await click(page, 'Open a dispute');
  await page.getByLabel('Reason for the dispute').fill('Nothing was delivered');
  await click(page, 'Send dispute');
  await expect(panel(page)).toContainText('This escrow is disputed');
  await switchTo(page, 'candidate', gigId);
  await expect(panel(page)).toContainText('Nothing was delivered');
  await click(page, 'Concede and refund the company');
  await click(page, 'Confirm refund');
  await expect(panel(page)).toContainText('The money was refunded to the company', { timeout: 60_000 });
  await expect.poll(() => ledgerBalance(`escrow:${gigId}`), { timeout: 30_000 }).toBe(0);
  expect(await ledgerBalance(payable)).toBe(before);
});

test('company releases and the candidate collects the payout', async ({ page }) => {
  const payable = `candidate_payable:${claims(await apiSignIn(EMAIL.candidate)).profileId}`;
  const before = await ledgerBalance(payable);
  const gigId = await fundedGig(page);
  await click(page, 'Release to candidate');
  await click(page, 'Confirm release');
  await expect.poll(() => ledgerBalance(payable), { timeout: 30_000 }).toBe(before + CENTS);
  await switchTo(page, 'candidate', gigId);
  await click(page, 'Collect payout');
  await expect(panel(page)).toContainText('Payout paid', { timeout: 60_000 });
  await expect.poll(() => ledgerBalance(payable), { timeout: 30_000 }).toBe(before);
});

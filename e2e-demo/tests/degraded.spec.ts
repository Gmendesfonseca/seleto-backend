import { expect, test, type Page } from '@playwright/test';
import { apiSignIn, awardGig, EMAIL, openAs, service } from './helpers';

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

test('funding that never settles shows a timeout message with a retry', async ({ page }) => {
  const { gigId, escrow } = await openAwardedGig(page);
  // The marketplace marks the escrow funded as soon as the provider's webhook lands, and the page
  // then drops its own timeout message. Reporting the escrow as pending keeps the page waiting
  // for a webhook that never comes, which is the case the message exists for.
  await page.route(`**/marketplace-api/gigs/${gigId}/escrow`, async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), status: 'pending' } });
  });

  await escrow.getByRole('button', { name: 'Fund escrow' }).click();
  await expect(escrow.getByRole('status')).toContainText('payment provider');
  await expect(page.getByRole('alert')).toContainText('This is taking longer than expected', {
    timeout: 60_000,
  });
  await expect(page.getByRole('button', { name: 'Retry funding' })).toBeVisible();
});

import { expect, test } from '@playwright/test';
import {
  apiSignIn,
  createOtherCompany,
  expectNoHorizontalScroll,
  openAs,
  postGigAs,
  signIn,
  signOut,
} from './helpers';

test('a wrong password is announced and the user stays on the sign-in page', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Email').fill('talent@acme.example.com');
  await page.getByLabel('Password').fill('wrong-password');
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page.getByRole('alert')).toHaveText('The email or password is incorrect');
  await expect(page).toHaveURL(/\/signin$/);
});

test('the ranking still renders after signing in as the company', async ({ page }) => {
  await openAs(page, 'company', '/');
  await page.getByRole('link', { name: 'Vacancy ranking' }).click();
  await expect(page.getByTestId('ranking-row').first()).toBeVisible();
  expect(await page.getByTestId('ranking-row').count()).toBeGreaterThanOrEqual(5);
});

test("another company's gig is reported as not accessible", async ({ page }) => {
  const rivalGigId = await postGigAs(await createOtherCompany(), `Rival gig ${Date.now()}`);
  await openAs(page, 'company', '/');
  await page.goto(`/marketplace/gigs/${rivalGigId}`);
  await expect(page.getByRole('alert')).toContainText('You cannot open this gig');
});

for (const [name, width] of [
  ['375px', 375],
  ['1440px', 1440],
] as const) {
  test(`company and candidate marketplace views fit at ${name} without horizontal scroll`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await openAs(page, 'company', '/marketplace');
    await expect(page.getByRole('heading', { name: 'Post a gig' })).toBeVisible();
    await expectNoHorizontalScroll(page);

    await signOut(page);
    await signIn(page, 'candidate');
    await page.getByRole('link', { name: 'Marketplace' }).click();
    await expect(page.getByRole('heading', { name: 'Open gigs', exact: true })).toBeVisible();
    await expectNoHorizontalScroll(page);
  });
}

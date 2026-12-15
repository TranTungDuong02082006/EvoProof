import { test, expect, type Page } from '@playwright/test';

const fixedRun = '00000000-0000-4000-8000-000000000004';
const weakRun = '00000000-0000-4000-8000-000000000001';
const staleRun = '00000000-0000-4000-8000-000000000003';
const nav = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Workspace navigation' }).getByRole('button', { name, exact: true });
const candidate = (page: Page) =>
  page.getByRole('group', { name: 'Supported fixture revisions' }).getByRole('combobox').nth(1);

const openReview = async (page: Page) =>
  page.getByRole('button', { name: 'Review decision', exact: true }).click();
const closeReview = async (page: Page) => page.getByRole('button', { name: 'Close review' }).click();
async function requestEvolution(page: Page, scenario = '') {
  await page.goto(`/?mock=1&view=evolution&scenario=${scenario}`);
  await page.getByLabel('Backlog Jira issue').fill('EVO-102');
  await page.getByRole('checkbox', { name: /I reviewed both Jira sources/ }).check();
  await page.getByRole('button', { name: 'Confirm backlog contract' }).click();
  await expect(page.getByRole('button', { name: 'Run evolution test' })).toBeEnabled();
  await page.getByRole('button', { name: 'Run evolution test' }).click();
  await expect(page.getByRole('heading', { name: 'Trial comparison' })).toBeVisible({ timeout: 10000 });
}

test('request, poll, inspect mutation evidence and record a revision-bound decision', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?mock=1');
  await candidate(page).selectOption({ label: 'weak · d2c02c31560c' });
  await page.getByRole('button', { name: 'Request verification', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Review verdict' })).toBeVisible();
  await expect(page.getByText('Completed', { exact: true })).toBeVisible({ timeout: 10000 });
  await page.getByText('Test effectiveness', { exact: true }).last().click();
  await expect(page.getByRole('heading', { name: /Independent mutation witness/ })).toBeVisible();
  await expect(page.getByText('Test weakness', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mutated copy · Fixture suite · Passed' })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Mutated copy · Independent mutation witness · Failed' }),
  ).toBeVisible();
  await openReview(page);
  await expect(page.getByRole('radio', { name: /^Approve/ })).toBeDisabled();
  await page.getByRole('radio', { name: /^Request changes/ }).check();
  await page
    .getByLabel('Review rationale')
    .fill('Strengthen retry tests and remove the direct infrastructure import.');
  await page.getByRole('button', { name: 'Record decision' }).click();
  await expect(page.getByText('Decision recorded for this run.')).toBeVisible();
  await expect(page.getByText('sample-reviewer', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('green evidence enables approval and persists its rationale', async ({ page }) => {
  await page.goto('/?mock=1&view=passport');
  await openReview(page);
  await expect(page.getByRole('radio', { name: /^Approve/ })).toBeEnabled();
  await page.getByRole('radio', { name: /^Approve/ }).check();
  await page.getByLabel('Review rationale').fill('All required checks pass for this exact candidate.');
  await page.getByRole('button', { name: 'Record decision' }).click();
  await expect(page.getByText('Decision recorded for this run.')).toBeVisible();
  await expect(page.locator('.decision-rationale')).toHaveText(
    'All required checks pass for this exact candidate.',
  );
});

test('timed-out execution remains unverified and a rerun gets a new identity', async ({ page }) => {
  await page.goto('/?mock=1&view=passport&scenario=timeout');
  await expect(page.getByText('The execution deadline was reached.', { exact: false })).toBeVisible();
  await openReview(page);
  await expect(page.getByRole('radio', { name: /^Approve/ })).toBeDisabled();
  await expect(page.locator('.list button').first()).toHaveCount(0);
  await closeReview(page);
  await page.getByRole('button', { name: 'Run again', exact: true }).click();
  await expect(page.locator('.identity-details')).not.toContainText('00000000-0000-4000-8000-000000000005');
  await expect(page.getByText('The execution deadline was reached.', { exact: false })).toBeVisible({
    timeout: 10000,
  });
});

test('stale historical evidence blocks decisions and reruns', async ({ page }) => {
  await page.goto(`/?mock=1&view=history`);
  await page.getByRole('button', { name: `Open run ${staleRun}`, exact: true }).click();
  await expect(
    page.getByText('This report belongs to an older source or contract.', { exact: false }),
  ).toBeVisible();
  await openReview(page);
  await expect(page.getByRole('button', { name: 'Record decision' })).toBeDisabled();
  await closeReview(page);
  await expect(page.getByRole('button', { name: 'Run again', exact: true })).toBeDisabled();
});

test('review authorization errors retain the unsaved rationale', async ({ page }) => {
  await page.goto('/?mock=1&view=passport&scenario=review-denied');
  await openReview(page);
  await page.getByLabel('Review rationale').fill('Evidence reviewed.');
  await page.getByRole('button', { name: 'Record decision' }).click();
  await expect(page.getByRole('alert')).toContainText('Your Jira permissions');
  await expect(page.getByLabel('Review rationale')).toHaveValue('Evidence reviewed.');
  await expect(page.getByText('Decision recorded for this run.')).toHaveCount(0);
});

test('history pagination and compatible comparisons preserve both run identities', async ({ page }) => {
  await page.goto('/?mock=1&view=history');
  await page.getByRole('button', { name: 'Load more' }).click();
  await page.getByRole('checkbox', { name: `Compare run ${fixedRun}`, exact: true }).check();
  await page.getByRole('checkbox', { name: `Compare run ${weakRun}`, exact: true }).check();
  await page.getByRole('button', { name: 'Compare selected' }).click();
  const comparison = page.getByRole('region', { name: 'Run comparison' });
  await expect(comparison.getByRole('table')).toBeVisible();
  await expect(comparison).toContainText(fixedRun);
  await expect(comparison).toContainText(weakRun);
  const mutation = comparison.getByRole('row', { name: 'Test effectiveness Passed Failed' });
  await expect(mutation).toBeVisible();
});

test('incompatible contract scopes are disclosed without a misleading check comparison', async ({ page }) => {
  await page.goto('/?mock=1&view=history');
  await page.getByRole('checkbox', { name: `Compare run ${fixedRun}`, exact: true }).check();
  await page.getByRole('checkbox', { name: `Compare run ${staleRun}`, exact: true }).check();
  await page.getByRole('button', { name: 'Compare selected' }).click();
  const comparison = page.getByRole('region', { name: 'Run comparison' });
  await expect(comparison).toContainText('These runs have different scopes.');
  await expect(comparison.getByRole('table')).toHaveCount(0);
});

test('backlog confirmation unlocks evolution and renders actual trial evidence', async ({ page }) => {
  await requestEvolution(page);
  await expect(page.locator('.trial-card')).toHaveCount(2);
  await expect(page.locator('.trial-card').first()).toContainText('billing.ts');
  const billing = page.locator('.module').filter({ hasText: 'billing.ts' });
  await expect(billing.locator('span').nth(1)).toHaveText('Changed');
  await expect(billing.locator('span').nth(2)).toHaveText('Not listed');
  await openReview(page);
  await expect(page.getByRole('radio', { name: /^Approve/ })).toBeDisabled();
});

test('incomplete trial execution stays inconclusive and unverified', async ({ page }) => {
  await requestEvolution(page, 'inconclusive');
  await expect(page.getByRole('region', { name: 'Evolution comparison' })).toContainText('Inconclusive:');
  await expect(page.locator('.outcomes')).toContainText('Not verified');
  await page.locator('.comparison').filter({ hasText: 'Not verified' }).first().click();
  await expect(page.locator('.trial-card').first()).toContainText('Not verified');
  await openReview(page);
  await expect(page.getByRole('radio', { name: /^Approve/ })).toBeDisabled();
});

test('scope-mismatched reports are discarded before evidence or review is rendered', async ({ page }) => {
  await page.goto('/?mock=1&view=passport&scenario=mismatched-evidence');
  await expect(page.getByRole('alert')).toContainText('The response does not match this run.');
  await expect(page.locator('.list button').first()).toHaveCount(0);
  await expect(page.locator('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Record decision' })).toHaveCount(0);
});

test('a direct run link opens the requested revision rather than the sample default', async ({ page }) => {
  await page.goto(`/?mock=1&view=passport&run=${weakRun}`);
  await expect(page.locator('.list button').first()).toBeVisible();
  await expect(page.locator('.identity-grid').first()).toContainText('weak');
  await openReview(page);
  await expect(page.getByRole('radio', { name: /^Approve/ })).toBeDisabled();
});

test('history service errors remain retryable', async ({ page }) => {
  await page.goto('/?mock=1&view=history&scenario=history-unavailable');
  await expect(page.getByRole('alert')).toContainText('EvoProof is unavailable');
  await page.getByRole('button', { name: 'Retry history' }).click();
  await expect(page.getByRole('alert')).toContainText('EvoProof is unavailable');
  await expect(page.getByRole('heading', { name: 'No verification runs yet' })).toHaveCount(0);
});

test('standalone access without the explicit sample flag requires Jira context', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Connect to your work item' })).toBeVisible();
  await expect(page.getByText('Sample Jira data')).toHaveCount(0);
  await expect(page.locator('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Record decision' })).toHaveCount(0);
});

test('an uncertain submission retries without creating a duplicate run', async ({ page }) => {
  await page.goto('/?mock=1&scenario=request-retry');
  await candidate(page).selectOption({ label: 'fixed · f1d9d5934c97' });
  await page.getByRole('button', { name: 'Request verification', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('EvoProof is unavailable');
  await page.getByRole('button', { name: 'Request verification', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Review verdict' })).toBeVisible();
  await nav(page, 'History').click();
  await page.getByRole('button', { name: 'Load more' }).click();
  await expect(page.locator('.history-table tbody tr')).toHaveCount(5);
});

test('assessment failure offers a retry and no decision form', async ({ page }) => {
  await page.goto('/?mock=1&view=passport&scenario=assessment-unavailable');
  await expect(page.getByRole('alert')).toContainText('EvoProof is unavailable');
  await expect(page.getByRole('button', { name: 'Retry assessment' })).toBeVisible();
  await expect(page.locator('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Record decision' })).toHaveCount(0);
});

test('empty history guides the reviewer back to revision selection', async ({ page }) => {
  await page.goto('/?mock=1&view=history&scenario=empty-history');
  await expect(page.getByRole('heading', { name: 'No verification runs yet' })).toBeVisible();
  await page.getByRole('button', { name: 'Choose revisions' }).click();
  await expect(page.getByRole('heading', { name: 'Engineering Contract', exact: true })).toBeVisible();
});

test('mobile themes, keyboard disclosure and layout remain usable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?mock=1&view=passport');
  await expect(page.getByRole('status', { name: 'Review verdict' })).toBeVisible();
  await page.getByLabel('Appearance').selectOption('dark');
  await expect(page.locator('html')).toHaveAttribute('data-evoproof-theme', 'dark');
  const summary = page.locator('.identity-details > summary');
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText(fixedRun, { exact: true }).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: '../.evoproof/ui-results/passport-mobile-dark.png', fullPage: true });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-evoproof-theme', 'dark');
  await page.getByLabel('Appearance').selectOption('light');
  await expect(page.locator('html')).toHaveAttribute('data-evoproof-theme', 'light');
});

test('a failing PR backlog condition surfaces its counterexample and blocks approval', async ({ page }) => {
  await page.goto('/?mock=1&view=passport&scenario=pull-fail');
  const verdict = page.getByRole('status', { name: 'Review verdict' });
  await expect(verdict).toContainText('Expected 1 capture, observed 2');
  await expect(verdict).toContainText('different receipt');
  await expect(verdict.getByRole('link', { name: 'Open PR #2' })).toHaveAttribute(
    'href',
    'https://github.com/example/billing/pull/2',
  );
  await openReview(page);
  await expect(page.getByRole('radio', { name: /^Approve/ })).toBeDisabled();
});

test('a verified PR head exposes the server verdict and permits a recorded approval', async ({ page }) => {
  await page.goto('/?mock=1&view=passport&scenario=pull-fixed');
  await expect(page.getByRole('status', { name: 'Review verdict' })).toContainText('Ready for review');
  await openReview(page);
  await page.getByRole('radio', { name: /^Approve/ }).check();
  await page.getByRole('button', { name: 'Record decision' }).click();
  await expect(page.getByText('Decision recorded for this run.')).toBeVisible();
});

test('a single capture with the wrong amount blocks approval and exposes the amount mismatch', async ({
  page,
}) => {
  await page.goto('/?mock=1&view=passport&scenario=pull-amount');
  const verdict = page.getByRole('status', { name: 'Review verdict' });
  await expect(verdict).toContainText('Request changes');
  await expect(verdict).toContainText('Requested 2500, captured 2501.');
  await expect(verdict).not.toContainText('different receipt');
  await openReview(page);
  await expect(page.getByRole('radio', { name: /^Approve/ })).toBeDisabled();
});

import { test, expect, type Page } from '@playwright/test';
import samples from '../src/sample-reports.json' with { type: 'json' };
import { proofMatrix, assertionDiff, paymentRows } from '../src/observations';
import type { Evidence } from '../src/types';
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
const weak = '00000000-0000-4000-8000-000000000001';
const url = 'https://github.com/example/billing/pull/2';
const open = (p: Page, scenario: string, view = 'passport') =>
  p.goto('/?mock=1&view=' + view + '&scenario=' + scenario);
test('proof matrix binds actual candidate observations and nested mutant probes by identity', () => {
  const { candidate_sha, checks } = samples.weak;
  const data = structuredClone(checks) as Evidence[];
  const matrix = proofMatrix([...data].reverse(), candidate_sha);
  expect(matrix.map((x) => x?.status)).toEqual(['passed', 'passed', 'passed', 'failed']);
  expect(matrix.map((x) => x?.duration_ms)).toEqual([91, 99, 87, 80]);
  expect(assertionDiff(matrix[3]!.observed)).toEqual({ expected: 'payment-2-25', actual: 'payment-1-25' });
  expect(assertionDiff("+ 'unexpected'\n- 'unrelated'")).toBeNull();
  expect(proofMatrix(data, 'different')).toEqual([undefined, undefined, undefined, undefined]);
  const mutation = data.find((c) => c.id === 'mutation')!;
  delete mutation.witness;
  mutation.mutated_suite = { observed: 'No output', status: 'not_verified' };
  data.find((c) => c.id === 'idempotency')!.revision_sha = 'another';
  const partial = proofMatrix(data, candidate_sha);
  expect(partial.map((x) => x?.status)).toEqual(['passed', 'not_verified', undefined, undefined]);
  expect(
    proofMatrix(samples.fixed.checks as Evidence[], samples.fixed.candidate_sha).map((x) => x?.status),
  ).toEqual(['passed', 'failed', 'passed', 'failed']);
});
test('payment amounts use the correct input and unknown phases remain unavailable', () => {
  const rows = paymentRows({
    expected: { sameReceipt: true },
    observed: {},
    input: { payment: { amount: 90 }, freshPayment: { amount: 75 } },
    ledger: [{ phase: 'fresh', amount: 76 }, { phase: 'retry', amount: 90 }, { amount: 0 }],
  });
  expect(rows.map((r) => [r.expected, r.actual])).toEqual([
    [true, undefined],
    [75, 76],
    [90, 90],
    [undefined, 0],
  ]);
});
test('approve catalog contract, swap snapshots and observe queued, running and completed', async ({
  page,
}) => {
  await open(page, 'unapproved', 'contract');
  await expect(button(page, 'Approve contract')).toBeDisabled();
  await page.getByRole('checkbox').check();
  await button(page, 'Approve contract').click();
  const candidate = page.getByLabel('Candidate revision');
  await candidate.selectOption({ index: 2 });
  const original = await candidate.inputValue();
  await button(page, 'Swap revisions').click();
  expect(await page.getByLabel('Base revision').inputValue()).toBe(original);
  await button(page, 'Swap revisions').click();
  await button(page, 'Request verification').click();
  for (const label of ['Queued', 'Running', 'Completed'])
    await expect(page.locator('.context .badge')).toHaveText(label);
  await expect(page.locator('.mutation')).toBeVisible();
});
for (const [scenario, label] of [
  ['approval-denied', 'Your Jira permissions'],
  ['stale', 'Stale contract'],
  ['request-stale', 'source or contract changed'],
  ['request-denied', 'Your Jira permissions'],
  ['unavailable', 'EvoProof is unavailable'],
]) {
  test('contract guard ' + scenario, async ({ page }) => {
    await open(page, scenario, 'contract');
    if (scenario === 'approval-denied') {
      await page.getByRole('checkbox').check();
      await button(page, 'Approve contract').click();
    }
    if (scenario.startsWith('request-')) {
      await page.getByLabel('Candidate revision').selectOption({ index: 2 });
      await button(page, 'Request verification').click();
    }
    await expect(page.getByText(label, { exact: false }).first()).toBeVisible();
    if (scenario === 'stale' || scenario === 'request-stale')
      await expect(page.getByLabel('Candidate revision')).toBeDisabled();
    await expect(page.locator('.judgment')).toHaveCount(0);
  });
}
test('scenario digest is invalidated on edit and linked PR request uses linked target', async ({ page }) => {
  await open(page, '', 'contract');
  await page.locator('.prSetup summary').click();
  await page.getByLabel('GitHub pull request URL').fill(url);
  const back = page.getByLabel('Backlog Jira issue');
  await back.fill('EVO-102');
  await button(page, 'Preview Jira scenario').click();
  await expect(button(page, 'Approve this scenario')).toBeVisible();
  await back.fill('EVO-103');
  await expect(button(page, 'Approve this scenario')).toHaveCount(0);
  await button(page, 'Preview Jira scenario').click();
  await button(page, 'Approve this scenario').click();
  await button(page, 'Verify latest PR commit').click();
  await expect(page.locator('.judgment')).toContainText('Ready for review', { timeout: 10000 });
  await expect(page.getByRole('link', { name: 'Backlog source' })).toHaveAttribute('href', /EVO-103$/);
});
test('unsupported scenario cannot be approved', async ({ page }) => {
  await open(page, 'unsupported-scenario', 'contract');
  await page.locator('.prSetup summary').click();
  await page.getByLabel('GitHub pull request URL').fill(url);
  await page.getByLabel('Backlog Jira issue').fill('EVO-102');
  await button(page, 'Preview Jira scenario').click();
  await expect(page.getByText(/Add a supported/)).toBeVisible();
  await expect(button(page, 'Approve this scenario')).toHaveCount(0);
});
test('explicit unavailable probes and missing comparison rows', async ({ page }) => {
  await open(page, 'missing-evidence');
  await page.getByText('Test effectiveness', { exact: true }).click();
  await expect(page.locator('.tile.absent')).toHaveCount(2);
  await expect(page.locator('#measurement')).toContainText('Unavailable');
  await button(page, 'Review decision').click();
  await expect(page.getByRole('radio', { name: /Approve/ })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(button(page, 'Review decision')).toBeFocused();
  await button(page, 'History').click();
  await button(page, 'Load more').click();
  for (const id of [weak, weak.slice(0, -1) + '4']) await page.getByLabel('Compare run ' + id).check();
  await button(page, 'Compare selected').click();
  await expect(page.locator('.summaryCount')).toHaveText('2 of 4 check outcomes changed · 1 not comparable');
  await expect(page.locator('.comparison-table')).toContainText('Unavailable');
  await button(page, 'Test effectiveness').click();
  await expect(page.locator('.observed')).toContainText('Fixture tests rejected');
});
test('candidate defect, missing mutant observations and keyboard navigation', async ({ page }) => {
  await page.goto('/?mock=1&view=passport&run=' + weak.slice(0, -1) + '2');
  await expect(page.getByText('Confirmed defect in retry behavior')).toBeVisible();
  await page.getByRole('button', { name: /Test effectiveness/ }).press('Enter');
  await expect(page.locator('.tile.absent')).toHaveCount(2);
  await page.locator('.tile').nth(2).press('Enter');
  await expect(page.locator('#measurement')).toContainText('Candidate');
});
for (const scenario of ['stale-head', 'freshness-unavailable', 'failed', 'pull-advisory', 'wrong-revision']) {
  test('evidence guard ' + scenario, async ({ page }) => {
    await open(page, scenario);
    if (scenario === 'wrong-revision') {
      await expect(page.getByRole('alert')).toContainText('does not match');
      await expect(page.locator('dialog')).toHaveCount(0);
      return;
    }
    if (scenario === 'pull-advisory') {
      await expect(page.locator('.judgment')).toContainText('Ready for review');
      await expect(page.locator('.tag')).toHaveText('Advisory');
    } else
      await expect(page.locator('.judgment')).toContainText(
        scenario === 'stale-head' ? 'Stale evidence' : 'Not verified',
      );
    await button(page, 'Review decision').click();
    const approve = page.getByRole('radio', { name: /Approve/ });
    if (scenario === 'pull-advisory') await expect(approve).toBeEnabled();
    else await expect(approve).toBeDisabled();
    if (scenario === 'failed') {
      await button(page, 'Record decision').click();
      await expect(page.locator('.saved-decision')).toContainText('More evidence needed');
    } else if (scenario !== 'pull-advisory') await expect(button(page, 'Record decision')).toBeDisabled();
  });
}
test('Jira color mode changes at runtime and long values fit a small panel', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, 'long-data', 'contract');
  await page.locator('.configuration').waitFor();
  for (const theme of ['dark', 'light']) {
    await page.evaluate((t) => (document.documentElement.dataset.colorMode = t), theme);
    await expect(page.locator('#root')).toHaveCSS('color-scheme', theme);
    expect(await page.evaluate(() => document.body.scrollWidth)).toBe(390);
  }
  await open(page, 'long-data');
  await page.locator('.path').waitFor();
  expect(await page.evaluate(() => document.body.scrollWidth)).toBe(390);
  await button(page, 'Review decision').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await page.locator('dialog').evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(true);
});

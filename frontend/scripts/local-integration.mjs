// Local only. The page uses the production client path without ?mock.
// Substitute the host module, never the application's client, verifier or verdict.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { openProof, acceptance } from '../../test/support/pull-proof.mjs';

const source = await readFile(new URL('../../test/fixtures/payment-pr/h1.mjs', import.meta.url));
const blob = createHash('sha1')
  .update('blob ' + source.length + '\0')
  .update(source)
  .digest('hex');
const head = '2'.repeat(40),
  tree = '4'.repeat(40),
  repo = { id: 1234 };
const url = 'https://github.com/proof-team/billing/pull/1';
async function fetcher(endpoint) {
  const { pathname, hostname } = new URL(endpoint);
  assert.equal(hostname, 'api.github.com');
  if (pathname.endsWith('/pulls/1'))
    return Response.json({
      number: 1,
      state: 'open',
      base: { sha: '1'.repeat(40), repo },
      head: { sha: head, repo },
    });
  if (pathname.endsWith('/contents/checkout.mjs'))
    return Response.json({
      name: 'checkout.mjs',
      path: 'checkout.mjs',
      type: 'file',
      encoding: 'base64',
      content: source.toString('base64'),
      size: source.length,
      sha: blob,
    });
  if (pathname.endsWith('/git/commits/' + head)) return Response.json({ sha: head, tree: { sha: tree } });
  if (pathname.endsWith('/git/trees/' + tree))
    return Response.json({
      sha: tree,
      truncated: false,
      tree: [{ path: 'checkout.mjs', type: 'blob', mode: '100644', sha: blob }],
    });
  throw Error('Unexpected fixture request');
}

const proof = await openProof({ url, repositoryId: repo.id, fetcher });
proof.setDescription(acceptance('switch'));
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage();
  const failures = [],
    calls = [];
  page.setDefaultTimeout(9500);
  page.on('pageerror', (error) => failures.push(error.message));
  await page.exposeFunction('localInvoke', async (operation, payload) => {
    calls.push(operation);
    assert(
      ['context', 'previewContract', 'approveContract', 'request', 'assessment', 'review'].includes(
        operation,
      ),
    );
    try {
      return { ok: true, data: await proof.domain[operation](payload) };
    } catch (e) {
      return { ok: false, error: { code: e.code } };
    }
  });
  const base = 'http://127.0.0.1:5173/';
  await page.route('**/*', async (route) => {
    const target = route.request().url();
    if (!target.startsWith(base)) {
      failures.push(target);
      return route.abort();
    }
    if (target.includes('@forge_bridge') || target.includes('/@forge/bridge/'))
      return route.fulfill({
        contentType: 'application/javascript',
        body: `
 export const view={theme:{enable:async()=>{document.documentElement.dataset.colorMode='light'}},getContext:async()=>({extension:{issue:{key:'PROOF-1'}}})};
 export const invoke=window.localInvoke;
 export const router={open:async href=>window.lastLink=href}; export default {view,invoke,router};
 `,
      });
    if (target.endsWith('/host-test'))
      return route.fulfill({
        contentType: 'text/html',
        body: '<iframe width="900" height="840" src="/"></iframe>',
      });
    return route.continue();
  });
  await page.goto(base + 'host-test');
  const app = page.frameLocator('iframe');
  await app.locator('.configuration').waitFor();
  assert.equal(await app.getByLabel('Appearance').count(), 0);
  await app.getByText('Link a GitHub pull request').click();
  await app.getByLabel('GitHub pull request URL').fill(url);
  await app.getByLabel('Backlog Jira issue').fill('PROOF-2');
  await app.getByText('Preview Jira scenario').click();
  await app.getByText('Approve this scenario').click();
  await app.getByText('Verify latest PR commit').click();
  await app.locator('.payment').waitFor({ timeout: 35000 });
  const report = app.getByRole('status', { name: 'Review verdict' });
  assert.match(await report.innerText(), /Request changes/);
  await app.getByText('Open PR #1').click();
  await app.locator('body').evaluate(() => (document.documentElement.dataset.colorMode = 'dark'));
  assert.equal(await app.locator('#root').evaluate((el) => getComputedStyle(el).colorScheme), 'dark');
  await app.getByText('Ledger and receipts').click();
  await app.locator('.payment pre').waitFor();
  await app.locator('body').evaluate(() => document.fonts.ready);
  await page.locator('iframe').evaluate((el) => {
    el.height = el.contentDocument.body.scrollHeight;
    el.contentWindow.scrollTo(0, 0);
  });
  await page
    .locator('iframe')
    .screenshot({
      path: fileURLToPath(
        new URL('../../docs/production-integration-v21/screenshots/local-runner.png', import.meta.url),
      ),
    });
  await app.getByText('Review decision', { exact: true }).first().click();
  assert(await app.getByRole('radio', { name: /Approve/ }).isDisabled());
  await app.getByRole('radio', { name: /Request changes/ }).check();
  await app.getByLabel('Review rationale').fill('Local proof fixture only.');
  await app.getByText('Record decision', { exact: true }).click();
  await app.getByText('proof-reviewer', { exact: true }).waitFor();
  assert.equal(await app.locator('body').evaluate(() => window.lastLink), url);
  assert.deepEqual(failures, []);
  console.log('PASS simulated host, local assurance and loopback runner:', calls.join(', '));
} finally {
  await browser.close();
  await proof.close();
}

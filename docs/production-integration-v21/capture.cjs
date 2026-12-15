const { chromium } = require('../../frontend/node_modules/playwright');
const { accessSync } = require('node:fs');
const { join } = require('node:path');
const base = 'http://127.0.0.1:5173/?mock=1&';
const weak = '00000000-0000-4000-8000-000000000001';
const queries = {
  passport: 'view=passport&run=' + weak,
  contract: 'view=contract',
  payment: 'view=passport&scenario=pull-fail',
  history: 'view=history',
  evolution: 'view=evolution&scenario=trial-observed',
  error: 'scenario=unavailable',
  loading: 'view=passport&scenario=running',
  amount: 'view=passport&scenario=pull-amount',
  inconclusive: 'view=evolution&scenario=trial-inconclusive',
};
const root = join(__dirname, 'screenshots');
const cases = [];
for (const key of ['passport', 'contract', 'payment', 'history', 'evolution']) {
  // The approved reference images are versioned with this review.
  accessSync(join(root, 'reference', key + '.png'));
  cases.push([key, 1440, 900, 'dark'], [key, 1440, 900, 'light']);
  for (const width of [600, 900, 390]) cases.push([key, width, 900, 'dark']);
}
cases.push(
  ['passport', 1920, 1080, 'dark'],
  ['passport', 1280, 800, 'dark'],
  ['error', 900, 700, 'light'],
  ['loading', 900, 700, 'dark'],
  ['amount', 1440, 900, 'dark'],
  ['inconclusive', 1440, 900, 'dark'],
);
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const problems = [];
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    page.setDefaultTimeout(7000);
    page.on('pageerror', (e) => problems.push(e.message));
    page.on('response', (r) => {
      if (r.status() >= 400) problems.push(r.url());
    });
    for (const [key, width, height, colorScheme] of cases) {
      const name = key + '-' + width + '-' + colorScheme;
      if (process.argv[2] && !new RegExp(process.argv[2]).test(name)) continue;
      const framed = width === 600 || width === 900;
      await page.setViewportSize({ width: framed ? 1280 : width, height });
      await page.emulateMedia({ colorScheme });
      const url = base + queries[key];
      if (framed) {
        await page.goto(base + 'view=contract');
        await page.setContent(
          '<iframe title="Local issue panel" style="display:block;border:0" width="' +
            width +
            '" height="' +
            height +
            '" src="' +
            url +
            '"></iframe>',
        );
      } else await page.goto(url);
      const p = framed ? page.frameLocator('iframe') : page;
      await p
        .locator(
          {
            contract: '.configuration',
            passport: '.mutation',
            payment: '.payment',
            amount: '.payment',
            history: '.history-table',
            evolution: '.outcomes',
            inconclusive: '.outcomes',
            error: '[role=alert]',
            loading: '.judgment',
          }[key],
        )
        .waitFor();
      if (key === 'contract') await p.getByLabel('Candidate revision').selectOption({ index: 2 });
      if (key === 'history') {
        await p.getByText('Load more').click();
        for (const id of [weak, weak.slice(0, -1) + '4']) await p.getByLabel('Compare run ' + id).check();
        await p.getByText('Compare selected').click();
        await p.locator('.comparison-table').waitFor();
      }
      await p.locator('body').evaluate(async (el) => {
        await el.ownerDocument.fonts.ready;
      });
      const info = await p.locator('body').evaluate((el) => [
        el.ownerDocument.documentElement.scrollWidth,
        el.ownerDocument.documentElement.scrollHeight,
        ...Array.from(el.querySelectorAll('main *,header *'))
          .filter(
            (n) =>
              n.checkVisibility() &&
              n.clientWidth > 0 &&
              n.scrollWidth > n.clientWidth + 3 &&
              !n.matches('select,.sr-only,input'),
          )
          .map((n) => n.tagName + '.' + n.className),
      ]);
      console.log(name, ...info);
      if (info[0] !== width || info.length > 2) problems.push([name, ...info]);
      if (framed)
        await page.locator('iframe').evaluate((n, h) => {
          n.height = h;
          n.contentWindow.scrollTo(0, 0);
        }, info[1]);
      const path = join(root, name + '.png');
      if (framed) await page.locator('iframe').screenshot({ path });
      else await page.screenshot({ path, fullPage: width < 1280 || key === 'history' || key === 'amount' });
      if (key === 'passport' && width === 1440 && colorScheme === 'dark')
        await p.locator('.mutation').screenshot({ path: join(root, 'matrix.png') });
    }
    if (problems.length) {
      console.error(problems);
      process.exitCode = 1;
    }
  } finally {
    await browser.close();
  }
})();

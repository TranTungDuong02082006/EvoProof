// Serve the built bytes exclusively from dist through an intercepted test origin.
const {chromium} = require('../../frontend/node_modules/playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.join(__dirname, '../../frontend/dist');
const sources = fs.readdirSync(path.join(root, 'assets')).filter(name => name.endsWith('.js'));
for (const name of sources) {
  const js = fs.readFileSync(path.join(root, 'assets', name), 'utf8');
  assert.doesNotMatch(js, /sample-reviewer|Sample Jira data|EVO-101|payment-2-25|trial-observed|request-retry|evoproof\.appearance|00000000-0000-4000-8000|workbench-v21/);
}
(async () => {
  const browser = await chromium.launch({channel: 'chrome'});
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      const name = url.pathname.slice(1) || 'index.html';
      if (url.origin !== 'https://panel.invalid' || !(name === 'index.html' || name === 'icon.svg' || /^assets\/[\w.-]+$/.test(name))) {
        errors.push(url.href);
        return route.abort();
      }
      return route.fulfill({path: path.join(root, name), headers: {
        'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; object-src 'none'"
      }});
    });
    await page.goto('https://panel.invalid/?mock=1&view=passport&scenario=pull-fixed');
    await page.getByText('Connect to your work item').waitFor({timeout: 6000});
    assert.equal(await page.getByLabel('Appearance').count(),0);
    assert.equal(await page.locator('dialog').count(),0);
    await page.evaluate(()=>document.fonts.ready);
    assert.deepEqual(errors, []);
    console.log('PASS built assets, context guard, mock exclusion and local CSP smoke',sources.length,'JS chunks');
  } finally { await browser.close(); }
})();

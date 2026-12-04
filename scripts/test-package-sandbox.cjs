const { chromium } = require('playwright');
const { readFile } = require('node:fs/promises');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.resolve(__dirname, '..');

(async () => {
  const [html, runner, react, reactDom] = await Promise.all([
    readFile(path.join(root, 'public/package-runner.html')),
    readFile(path.join(root, 'public/package-runner.js')),
    readFile(path.join(root, 'node_modules/react/umd/react.production.min.js')),
    readFile(
      path.join(root, 'node_modules/react-dom/umd/react-dom.production.min.js'),
    ),
  ]);
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL,
    headless: true,
  });
  try {
    const page = await browser.newPage();
    let probeRequests = 0;
    // Intercept fixtures in Chromium; no test HTTP server or external network.
    await page.route('https://sandbox.orbit.test/**', async (route) => {
      const pathname = new URL(route.request().url()).pathname;
      if (pathname === '/probe') probeRequests++;
      const fixtures = {
        '/': '<!doctype html><div id="desktop">Desktop</div>',
        '/package-runner.html': html,
        '/package-runner.js': runner,
      };
      await route.fulfill({
        status: pathname in fixtures ? 200 : 404,
        body: fixtures[pathname] || '',
        contentType: pathname.endsWith('.js') ? 'text/javascript' : 'text/html',
      });
    });
    // Use the exact SRI-pinned runtime bytes for a deterministic test.
    await page.route('https://cdn.jsdelivr.net/npm/**', (route) =>
      route.fulfill({
        body: route.request().url().includes('react-dom@') ? reactDom : react,
        contentType: 'text/javascript',
        headers: { 'Access-Control-Allow-Origin': '*' },
      }),
    );
    await page.goto('https://sandbox.orbit.test/');
    await page.evaluate(() => {
      localStorage.setItem('session-test', 'private');
      const iframe = document.createElement('iframe');
      iframe.setAttribute('sandbox', 'allow-scripts');
      iframe.name = `
        let parentBlocked = false, storageBlocked = false, networkBlocked = false, cookiesBlocked = false;
        try { parent.document.getElementById('desktop').textContent = 'compromised'; } catch { parentBlocked = true; }
        try { localStorage.getItem('session-test'); } catch { storageBlocked = true; }
        try { document.cookie; } catch { cookiesBlocked = true; }
        try { await fetch('/probe', { credentials: 'include' }); } catch { networkBlocked = true; }
        function App() { return React.createElement('p', null, 'app rendered; parent blocked: '+parentBlocked+'; storage blocked: '+storageBlocked+'; network blocked: '+networkBlocked+'; cookies blocked: '+cookiesBlocked); }
      `;
      iframe.src = '/package-runner.html';
      document.body.append(iframe);
    });
    await page
      .frameLocator('iframe')
      .getByText(
        'app rendered; parent blocked: true; storage blocked: true; network blocked: true; cookies blocked: true',
      )
      .waitFor({ timeout: 15000 });
    assert.equal(await page.locator('#desktop').textContent(), 'Desktop');
    const sandboxFrame = page
      .frames()
      .find((frame) => frame.url().includes('package-runner.html'));
    assert.equal(await sandboxFrame.evaluate(() => window.name), '');
    assert.equal(probeRequests, 0);
    console.log(
      'PASS: app renders; parent DOM, storage, cookies and network access are blocked',
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

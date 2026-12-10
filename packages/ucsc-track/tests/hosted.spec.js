import { expect, test } from '@playwright/test';
import { activeTrackConfig, localBrowserUrl } from '../../../integrations/ucsc/browser-url.mjs';

test.skip(process.env.LORAX_UCSC_HOSTED !== '1', 'Requires the patched UCSC browser and public GCP viewer.');

async function loadedViewer(page, position) {
  const config = await activeTrackConfig();
  await page.goto(localBrowserUrl(config, position).href, { waitUntil: 'domcontentloaded' });
  const viewer = page.frameLocator('#lorax-track-frame');
  await expect.poll(() => viewer.locator('body').evaluate(() => {
    const state = window.loraxTrack?.getState();
    return Boolean(state?.connected && state.loaded && !state.treeLoading && state.nodeCount > 0);
  }), { timeout: 120_000 }).toBe(true);
  return viewer;
}

test('the native UCSC bridge loads the public viewer and rejects messages from the host origin', async ({ page }) => {
  const localLoraxRequests = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.origin === 'http://127.0.0.1:8000' && /^\/(lorax\/|lorax-api\/|lorax-dataset.json)/.test(url.pathname)) {
      localLoraxRequests.push(url.href);
    }
  });
  await loadedViewer(page, 'chr20:30000001-30020000');
  await expect(page.locator('#lorax-track-frame')).toHaveAttribute('src', /^https:\/\/api\.lorax\.in\/lorax\/index.html/);
  const initial = await page.evaluate(() => window.loraxUcsc.getState());
  await page.evaluate(({ revision, locus }) => {
    const frame = document.getElementById('lorax-track-frame');
    window.dispatchEvent(new MessageEvent('message', {
      origin: window.location.origin,
      source: frame.contentWindow,
      data: { channel: 'lorax-ucsc', version: 1, type: 'navigate', revision, locus: { ...locus, start: locus.start + 1000 } },
    }));
  }, initial);
  expect(await page.evaluate(() => window.loraxUcsc.getState().locus)).toEqual(initial.locus);
  expect(localLoraxRequests).toEqual([]);
  await page.screenshot({ path: test.info().outputPath('hosted-inline.png') });
});

test('a remotely embedded viewer works when persistent storage and session cookies are blocked', async ({ page }) => {
  await page.addInitScript(() => {
    if (window.location.origin !== 'https://api.lorax.in') return;
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() { throw new DOMException('Storage blocked for this test', 'SecurityError'); },
    });
  });
  await page.route('https://api.lorax.in/init-session', async route => {
    const headers = { ...route.request().headers() };
    delete headers.cookie;
    // Node fetch does not populate Playwright's shared browser cookie jar.
    const response = await fetch(route.request().url(), {
      method: route.request().method(),
      headers,
      body: route.request().postDataBuffer(),
    });
    const responseHeaders = Object.fromEntries(response.headers);
    delete responseHeaders['set-cookie'];
    await route.fulfill({
      status: response.status,
      headers: responseHeaders,
      body: Buffer.from(await response.arrayBuffer()),
    });
  });
  const viewer = await loadedViewer(page, 'chr20:30000001-30020000');
  const state = await viewer.locator('body').evaluate(() => window.loraxTrack.getState());
  expect(state.filename).toBe('1kg_chr20.trees.tsz');
  expect(state.nodeCount).toBeGreaterThan(0);
  expect((await page.context().cookies('https://api.lorax.in')).filter(cookie => cookie.name === 'lorax_sid')).toEqual([]);
});

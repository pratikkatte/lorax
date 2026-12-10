import { expect, test } from '@playwright/test';
import { activeDataset, localBrowserUrl } from '../../../integrations/ucsc/browser-url.mjs';

test('the Track Hubs menu lets a user add Lorax through Connected Hubs', async ({ page }) => {
  const dataset = await activeDataset();
  test.skip(!dataset.hubTrack, 'This dataset uses the local checkbox.');
  const url = localBrowserUrl(dataset);
  const hubUrl = url.searchParams.get('hubUrl');
  url.searchParams.delete('hubUrl');
  url.searchParams.delete(dataset.hubTrack);
  await page.goto(url.href);
  await page.getByRole('button', { name: 'My Data', exact: true }).hover();
  await page.locator('#trackHubsMenuLink').click();
  await page.locator('a[href="#unlistedHubs"]').click({ timeout: 15000 });
  await page.locator('#hubUrl').fill(hubUrl);
  await page.getByRole('button', { name: 'Add Hub', exact: true }).click();
  await expect(page.getByText('Connected Hub:', { exact: true })).toBeVisible();
  await page.locator(`a[href^="../cgi-bin/hgTracks?db=${dataset.assembly}&"][href$="position=lastDbPos"]`).click();
  await expect.poll(() => page.frameLocator('#lorax-track-frame').locator('body').evaluate(() =>
    window.loraxTrack?.getState()?.treeCount || 0)).toBeGreaterThan(0);
});

test('a fresh cart stays inactive until the user connects the hub, and disconnecting closes Lorax', async ({ page }) => {
  const dataset = await activeDataset();
  test.skip(!dataset.hubTrack, 'This dataset uses the local checkbox.');
  const activation = localBrowserUrl(dataset);
  const plain = new URL(activation);
  plain.searchParams.delete('hubUrl');
  plain.searchParams.delete(dataset.hubTrack);
  const backendRequests = [];
  page.on('request', request => {
    if (request.url().startsWith(new URL(dataset.apiBase ?? '/api', 'http://127.0.0.1:8000').href.replace(/\/$/, '') + '/')) backendRequests.push(request.url());
  });
  await page.goto(plain.href);
  await expect.poll(() => page.evaluate(() => window.loraxUcsc?.getState?.().enabled)).toBe(false);
  await expect(page.locator('#lorax-track-frame')).toHaveCount(0);
  expect(backendRequests).toHaveLength(0);

  // Connecting via My Hubs supplies the hub, without an explicit per-track
  // visibility override. The dense default in hub.txt must activate the viewer.
  activation.searchParams.delete('hideTracks');
  activation.searchParams.delete(dataset.hubTrack);
  await page.goto(activation.href);
  const nativeTrack = page.locator(`#imgTbl tr[id^="tr_hub_"][id$="_${dataset.hubTrack}"]`);
  await expect(nativeTrack).toBeVisible();
  await expect(nativeTrack.locator('+ #lorax-track-row iframe')).toHaveCount(1);
  await expect.poll(() => page.frameLocator('#lorax-track-frame').locator('body').evaluate(() =>
    window.loraxTrack?.getState()?.treeCount || 0)).toBeGreaterThan(0);

  page.once('dialog', dialog => dialog.accept());
  await page.locator('button[id$="_disconn"], input[id$="_disconn"]').first().click();
  await expect(nativeTrack).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.loraxUcsc?.getState?.().enabled)).toBe(false);
  await expect(page.locator('#lorax-track-frame')).toHaveCount(0);
  await expect(page.locator('#tr_knownGene')).toBeVisible();
});

import { expect, test } from '@playwright/test';
import { activeTrackConfig, localBrowserUrl } from '../../../integrations/ucsc/browser-url.mjs';

test.describe.configure({ mode: 'parallel' });

let config;
test.beforeAll(async () => { config = await activeTrackConfig(); });
test.beforeEach(() => { test.skip(!config.chromosomes, 'This preset loads a single chromosome.'); });

async function expectTrees(page, chrom) {
  const expected = config.chromosomes[chrom].file;
  await expect.poll(async () => {
    const frame = await page.locator('#lorax-track-frame').elementHandle();
    const viewer = await frame?.contentFrame();
    if (!viewer) return null;
    return viewer.evaluate(() => {
      const state = window.loraxTrack?.getState();
      if (state?.error) return state.error;
      if (state?.connected && state.loaded && !state.treeLoading && state.treeCount > 0 && state.nodeCount > 0) {
        return [state.filename, state.hostLocus.chrom, state.locus?.chrom];
      }
      return null;
    });
  }, { timeout: 120_000 }).toEqual([expected, chrom, chrom]);
  await expect(page.locator('#lorax-track-frame')).toHaveCount(1);
}

for (let number = 1; number <= 22; number++) {
  const chrom = `chr${number}`;
  test(`hosted trees render for ${chrom}`, async ({ page }) => {
    test.setTimeout(200_000);
    const url = localBrowserUrl(config, `${chrom}:30000001-30020000`);
    url.searchParams.set('pix', '1200');
    await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 90_000 });
    await expectTrees(page, chrom);
  });
}

test('changing chromosomes in the UCSC position box replaces the active file', async ({ page }) => {
  test.setTimeout(300_000);
  await page.goto(localBrowserUrl(config, 'chr20:30000001-30020000').href);
  await expectTrees(page, 'chr20');
  const position = page.locator('#positionInput');
  await position.fill('chr1:30000001-30020000');
  await position.press('Enter');
  await expectTrees(page, 'chr1');
});

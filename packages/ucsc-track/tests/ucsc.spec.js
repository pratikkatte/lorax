import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { parsePosition, formatPosition, validateDataset } from '../src/protocol.js';

const dataset = validateDataset(JSON.parse(readFileSync(new URL('../../../integrations/ucsc/dataset.json', import.meta.url))));
const initial = parsePosition(dataset.initialPosition, dataset.assembly);
const span = initial.end - initial.start;
const alternate = { ...initial, start: initial.start + Math.floor(span / 4), end: initial.end - Math.floor(span / 4) };
function entry(locus = initial) {
  return '/cgi-bin/hgTracks?' + new URLSearchParams({ db: locus.assembly, position: formatPosition(locus), hideTracks: '1', knownGene: 'pack', ruler: 'dense' });
}
const compose = fileURLToPath(new URL('../../../integrations/ucsc/compose.yaml', import.meta.url));

async function viewer(page) {
  await expect(page.locator('#lorax-track-frame')).toHaveCount(1);
  const frame = await page.locator('#lorax-track-frame').contentFrame();
  await expect.poll(() => frame.locator('canvas').count()).toBeGreaterThan(0);
  return page.frames().find(f => f.url().includes('/lorax/index.html'));
}

async function synced(page, frame) {
  await expect.poll(async () => {
    const host = await page.evaluate(() => window.loraxUcsc?.getState());
    const track = await frame.evaluate(() => window.loraxTrack?.getState());
    return Boolean(host && track && !host.busy && track.loaded && !track.treeLoading && track.treeCount > 0 && track.nodeCount > 0
      && host.locus?.start === track.locus?.start && host.locus?.end === track.locus?.end);
  }).toBe(true);
}

test.beforeEach(async ({ page }) => {
  await page.goto(entry());
  const frame = await viewer(page);
  await synced(page, frame);
});

test('renders real genealogies, aligns interval boundaries, and survives resize', async ({ page }) => {
  let frame = await viewer(page);
  await expect(page.locator('#tr_knownGene')).toBeVisible();
  await expect.poll(() => frame.evaluate(() => window.loraxTrack.getState().treeCount)).toBeGreaterThan(1);
  await expect(page.locator('#lorax-track-row')).toContainText(dataset.label);
  if (dataset.id === '1kg-hg19-chr20') {
    const state = await frame.evaluate(() => window.loraxTrack.getState());
    expect(state.datasetId).toBe(dataset.id);
    expect(state.sampleCount).toBe(5008);
    expect(state.totalTreeCount).toBe(549517);
  }
  for (const width of [1440, 1100]) {
    await page.setViewportSize({ width, height: 1000 });
    if (width === 1100) {
      await Promise.all([
        page.waitForNavigation({ waitUntil: 'domcontentloaded' }),
        page.locator('[name="hgt.setWidth"]').click(),
      ]);
      frame = await viewer(page);
    }
    await synced(page, frame);
    const host = await page.evaluate(() => window.loraxUcsc.getState());
    expect(host.geometry.width).toBeLessThanOrEqual(width);
    const track = await frame.evaluate(() => window.loraxTrack.getState());
    const boundary = track.intervalBoundaries.find(p => p + dataset.offset > host.locus.start && p + dataset.offset < host.locus.end);
    expect(boundary).toBeDefined();
    const projected = await frame.evaluate(p => window.loraxTrack.projectPosition(p), boundary);
    const expected = host.geometry.left + (boundary + dataset.offset - host.locus.start) / (host.locus.end - host.locus.start) * host.geometry.dataWidth;
    expect(Math.abs(projected - expected)).toBeLessThanOrEqual(1);
  }
  await page.screenshot({ path: fileURLToPath(new URL(`../../../integrations/ucsc/artifacts/lorax-ucsc-${dataset.id}.png`, import.meta.url)) });
});

test('UCSC coordinate entry, zoom button, and small buffered pan update Lorax', async ({ page }) => {
  const input = page.locator('#positionInput');
  await input.fill(formatPosition(alternate));
  await input.press('Enter');
  const currentFrame = await viewer(page);
  await synced(page, currentFrame);
  expect(await page.evaluate(() => window.loraxUcsc.getState().locus.start)).toBe(alternate.start);
  await page.locator('[name="hgt.out1"]').first().click();
  const zoomedFrame = await viewer(page);
  await synced(page, zoomedFrame);
  const before = await page.evaluate(() => window.loraxUcsc.getState().locus);
  const portal = await page.locator('#td_data_knownGene .dataImg.scroller').boundingBox();
  await page.mouse.move(portal.x + portal.width / 2, portal.y + Math.min(portal.height / 2, 15));
  await page.mouse.down();
  await page.mouse.move(portal.x + portal.width / 2 + 40, portal.y + Math.min(portal.height / 2, 15), { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.loraxUcsc.getState().locus.start)).not.toBe(before.start);
  await synced(page, zoomedFrame);
});

test('Lorax genomic gestures navigate UCSC; tree-time gestures stay local', async ({ page }) => {
  const frame = await viewer(page);
  let navigationCount = 0;
  page.on('request', request => { if (request.url().includes('/hgTracks?') && request.url().includes('hgt.trackImgOnly')) navigationCount++; });
  const box = await page.locator('#lorax-track-frame').boundingBox();
  await page.mouse.move(box.x + box.width * 0.6, box.y + 180);
  const before = await page.evaluate(() => window.loraxUcsc.getState().locus);
  await page.mouse.wheel(90, 0);
  await expect.poll(() => page.evaluate(() => window.loraxUcsc.getState().locus.start)).not.toBe(before.start);
  await synced(page, frame);
  expect(navigationCount).toBe(1);
  const panned = await page.evaluate(() => window.loraxUcsc.getState().locus);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');
  await expect.poll(() => page.evaluate(() => { const l = window.loraxUcsc.getState().locus; return l.end - l.start; })).toBeLessThan(panned.end - panned.start);
  await synced(page, frame);
  const count = navigationCount;
  const yBefore = await frame.evaluate(() => window.loraxTrack.getState().viewState.zoom[1]);
  await page.mouse.wheel(0, -70);
  await expect.poll(() => frame.evaluate(() => window.loraxTrack.getState().viewState.zoom[1])).not.toBe(yBefore);
  await page.waitForTimeout(700);
  expect(navigationCount).toBe(count);
  const timeBefore = await frame.evaluate(() => window.loraxTrack.getState().viewState.target[1]);
  await page.mouse.move(box.x + 70, box.y + 180);
  await page.mouse.wheel(0, 60);
  await expect.poll(() => frame.evaluate(() => window.loraxTrack.getState().viewState.target[1])).not.toBe(timeBefore);
  await page.waitForTimeout(700);
  expect(navigationCount).toBe(count);
});

test('UCSC ruler drag selection zooms the embedded viewer', async ({ page }) => {
  const frame = await viewer(page);
  const before = await page.evaluate(() => window.loraxUcsc.getState().locus);
  const ruler = await page.locator('#td_data_ruler .sliceDiv').first().boundingBox();
  await page.mouse.move(ruler.x + ruler.width * 0.3, ruler.y + 10);
  await page.mouse.down();
  await page.mouse.move(ruler.x + ruler.width * 0.6, ruler.y + 10, { steps: 12 });
  await page.mouse.up();
  await page.getByRole('button', { name: 'Zoom In', exact: true }).click();
  await expect.poll(() => page.evaluate(() => { const l = window.loraxUcsc.getState().locus; return l.end - l.start; })).toBeLessThan(before.end - before.start);
  await synced(page, frame);
});

test('hide/show, reload, and browser history preserve one working row', async ({ page }) => {
  await page.locator('#lorax-track-toggle').uncheck();
  await expect(page.locator('#lorax-track-frame')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('#lorax-track-toggle')).not.toBeChecked();
  await page.locator('#lorax-track-toggle').check();
  await synced(page, await viewer(page));
  await page.goto(entry(alternate));
  await synced(page, await viewer(page));
  await page.goBack();
  await synced(page, await viewer(page));
  await page.goForward();
  await synced(page, await viewer(page));
  await expect(page.locator('#lorax-track-row')).toHaveCount(1);
});

test('unsupported chromosomes show a placeholder and recover', async ({ page }) => {
  const other = { ...initial, chrom: dataset.chrom === 'chr20' ? 'chr2' : 'chr20', start: 1000000, end: 1020000 };
  await page.goto(entry(other));
  await expect(page.frameLocator('#lorax-track-frame').getByRole('status')).toContainText(`This Lorax dataset covers ${dataset.assembly} ${dataset.chrom}`);
  await expect(page.locator('#tr_knownGene')).toBeVisible();
  await page.goto(entry());
  await synced(page, await viewer(page));
});

test('backend disconnection leaves UCSC usable and the track reconnects', async ({ page }) => {
  const frame = await viewer(page);
  try {
    execFileSync('docker', ['compose', '-f', compose, 'stop', 'lorax'], { stdio: 'pipe' });
    await expect(frame.getByRole('status')).toContainText('Connecting to Lorax');
    await expect(page.locator('#tr_knownGene')).toBeVisible();
  } finally {
    execFileSync('docker', ['compose', '-f', compose, 'start', 'lorax'], { stdio: 'pipe' });
  }
  await synced(page, frame);
});

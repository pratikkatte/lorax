import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parsePosition, formatPosition } from '../src/protocol.js';
import { activeDataset, activeTrackConfig, localBrowserUrl } from '../../../integrations/ucsc/browser-url.mjs';

let dataset, initial, alternate;
test.beforeAll(async () => {
  dataset = await activeDataset();
  initial = parsePosition(dataset.initialPosition, dataset.assembly);
  const shift = Math.floor((initial.end - initial.start) / 4);
  alternate = { ...initial, start: initial.start + shift, end: initial.end - shift };
});
function entry(locus = initial) {
  return localBrowserUrl(dataset, formatPosition(locus)).href;
}
const compose = fileURLToPath(new URL('../../../integrations/ucsc/compose.yaml', import.meta.url));

async function showTrack(page, visible) {
  if (dataset.hubTrack) {
    const select = page.locator(`select[name^="hub_"][name$="_${dataset.hubTrack}"]`).last();
    await select.selectOption(visible ? 'dense' : 'hide');
    // The native track controls submit the cart using the page's Refresh button.
    await page.getByRole('button', { name: 'Refresh', exact: true }).first().click();
  } else {
    await page.locator('#lorax-track-toggle').setChecked(visible);
  }
  await expect(page.locator('#lorax-track-frame')).toHaveCount(visible ? 1 : 0);
}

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

function countNavigation(page) {
  let count = 0;
  page.on('request', request => {
    if (request.url().includes('/hgTracks?') && request.url().includes('hgt.trackImgOnly')) count++;
  });
  return () => count;
}

async function hoverTarget(page, frame, kind) {
  const box = await page.locator('#lorax-track-frame').boundingBox();
  const targets = await frame.evaluate(() => window.loraxTrack.getInteractionTargets());
  const candidates = kind === 'edge' ? targets.edges.filter(edge => edge.matchingTrees > 1).sort((a, b) => a.y - b.y) : targets.tips;
  expect(candidates.length).toBeGreaterThan(0);
  for (const target of candidates.slice(0, 30)) {
    await page.mouse.move(box.x + target.x, box.y + target.y);
    try {
      await expect(frame.getByRole('tooltip')).toContainText(kind === 'edge' ? 'Parent' : 'Sample tip', { timeout: 700 });
      if (kind === 'edge' && !(await frame.evaluate(() => window.loraxTrack.getState().interactions.matchingEdgeCount))) continue;
      return target;
    } catch { /* Try another actual rendered target if a nearby edge won picking. */ }
  }
  throw new Error(`Could not pick a visible ${kind}`);
}

test('metadata colors match the legend; controls preserve navigation and survive reload', async ({ page }) => {
  let frame = await viewer(page);
  const navigations = countNavigation(page);
  await expect.poll(() => frame.evaluate(() => window.loraxTrack.getState().interactions.colorsReady)).toBe(true);
  await expect(frame.getByRole('combobox', { name: 'Color by' })).toHaveValue(dataset.defaultColorBy || 'population');
  if (dataset.id !== '1kg-hg19-chr20') return;
  const state = await frame.evaluate(() => window.loraxTrack.getState());
  const targets = await frame.evaluate(() => window.loraxTrack.getInteractionTargets());
  expect(Object.keys(state.interactions.colors)).toContain('CHB');
  expect(new Set(targets.tips.map(tip => tip.color.join(','))).size).toBeGreaterThan(1);
  // Lorax applies its standard alpha=200 to tips; the palette stores alpha=255.
  for (const tip of targets.tips) {
    expect(Object.values(state.interactions.colors).map(color => color.slice(0, 3))).toContainEqual(tip.color.slice(0, 3));
    expect(tip.color[3]).toBe(200);
  }
  await frame.getByRole('button', { name: 'Legend', exact: true }).click();
  await expect(frame.getByRole('dialog')).toContainText('CHB');
  for (const [value, color] of Object.entries(state.interactions.colors)) {
    await expect(frame.locator('.color-legend li').filter({ hasText: new RegExp(`^${value}$`) }).locator('.color-swatch'))
      .toHaveAttribute('data-color', color.join(','));
  }
  const before = await frame.evaluate(() => window.loraxTrack.getState().viewState);
  const dialogBox = await frame.getByRole('dialog').boundingBox();
  await page.mouse.move(dialogBox.x + 50, dialogBox.y + 80);
  await page.mouse.wheel(0, 200);
  await expect.poll(() => frame.evaluate(() => window.loraxTrack.getState().viewState)).toEqual(before);
  await frame.getByRole('button', { name: 'Close popover' }).press('Escape');
  await expect(frame.getByRole('dialog')).toHaveCount(0);
  await frame.getByRole('combobox', { name: 'Color by' }).selectOption('super_population');
  await expect.poll(() => frame.evaluate(() => Object.keys(window.loraxTrack.getState().interactions.colors))).toContain('EAS');
  await frame.getByRole('checkbox', { name: 'Highlight descendants' }).uncheck();
  expect(navigations()).toBe(0);
  await page.reload();
  frame = await viewer(page);
  await synced(page, frame);
  await expect(frame.getByRole('combobox', { name: 'Color by' })).toHaveValue('super_population');
  await expect(frame.getByRole('checkbox', { name: 'Highlight descendants' })).not.toBeChecked();
  await showTrack(page, false);
  await showTrack(page, true);
  frame = await viewer(page);
  await synced(page, frame);
  await expect(frame.getByRole('combobox', { name: 'Color by' })).toHaveValue('super_population');
  await expect(frame.getByRole('checkbox', { name: 'Highlight descendants' })).not.toBeChecked();
  await expect(page.locator('#lorax-track-frame')).toHaveCount(1);
});

test('edge and leaf picking show details and descendants without background navigation', async ({ page }) => {
  const frame = await viewer(page);
  const navigations = countNavigation(page);
  await hoverTarget(page, frame, 'edge');
  await expect.poll(() => frame.evaluate(() => window.loraxTrack.getState().interactions.descendantEdgeCount)).toBeGreaterThan(0);
  await expect.poll(() => frame.evaluate(() => window.loraxTrack.getState().interactions.descendantTipCount)).toBeGreaterThan(0);
  await expect.poll(() => frame.evaluate(() => window.loraxTrack.getState().interactions.matchingEdgeCount)).toBeGreaterThan(0);
  await page.mouse.down(); await page.mouse.up();
  await expect(frame.getByRole('dialog')).toContainText('Tree / edge details');
  await expect(frame.getByRole('dialog')).toContainText('chr20:');
  await frame.getByRole('button', { name: 'Close popover' }).click();
  await expect.poll(() => frame.evaluate(() => window.loraxTrack.getState().interactions.pinnedEdge)).not.toBeNull();
  await expect.poll(() => frame.evaluate(() => window.loraxTrack.getState().interactions.descendantTipCount)).toBeGreaterThan(0);
  await frame.getByRole('button', { name: 'Clear selection' }).click();
  await expect.poll(() => frame.evaluate(() => window.loraxTrack.getState().interactions.descendantEdgeCount)).toBe(0);
  await hoverTarget(page, frame, 'tip');
  await expect(frame.getByRole('tooltip')).toContainText('Population');
  await page.mouse.down(); await page.mouse.up();
  await expect(frame.getByRole('dialog')).toContainText('Sample details');
  await expect(frame.getByRole('dialog')).toContainText('Individual');
  await expect(frame.getByRole('dialog')).toContainText('Population');
  await expect(frame.getByRole('dialog')).toContainText('unknown');
  expect(navigations()).toBe(0);
  await page.screenshot({ path: fileURLToPath(new URL('../../../integrations/ucsc/artifacts/lorax-ucsc-interactions-details.png', import.meta.url)) });
});

test('blue tree background clicks navigate exactly once and preserve tree-time controls', async ({ page }) => {
  const frame = await viewer(page);
  const navigations = countNavigation(page);
  const before = await frame.evaluate(() => window.loraxTrack.getState().viewState);
  const targets = await frame.evaluate(() => window.loraxTrack.getInteractionTargets());
  const box = await page.locator('#lorax-track-frame').boundingBox();
  const polygon = targets.polygons.find(p => p.vertices[0].x > 300 && p.vertices[3].x < box.width - 50);
  expect(polygon).toBeDefined();
  const x = (polygon.vertices[0].x + polygon.vertices[3].x) / 2;
  const y = polygon.vertices[0].y + 5;
  await page.mouse.click(box.x + x, box.y + y);
  await expect.poll(navigations).toBe(1);
  await synced(page, frame);
  const state = await frame.evaluate(() => window.loraxTrack.getState());
  expect(state.locus.start).toBe(polygon.interval[0] + dataset.offset);
  expect(state.locus.end).toBe(polygon.interval[1] + dataset.offset);
  expect(state.viewState.target[1]).toBeCloseTo(before.target[1], 5);
  expect(state.viewState.zoom[1]).toBeCloseTo(before.zoom[1], 5);
  expect(navigations()).toBe(1);
  await page.screenshot({ path: fileURLToPath(new URL('../../../integrations/ucsc/artifacts/lorax-ucsc-interactions-tree-zoom.png', import.meta.url)) });
});

test('controls and popovers remain accessible when the browser clips a wide UCSC image', async ({ page }) => {
  const frame = await viewer(page);
  await page.setViewportSize({ width: 520, height: 1000 });
  const toolbar = frame.getByRole('toolbar');
  await expect.poll(async () => {
    const bounds = await toolbar.boundingBox();
    return bounds.x + bounds.width;
  }).toBeLessThanOrEqual(520);
  await expect.poll(() => frame.evaluate(() => window.loraxTrack.getState().interactions.colorsReady)).toBe(true);
  await frame.getByRole('button', { name: 'Legend', exact: true }).click();
  const popover = await frame.getByRole('dialog').boundingBox();
  expect(popover.x + popover.width).toBeLessThanOrEqual(520);
  await frame.getByRole('button', { name: 'Close popover' }).press('Escape');
  await expect(frame.getByRole('dialog')).toHaveCount(0);
  await synced(page, frame);
});

test('renders real genealogies, aligns interval boundaries, and survives resize', async ({ page }) => {
  let frame = await viewer(page);
  await expect(page.locator('#tr_knownGene')).toBeVisible();
  await expect.poll(() => frame.evaluate(() => window.loraxTrack.getState().treeCount)).toBeGreaterThan(1);
  await expect(page.locator('#lorax-track-row')).toContainText(dataset.label);
  if (dataset.id === '1kg-hg19-chr20') {
    const state = await frame.evaluate(() => window.loraxTrack.getState());
    if (process.env.LORAX_EXPECT_CSR) expect(state.artifactFormat).toBe('lorax-csr-v4');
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
    await expect.poll(() => frame.evaluate(() => window.loraxTrack.getState().interactions.colorsReady)).toBe(true);
    await frame.getByRole('button', { name: 'Legend', exact: true }).click();
    const frameBounds = await page.locator('#lorax-track-frame').boundingBox();
    const popoverBounds = await frame.getByRole('dialog').boundingBox();
    expect(frameBounds.height).toBe(360);
    expect(popoverBounds.x).toBeGreaterThanOrEqual(frameBounds.x);
    expect(popoverBounds.x + popoverBounds.width).toBeLessThanOrEqual(Math.min(width, frameBounds.x + frameBounds.width));
    expect(popoverBounds.y + popoverBounds.height).toBeLessThanOrEqual(frameBounds.y + frameBounds.height);
    const host = await page.evaluate(() => window.loraxUcsc.getState());
    expect(host.geometry.width).toBeLessThanOrEqual(width);
    const track = await frame.evaluate(() => window.loraxTrack.getState());
    const boundary = track.intervalBoundaries.find(p => p + dataset.offset > host.locus.start && p + dataset.offset < host.locus.end);
    expect(boundary).toBeDefined();
    const projected = await frame.evaluate(p => window.loraxTrack.projectPosition(p), boundary);
    const expected = host.geometry.left + (boundary + dataset.offset - host.locus.start) / (host.locus.end - host.locus.start) * host.geometry.dataWidth;
    expect(Math.abs(projected - expected)).toBeLessThanOrEqual(1);
    await frame.getByRole('button', { name: 'Close popover' }).click();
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
  test.slow(Boolean(dataset.hubTrack), 'Native visibility changes require full hgTracks refreshes.');
  await showTrack(page, false);
  await page.reload();
  await expect(page.locator('#imgTbl')).toBeVisible();
  await expect(page.locator('#lorax-track-frame')).toHaveCount(0);
  await showTrack(page, true);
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
  const other = { ...initial, chrom: 'chrX', start: 1000000, end: 1020000 };
  await page.goto(entry(other));
  const message = (await activeTrackConfig()).chromosomes ? 'no dataset for chrX' : `This Lorax dataset covers ${dataset.assembly} ${dataset.chrom}`;
  await expect(page.frameLocator('#lorax-track-frame').getByRole('status')).toContainText(message);
  await expect(page.locator('#tr_knownGene')).toBeVisible();
  await page.goto(entry());
  await synced(page, await viewer(page));
});

test('backend disconnection leaves UCSC usable and the track reconnects', async ({ page }) => {
  test.skip(!dataset.filePath, 'Only the local backend can be stopped by this test.');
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

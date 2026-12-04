import { writeFile } from 'node:fs/promises';
import { activeDataset, localBrowserUrl } from './browser-url.mjs';

const dataset = await activeDataset();
const location = localBrowserUrl(dataset);
const health = await fetch(new URL(`${dataset.apiBase ?? '/api'}/health`, location), { signal: AbortSignal.timeout(15000) });
if (!health.ok || !(await health.json()).ok) throw new Error('The configured Lorax backend is unavailable.');
location.searchParams.set('pix', '1280');
const url = location.href;
const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
const html = await response.text();
if (!response.ok || !html.includes("id='imgTbl'") && !html.includes('id="imgTbl"')) {
  throw new Error('UCSC did not render its track table. Check container logs and connectivity to UCSC annotation servers.');
}
if (!html.includes('/lorax/ucsc-bridge.js')) throw new Error('The Lorax bootstrap was not inserted into hgTracks HTML.');
if (dataset.hubTrack && !new RegExp(`id=['"]tr_hub_\\d+_${dataset.hubTrack}['"]`).test(html)) {
  throw new Error('UCSC did not render the Lorax hub track. Check the hub URL and track visibility.');
}
const version = /["']?cgiVersion["']?\s*:\s*["']([^"']+)/.exec(html)?.[1] || 'unparsed';
await writeFile(new URL('./artifacts/last-launch.json', import.meta.url), JSON.stringify({ checkedAt: new Date().toISOString(), cgiVersion: version, url }, null, 2) + '\n');
console.log(`UCSC HTML and Lorax bootstrap ready (CGI ${version}).`);
console.log(`Ready: ${url}`);

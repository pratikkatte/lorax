import { readFile, writeFile } from 'node:fs/promises';

const dataset = JSON.parse(await readFile(new URL('./dataset.json', import.meta.url), 'utf8'));
const location = new URL('http://127.0.0.1:8000/cgi-bin/hgTracks');
location.search = new URLSearchParams({ db: dataset.assembly, position: dataset.initialPosition, hideTracks: '1', knownGene: 'pack', ruler: 'dense', pix: '1280' });
const url = location.href;
const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
const html = await response.text();
if (!response.ok || !html.includes("id='imgTbl'") && !html.includes('id="imgTbl"')) {
  throw new Error('UCSC did not render its track table. Check container logs and connectivity to UCSC annotation servers.');
}
if (!html.includes('/lorax/ucsc-bridge.js')) throw new Error('The Lorax bootstrap was not inserted into hgTracks HTML.');
const version = /["']?cgiVersion["']?\s*:\s*["']([^"']+)/.exec(html)?.[1] || 'unparsed';
await writeFile(new URL('./artifacts/last-launch.json', import.meta.url), JSON.stringify({ checkedAt: new Date().toISOString(), cgiVersion: version, url }, null, 2) + '\n');
console.log(`UCSC HTML and Lorax bootstrap ready (CGI ${version}).`);
console.log(`Ready: ${url}`);

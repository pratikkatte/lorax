import { datasetForChrom, parsePosition, validateTrackConfig } from '../../packages/ucsc-track/src/protocol.js';

export async function activeTrackConfig() {
  const response = await fetch(process.env.LORAX_UCSC_HOSTED === '1' ? 'https://api.lorax.in/lorax/datasets/1kg-hg19.json' : 'http://127.0.0.1:8000/lorax-dataset.json', { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`Cannot read the UCSC dataset configuration (HTTP ${response.status}).`);
  return validateTrackConfig(await response.json());
}

export async function activeDataset() {
  const config = await activeTrackConfig();
  return datasetForChrom(config, parsePosition(config.initialPosition, config.assembly)?.chrom);
}

// hgTracks fetches hubUrl from inside the UCSC container, where Apache uses port 80.
export function localBrowserUrl(dataset, position = dataset.initialPosition) {
  const url = new URL('http://127.0.0.1:8000/cgi-bin/hgTracks');
  url.search = new URLSearchParams({ db: dataset.assembly, position, hideTracks: '1', knownGene: 'pack', ruler: 'dense' });
  if (dataset.hubTrack) {
    url.searchParams.set('hubUrl', process.env.LORAX_UCSC_HOSTED === '1' ? 'https://api.lorax.in/lorax/hub/hub.txt' : 'http://127.0.0.1/lorax/hub/hub.txt');
    url.searchParams.set(dataset.hubTrack, 'dense');
  }
  return url;
}

export const CHANNEL = 'lorax-ucsc';
export const VERSION = 1;
export const SETTLE_MS = 200;

export function message(type, payload = {}) {
  return { ...payload, channel: CHANNEL, version: VERSION, type };
}

export function isMessage(data, type) {
  return data?.channel === CHANNEL && data.version === VERSION && data.type === type;
}

export function validLocus(locus) {
  return typeof locus?.assembly === 'string' && typeof locus.chrom === 'string'
    && Number.isSafeInteger(locus.start) && Number.isSafeInteger(locus.end)
    && locus.start >= 0 && locus.end > locus.start;
}

export function parsePosition(position, assembly) {
  const match = /^([^:]+):([\d,]+)-([\d,]+)$/.exec(String(position).trim());
  if (!match) return null;
  const locus = { assembly, chrom: match[1], start: Number(match[2].replaceAll(',', '')) - 1, end: Number(match[3].replaceAll(',', '')) };
  return validLocus(locus) ? locus : null;
}

export function formatPosition(locus) {
  if (!validLocus(locus)) throw new Error('Invalid genomic interval');
  return `${locus.chrom}:${locus.start + 1}-${locus.end}`;
}

export function sameLocus(a, b) {
  return Boolean(a && b && a.assembly === b.assembly && a.chrom === b.chrom && a.start === b.start && a.end === b.end);
}

// Host coordinates covered by both the file and the reference chromosome.
// Signed offsets support older tree sequences that retained one-based VCF POS.
export function datasetCoverage(dataset) {
  return [Math.max(0, dataset.offset), Math.min(dataset.offset + dataset.length, dataset.chromosomeLength ?? Infinity)];
}

export function datasetFileRequest(dataset) {
  if (dataset.filePath !== undefined && dataset.project === undefined && dataset.file === undefined
    && typeof dataset.filePath === 'string' && dataset.filePath.startsWith('/data/')) {
    return { file_path: dataset.filePath };
  }
  const isName = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(value);
  if (dataset.filePath === undefined && isName(dataset.project) && isName(dataset.file)) {
    return { project: dataset.project, file: dataset.file };
  }
  throw new Error('Configure a Lorax project and file or a mounted dataset filePath.');
}

export function validApiBase(value) {
  if (typeof value !== 'string') return false;
  if (/^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(value)) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash;
  } catch { return false; }
}

export function parentOrigin(location, referrer) {
  const requested = new URL(location.href).searchParams.get('parentOrigin');
  if (!requested) return location.origin;
  const origin = new URL(requested);
  if (origin.origin !== requested || !['https:', 'http:'].includes(origin.protocol)
    || !referrer || new URL(referrer).origin !== requested) {
    throw new Error('The UCSC parent origin does not match the embedding page.');
  }
  return requested;
}

export function validateDataset(dataset) {
  if (!dataset || typeof dataset.id !== 'string' || typeof dataset.label !== 'string'
    || dataset.hubTrack !== undefined && (typeof dataset.hubTrack !== 'string' || !/^[A-Za-z][A-Za-z0-9_]*$/.test(dataset.hubTrack))
    || typeof dataset.assembly !== 'string' || typeof dataset.chrom !== 'string'
    || dataset.apiBase !== undefined && !validApiBase(dataset.apiBase)
    || dataset.defaultColorBy !== undefined && (typeof dataset.defaultColorBy !== 'string' || !dataset.defaultColorBy.trim())
    || !Number.isSafeInteger(dataset.offset)
    || !Number.isSafeInteger(dataset.length) || dataset.length < 1
    || dataset.chromosomeLength !== undefined && (!Number.isSafeInteger(dataset.chromosomeLength) || dataset.chromosomeLength < 1)
    || !Number.isSafeInteger(dataset.offset + dataset.length)) {
    throw new Error('Invalid Lorax dataset configuration. Check integrations/ucsc/dataset.json.');
  }
  datasetFileRequest(dataset);
  const [start, end] = datasetCoverage(dataset);
  if (end <= start) throw new Error('The Lorax dataset does not overlap the reference chromosome.');
  return dataset;
}

// Resolve the host chromosome before passing a single file to the viewer.
// Legacy configs already describe one file, including the local demo.
export function datasetForChrom(config, chrom) {
  const { chromosomes, ...shared } = config;
  if (chromosomes === undefined) return config;
  if (!Object.hasOwn(chromosomes, chrom)) return null;
  const { file, length, chromosomeLength } = chromosomes[chrom];
  return { ...shared, id: `${shared.id}-${chrom}`, chrom, file, length, chromosomeLength };
}

export function validateTrackConfig(config) {
  if (config?.chromosomes === undefined) return validateDataset(config);
  const entries = config.chromosomes;
  const initial = parsePosition(config.initialPosition, config.assembly);
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)
    || !initial || !Object.hasOwn(entries, initial.chrom)) {
    throw new Error('The Lorax chromosome map must cover the initial position.');
  }
  for (const chrom of Object.keys(entries)) validateDataset(datasetForChrom(config, chrom));
  return config;
}

export function unsupportedReason(locus, dataset) {
  if (!validLocus(locus)) return 'Choose a single chromosome interval in UCSC.';
  if (locus.reverse) return 'Lorax MVP supports forward display only. Turn off Reverse in UCSC.';
  if (locus.multiRegion) return 'Lorax MVP supports a single contiguous region. Use UCSC default view.';
  if (locus.assembly !== dataset.assembly || locus.chrom !== dataset.chrom) {
    return `This Lorax dataset covers ${dataset.assembly} ${dataset.chrom}.`;
  }
  const [start, end] = datasetCoverage(dataset);
  if (locus.start < start || locus.end > end) {
    return `This interval extends outside the dataset coverage: ${dataset.chrom}:${start + 1}-${end}. Zoom in or return to a covered region.`;
  }
  return null;
}

export function toLocal(locus, dataset) {
  if (unsupportedReason(locus, dataset)) return null;
  return [locus.start - dataset.offset, locus.end - dataset.offset];
}

export function fromLocal(coords, dataset) {
  if (!Array.isArray(coords) || coords.length !== 2 || !coords.every(Number.isFinite) || coords[1] <= coords[0]) return null;
  const [minimum, maximum] = datasetCoverage(dataset);
  if (maximum <= minimum) return null;
  const width = Math.min(maximum - minimum, Math.max(1, Math.round(coords[1] - coords[0])));
  const start = Math.max(minimum, Math.min(maximum - width, Math.round(coords[0]) + dataset.offset));
  return { assembly: dataset.assembly, chrom: dataset.chrom, start, end: start + width };
}

export function validVisibleBounds(bounds, width, height) {
  return bounds && [bounds.left, bounds.top, bounds.right, bounds.bottom].every(Number.isFinite)
    && bounds.left >= 0 && bounds.top >= 0 && bounds.right >= bounds.left && bounds.bottom >= bounds.top
    && bounds.right <= width + 1 && bounds.bottom <= height + 1;
}

export function validGeometry(value) {
  return value && [value.width, value.left, value.dataWidth].every(Number.isFinite)
    && value.width > 0 && value.left >= 0 && value.dataWidth > 0
    && value.left + value.dataWidth <= value.width + 1;
}

// A clicked tree is an exact interval: intersect it, rather than shifting it
// as we do for a camera gesture at a coverage boundary.
export function treeIntervalToLocus(coords, dataset) {
  if (!Array.isArray(coords) || coords.length !== 2 || !coords.every(Number.isFinite) || coords[1] <= coords[0]) return null;
  const [minimum, maximum] = datasetCoverage(dataset);
  const start = Math.max(minimum, Math.floor(coords[0] + dataset.offset));
  const end = Math.min(maximum, Math.ceil(coords[1] + dataset.offset));
  return end > start ? { assembly: dataset.assembly, chrom: dataset.chrom, start, end } : null;
}

export function viewConfigForGeometry({ width, left, dataWidth }) {
  const x = `${left / width * 100}%`;
  const w = `${dataWidth / width * 100}%`;
  return {
    ortho: { enabled: true, x, y: '5%', width: w, height: '95%' },
    genomeInfo: { enabled: true, x, y: '0%', width: w, height: '5%' },
    genomePositions: { enabled: false },
    treeTime: { enabled: left > 0, x: '0%', y: '5%', width: x, height: '95%' },
  };
}

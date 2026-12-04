import { describe, expect, it } from 'vitest';
import autosomes from '../../../integrations/ucsc/datasets/1kg-hg19-gcp.json';
import { parsePosition, formatPosition, toLocal, fromLocal, unsupportedReason, isMessage, message, viewConfigForGeometry, validateDataset, validateTrackConfig, datasetForChrom, datasetFileRequest, datasetCoverage, treeIntervalToLocus } from './protocol.js';

const chr20 = datasetForChrom(autosomes, 'chr20');

describe('hosted hg19 chromosome selection', () => {
  it('selects the GCP file and clips both padded ends for each autosome', () => {
    const config = validateTrackConfig(autosomes);
    const chromosomes = Array.from({ length: 22 }, (_, i) => `chr${i + 1}`);
    expect(Object.keys(config.chromosomes)).toEqual(chromosomes);
    for (const chrom of chromosomes) {
      const selected = datasetForChrom(config, chrom);
      expect(datasetFileRequest(selected)).toEqual({ project: '1000Genomes', file: `1kg_${chrom}.trees.tsz` });
      expect(datasetCoverage(selected)).toEqual([0, selected.chromosomeLength]);
      const locus = { assembly: 'hg19', chrom, start: 0, end: selected.chromosomeLength };
      expect(toLocal(locus, selected)).toEqual([1, selected.length - 1]);
    }
    expect(datasetForChrom(config, 'chrX')).toBeNull();
    expect(datasetForChrom(config, 'chrY')).toBeNull();
    expect(datasetForChrom(config, 'chrM')).toBeNull();
  });
  it('rejects an unusable initial chromosome or invalid file entry', () => {
    expect(() => validateTrackConfig({ ...autosomes, initialPosition: 'chrX:1-100' })).toThrow();
    expect(() => validateTrackConfig({ ...autosomes, chromosomes: { chr20: { ...autosomes.chromosomes.chr20, length: 0 } } })).toThrow();
  });
});

describe('UCSC coordinate boundary', () => {
  it('accepts exactly the coverage boundaries and rejects partial overlap', () => {
    const whole = { assembly: 'hg19', chrom: 'chr20', start: 0, end: chr20.chromosomeLength };
    expect(unsupportedReason(whole, chr20)).toBeNull();
    expect(toLocal({ ...whole, start: -1 }, chr20)).toBeNull();
    expect(toLocal({ ...whole, end: whole.end + 1 }, chr20)).toBeNull();
  });
  it.each([{ assembly: 'hg38' }, { chrom: 'chr1' }, { reverse: true }, { multiRegion: true }])('rejects unsupported display %j', change => {
    expect(unsupportedReason({ ...fromLocal([1, 101], chr20), ...change }, chr20)).toBeTruthy();
  });
  it.each(['chr2:0-50', 'chr2:5-4', 'chr2', 'chr2:NaN-1', 'chr2:1-999999999999999999999'])('rejects invalid position %s', position => {
    expect(parsePosition(position, 'hg19')).toBeNull();
  });
  it('keeps the genomic view aligned to the measured UCSC portal', () => {
    const config = viewConfigForGeometry({ width: 1000, left: 160, dataWidth: 840 });
    expect(config.ortho.x).toBe('16%');
    expect(config.ortho.width).toBe('84%');
    expect(config.treeTime.width).toBe('16%');
    expect(config.genomePositions.enabled).toBe(false);
  });
  it('requires the current protocol version', () => {
    expect(isMessage(message('ready'), 'ready')).toBe(true);
    expect(isMessage({ ...message('ready'), version: 2 }, 'ready')).toBe(false);
  });
  it.each([{ file: undefined }, { project: '' }, { filePath: '/data/1kg_chr20.trees.tsz' }, { apiBase: '//other.example' }])(
    'rejects malformed or ambiguous hosted configurations %j', change => {
      expect(() => validateDataset({ ...chr20, ...change })).toThrow();
    },
  );
});

describe('clicked tree intervals', () => {
  it('keeps the exact tree boundaries in chromosome coordinates', () => {
    expect(formatPosition(treeIntervalToLocus([30009545, 30010050], chr20))).toBe('chr20:30009545-30010049');
  });
  it('clips padded ends without shifting or preserving padded width', () => {
    expect(toLocal(treeIntervalToLocus([0, 10], chr20), chr20)).toEqual([1, 10]);
    expect(toLocal(treeIntervalToLocus([63025510, 63025522], chr20), chr20)).toEqual([63025510, 63025521]);
    expect(treeIntervalToLocus([0, 1], chr20)).toBeNull();
    expect(treeIntervalToLocus([63025521, 63025522], chr20)).toBeNull();
  });
  it('handles a single base, fractional boundaries, and invalid input', () => {
    expect(formatPosition(treeIntervalToLocus([1, 2], chr20))).toBe('chr20:1-1');
    expect(toLocal(treeIntervalToLocus([1.2, 2.8], chr20), chr20)).toEqual([1, 3]);
    for (const value of [null, [], [1, 1], [3, 2], [NaN, 2]]) expect(treeIntervalToLocus(value, chr20)).toBeNull();
  });
  it('accepts an optional metadata default and rejects malformed defaults', () => {
    expect(validateDataset({ ...chr20, defaultColorBy: 'population' }).defaultColorBy).toBe('population');
    for (const defaultColorBy of [null, 5, '', ' ']) expect(() => validateDataset({ ...chr20, defaultColorBy })).toThrow();
  });
});

describe('1000 Genomes chromosome 20 coordinate mapping', () => {
  it('accepts the signed offset and excludes the file padding from chromosome coverage', () => {
    expect(validateDataset(chr20)).toBe(chr20);
    expect(datasetCoverage(chr20)).toEqual([0, 63025520]);
    expect(toLocal(fromLocal([0, 63025522], chr20), chr20)).toEqual([1, 63025521]);
  });
  it('maps the selected UCSC window into the original one-based file coordinate system', () => {
    const locus = parsePosition('chr20:30,000,001-30,020,000', 'hg19');
    expect(toLocal(locus, chr20)).toEqual([30000001, 30020001]);
    expect(formatPosition(fromLocal([30000001, 30020001], chr20))).toBe(chr20.initialPosition);
  });
  it.each([1, 30009545, 63025520])('round-trips displayed base %i without shifting it', base => {
    const position = `chr20:${base}-${base}`;
    expect(toLocal(parsePosition(position, 'hg19'), chr20)).toEqual([base, base + 1]);
    expect(formatPosition(fromLocal([base, base + 1], chr20))).toBe(position);
  });
  it('clamps both padded ends while preserving the requested viewport width', () => {
    expect(toLocal(fromLocal([-10, 10], chr20), chr20)).toEqual([1, 21]);
    expect(toLocal(fromLocal([63025515, 63025535], chr20), chr20)).toEqual([63025501, 63025521]);
    expect(unsupportedReason({ assembly: 'hg19', chrom: 'chr20', start: 63025520, end: 63025521 }, chr20)).toContain('dataset coverage');
  });
  it.each([0, -1, 2.5, '63025520'])('rejects invalid chromosome length %j', chromosomeLength => {
    expect(() => validateDataset({ ...chr20, chromosomeLength })).toThrow();
  });
  it('rejects configurations with no reference overlap and reversed camera intervals', () => {
    expect(() => validateDataset({ ...chr20, offset: 63025520 })).toThrow('does not overlap');
    expect(() => validateDataset({ ...chr20, offset: -63025522 })).toThrow('does not overlap');
    expect(fromLocal([20, 10], chr20)).toBeNull();
    expect(fromLocal([10, 10], chr20)).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import config from '../public/datasets/1kg-hg19.json';
import sourceConfig from '../../../integrations/ucsc/datasets/1kg-hg19-gcp.json';
import { validateTrackConfig, parentOrigin, validApiBase } from './protocol.js';

describe('remote viewer boundaries', () => {
  it('publishes viewer settings inside the track stanza', () => {
    const hub = readFileSync('public/hub/hub.txt', 'utf8');
    const stanza = hub.split(/\n\s*\n/).find(value => value.startsWith('track lorax1kgChr20\n'));
    expect(stanza).toContain('loraxConfigUrl https://api.lorax.in/lorax/datasets/1kg-hg19.json');
    expect(stanza).toContain('loraxViewerUrl https://api.lorax.in/lorax/index.html');
  });

  it('publishes the verified mapping for all 22 hg19 autosomes', () => {
    expect(validateTrackConfig(config)).toBe(config);
    expect(config.chromosomes).toEqual(sourceConfig.chromosomes);
    expect(config.offset).toBe(sourceConfig.offset);
    expect(config.assembly).toBe('hg19');
    expect(config.apiBase).toBe('https://api.lorax.in');
  });

  it('binds the parent to its actual embedding origin', () => {
    const location = { href: 'https://api.lorax.in/lorax/index.html?parentOrigin=https%3A%2F%2Fgenome.ucsc.edu', origin: 'https://api.lorax.in' };
    expect(parentOrigin(location, 'https://genome.ucsc.edu/cgi-bin/hgTracks')).toBe('https://genome.ucsc.edu');
    expect(() => parentOrigin(location, 'https://other.example/')).toThrow();
    expect(() => parentOrigin(location, '')).toThrow();
    expect(parentOrigin({ ...location, href: 'https://api.lorax.in/lorax/index.html' }, '')).toBe(location.origin);
  });

  it('permits a direct HTTPS API while rejecting credentials and ambiguous URLs', () => {
    expect(validApiBase('https://api.lorax.in')).toBe(true);
    expect(validApiBase('https://api.lorax.in/api')).toBe(true);
    for (const value of ['//api.lorax.in', 'http://api.lorax.in', 'https://user:pass@api.lorax.in', 'https://api.lorax.in/?sid=secret', 'javascript:alert(1)']) {
      expect(validApiBase(value)).toBe(false);
    }
  });
});

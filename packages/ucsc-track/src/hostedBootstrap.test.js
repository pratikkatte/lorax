import { afterEach, describe, expect, it, vi } from 'vitest';
import config from '../../../integrations/ucsc/datasets/1kg-hg19-gcp.json';
import { bootstrapHosted } from './hosted-entry.js';
import { installBridge } from './bridge.js';

vi.mock('./bridge.js', () => ({
  installBridge: vi.fn(() => ({ getState: () => ({ enabled: true }), destroy: vi.fn() })),
}));

afterEach(() => {
  window.loraxUcsc?.destroy();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('hub configuration bootstrap', () => {
  it('fetches per-track configuration and replaces the viewer when that track changes', async () => {
    document.body.innerHTML = '<table id="imgTbl"><tbody><tr id="tr_hub_4_lorax"></tr></tbody></table>';
    window.hgTracks = { trackDb: { hub_4_lorax: {
      loraxConfigUrl: 'https://api.lorax.in/lorax/datasets/1kg-hg19.json',
      loraxViewerUrl: 'https://api.lorax.in/lorax/index.html',
    } } };
    window.fetch = vi.fn(async () => ({ ok: true, json: async () => config }));
    bootstrapHosted(window);
    await vi.waitFor(() => expect(installBridge).toHaveBeenCalledTimes(1));
    expect(installBridge.mock.calls[0][1].nativeTrack).toBe('hub_4_lorax');
    expect(window.fetch.mock.calls[0][1].credentials).toBe('omit');
    const first = installBridge.mock.results[0].value;
    document.getElementById('tr_hub_4_lorax').remove();
    await vi.waitFor(() => expect(first.destroy).toHaveBeenCalledOnce());
    expect(window.loraxUcsc.getState().enabled).toBe(false);
  });

  it('recovers from a transient configuration connection failure', async () => {
    document.body.innerHTML = '<table id="imgTbl"><tr id="tr_hub_4_lorax"></tr></table>';
    window.hgTracks = { trackDb: { hub_4_lorax: { loraxConfigUrl: 'https://api.lorax.in/lorax/datasets/1kg-hg19.json' } } };
    window.fetch = vi.fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue({ ok: true, json: async () => config });
    bootstrapHosted(window);
    await vi.waitFor(() => expect(installBridge).toHaveBeenCalledTimes(1));
    expect(window.fetch).toHaveBeenCalledTimes(2);
  });

  it('does not mount a configuration that finishes after the native track disappears', async () => {
    document.body.innerHTML = '<table id="imgTbl"><tr id="tr_hub_4_lorax"></tr></table>';
    window.hgTracks = { trackDb: { hub_4_lorax: { loraxConfigUrl: 'https://api.lorax.in/lorax/datasets/1kg-hg19.json' } } };
    let finish;
    window.fetch = vi.fn(() => new Promise(resolve => { finish = resolve; }));
    bootstrapHosted(window);
    document.getElementById('tr_hub_4_lorax').remove();
    await new Promise(resolve => setTimeout(resolve, 20));
    finish({ ok: true, json: async () => config });
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(installBridge).not.toHaveBeenCalled();
  });
});

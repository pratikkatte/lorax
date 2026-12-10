import { installBridge } from './bridge.js';
import { validateTrackConfig } from './protocol.js';

function trustedUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('Lorax track URLs must use HTTPS.');
  }
  return url;
}

async function fetchConfig(win, url, signal) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      const response = await win.fetch(url, { credentials: 'omit', signal });
      if (!response.ok) throw new Error(`Dataset configuration returned HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      if (signal.aborted || error.name !== 'TypeError' || attempt === 2) throw error;
      await new Promise(resolve => win.setTimeout(resolve, 250 * (attempt + 1)));
    }
  }
}

export function bootstrapHosted(win) {
  if (!win.document.getElementById('imgTbl') || win.loraxUcsc) return;
  let bridge = null;
  let activeKey = '';
  let generation = 0;
  let timer;
  let destroyed = false;
  const controller = new AbortController();
  const state = { getState: () => bridge?.getState() ?? { enabled: false, ready: false } };
  win.loraxUcsc = state;

  async function update() {
    const settings = win.hgTracks?.trackDb || {};
    const track = Array.from(win.document.querySelectorAll('#imgTbl tr[id^="tr_"]')).find(row => {
      const entry = settings[row.id.slice(3)];
      return entry?.loraxConfigUrl && !row.hidden && win.getComputedStyle(row).display !== 'none';
    });
    const trackId = track?.id.slice(3);
    const entry = settings[trackId];
    const key = track ? JSON.stringify([trackId, entry.loraxConfigUrl, entry.loraxViewerUrl]) : '';
    if (key === activeKey || destroyed) return;
    activeKey = key;
    const currentGeneration = ++generation;
    bridge?.destroy();
    bridge = null;
    win.document.getElementById('lorax-start-error')?.remove();
    if (!track) return;
    try {
      const configUrl = trustedUrl(entry.loraxConfigUrl);
      const viewerUrl = trustedUrl(entry.loraxViewerUrl || new URL('../index.html', configUrl).href);
      const config = validateTrackConfig(await fetchConfig(win, configUrl.href, controller.signal));
      if (destroyed || currentGeneration !== generation) return;
      const name = trackId.replace(/^hub_[0-9]+_/, '');
      if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(trackId)) throw new Error('Invalid UCSC track name.');
      bridge = installBridge(win, { ...config, hubTrack: name, nativeTrack: trackId }, viewerUrl.href);
    } catch (error) {
      if (destroyed || currentGeneration !== generation) return;
      const alert = win.document.createElement('p');
      alert.id = 'lorax-start-error';
      alert.setAttribute('role', 'alert');
      alert.textContent = `Lorax could not start: ${error.message}`;
      const retry = win.document.createElement('button');
      retry.textContent = 'Retry';
      retry.addEventListener('click', () => { activeKey = ''; update(); });
      alert.append(' ', retry);
      win.document.getElementById('imgTbl')?.before(alert);
    }
  }

  const observer = new win.MutationObserver(() => {
    win.clearTimeout(timer);
    timer = win.setTimeout(update, 0);
  });
  observer.observe(win.document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'style'] });
  state.destroy = () => {
    destroyed = true;
    controller.abort();
    observer.disconnect();
    win.clearTimeout(timer);
    bridge?.destroy();
    win.document.getElementById('lorax-start-error')?.remove();
    delete win.loraxUcsc;
  };
  update();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => bootstrapHosted(window), { once: true });
else bootstrapHosted(window);

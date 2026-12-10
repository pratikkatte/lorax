import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import autosomes from '../../../integrations/ucsc/datasets/1kg-hg19-gcp.json';
import { installBridge } from './bridge.js';
import { message } from './protocol.js';

const hubRowId = `tr_hub_1_${autosomes.hubTrack}`;

describe('UCSC adapter lifecycle and synchronization', () => {
  let bridge, position, ajaxHandlers, posted, navigateSpy;
  beforeEach(() => {
    vi.useFakeTimers();
    const storage = new Map();
    vi.stubGlobal('localStorage', { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) });
    position = 'chr2:136600001-136620000';
    document.body.innerHTML = `<div><table id="imgTbl"><tbody>
      <tr id="tr_ruler" class="imgOrd"><td></td><td></td><td id="td_data_ruler" class="tdData"><div class="sliceDiv"></div></td></tr>
      <tr id="${hubRowId}" class="imgOrd"><td>Lorax</td></tr>
      <tr id="tr_gene" class="imgOrd"><td>Gene</td></tr>
    </tbody></table></div>`;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function () {
      return this.classList.contains('sliceDiv') ? { left: 180, width: 840 } : { left: 20, top: 0, width: 1000, height: 360 };
    });
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    window.hgTracks = { windows: [{}], virtModeType: 'default' };
    window.getDb = () => 'hg19';
    window.genomePos = { get: () => position, set: value => { position = value; } };
    ajaxHandlers = {};
    const jq = { on: (name, handler) => { ajaxHandlers[name] = handler; return jq; }, off() {} };
    window.jQuery = () => jq;
    navigateSpy = vi.fn();
    window.imageV2 = { inPlaceUpdate: true, afterReload: vi.fn(), afterImgChange: vi.fn(), navigateInPlace: navigateSpy };
    window.dragReorder = { sort: vi.fn() };
    bridge = installBridge(window, autosomes);
    const frame = document.getElementById('lorax-track-frame');
    posted = vi.spyOn(frame.contentWindow, 'postMessage');
    receive(message('ready'));
  });
  afterEach(() => {
    bridge?.destroy();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    delete window.jQuery;
  });
  function receive(data, origin = window.location.origin, source = document.getElementById('lorax-track-frame').contentWindow) {
    window.dispatchEvent(new MessageEvent('message', { data, origin, source }));
  }
  function request(start) {
    receive(message('navigate', { revision: bridge.getState().revision, locus: { assembly: 'hg19', chrom: 'chr2', start, end: start + 1000 } }));
  }
  it('switches files inside one iframe and ignores a gesture from the previous chromosome', () => {
    const frame = document.getElementById('lorax-track-frame');
    expect(posted.mock.lastCall[0].dataset.file).toBe('1kg_chr2.trees.tsz');
    const previous = bridge.getState();
    window.genomePos.set('chr1:100-200');
    receive(message('navigate', { revision: previous.revision, locus: { ...previous.locus, start: 10 } }));
    expect(navigateSpy).not.toHaveBeenCalled();
    vi.advanceTimersByTime(250);
    expect(posted.mock.lastCall[0].dataset.file).toBe('1kg_chr1.trees.tsz');
    expect(document.getElementById('lorax-track-frame')).toBe(frame);
    window.genomePos.set('chrX:100-200');
    vi.advanceTimersByTime(250);
    expect(posted.mock.lastCall[0].dataset).toBeNull();
    window.getDb = () => 'hg38';
    window.genomePos.set('chr1:100-200');
    vi.advanceTimersByTime(250);
    expect(posted.mock.lastCall[0].dataset).toBeNull();
  });
  it('measures the clipped portal and retains one row through repeated reloads', () => {
    expect(bridge.getState().geometry).toEqual({ left: 160, dataWidth: 840, width: 1000 });
    const originalFrame = document.getElementById('lorax-track-frame');
    for (let i = 0; i < 5; i++) { window.imageV2.afterReload(); vi.advanceTimersByTime(1); }
    expect(document.querySelectorAll('#lorax-track-row')).toHaveLength(1);
    expect(document.getElementById('lorax-track-frame')).toBe(originalFrame);
    expect(posted.mock.calls.filter(([data]) => data.type === 'set-locus')).toHaveLength(1);
  });
  it('observes buffered pans with no server request and sends no echo', () => {
    window.genomePos.set('chr2:136600001-136610000');
    vi.advanceTimersByTime(250);
    expect(posted.mock.lastCall[0].locus.start).toBe(136600000);
    expect(navigateSpy).not.toHaveBeenCalled();
    receive(message('navigate', { locus: bridge.getState().locus, revision: bridge.getState().revision }));
    expect(navigateSpy).not.toHaveBeenCalled();
  });
  it('sorts native tracks without removing or reinserting the iframe row', () => {
    const row = document.getElementById('lorax-track-row');
    const body = row.parentElement;
    const table = document.getElementById('imgTbl');
    const moved = vi.spyOn(body, 'insertBefore');
    const extra = document.createElement('tr');
    extra.id = 'tr_extra';
    extra.setAttribute('abbr', '1');
    document.getElementById('tr_gene').setAttribute('abbr', '2');
    body.append(extra);
    window.dragReorder.sort([table]);
    expect(Array.from(body.rows, item => item.id)).toEqual(['tr_ruler', hubRowId, 'lorax-track-row', 'tr_extra', 'tr_gene']);
    expect(moved.mock.calls.every(([item]) => item !== row)).toBe(true);
  });
  it('rejects foreign windows, origins, and stale revisions', () => {
    const data = message('navigate', { revision: bridge.getState().revision, locus: { assembly: 'hg19', chrom: 'chr2', start: 136610000, end: 136620000 } });
    receive(data, 'https://example.org');
    receive(data, window.location.origin, window);
    receive({ ...data, revision: -1 });
    expect(navigateSpy).not.toHaveBeenCalled();
  });
  it('synchronizes only with the configured remote viewer and exact native track', () => {
    bridge.destroy();
    const otherHub = document.createElement('tr');
    otherHub.id = `tr_hub_17_${autosomes.hubTrack}`;
    document.getElementById(hubRowId).before(otherHub);
    bridge = installBridge(window, { ...autosomes, nativeTrack: `hub_1_${autosomes.hubTrack}` }, 'https://api.lorax.in/lorax/index.html');
    const frame = document.getElementById('lorax-track-frame');
    expect(frame.closest('tr').previousElementSibling.id).toBe(hubRowId);
    expect(new URL(frame.src).searchParams.get('parentOrigin')).toBe(window.location.origin);
    posted = vi.spyOn(frame.contentWindow, 'postMessage');
    receive(message('ready'));
    expect(posted).not.toHaveBeenCalled();
    receive(message('ready'), 'https://api.lorax.in');
    expect(posted.mock.lastCall[1]).toBe('https://api.lorax.in');
    const target = { ...bridge.getState().locus, start: 136610000, end: 136620000 };
    const data = message('navigate', { revision: bridge.getState().revision, locus: target });
    receive(data, window.location.origin);
    expect(navigateSpy).not.toHaveBeenCalled();
    receive(data, 'https://api.lorax.in');
    expect(navigateSpy).toHaveBeenCalledTimes(1);
  });
  it('sends visible frame bounds when the parent viewport clips a remote iframe', () => {
    const revision = bridge.getState().revision;
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(520);
    window.dispatchEvent(new Event('resize'));
    vi.advanceTimersByTime(1);
    expect(posted.mock.lastCall[0].bounds).toEqual({ left: 0, top: 0, right: 500, bottom: 360 });
    expect(bridge.getState().revision).toBe(revision);
  });
  it('serializes requests and retains only the latest pending Lorax gesture', () => {
    request(136610000);
    request(136620000);
    request(136630000);
    expect(navigateSpy).toHaveBeenCalledTimes(1);
    position = 'chr2:136610001-136611000';
    ajaxHandlers['ajaxComplete.lorax'](null, { status: 200 }, { url: '/cgi-bin/hgTracks', data: 'hgt.trackImgOnly=1' });
    expect(navigateSpy).toHaveBeenCalledTimes(2);
    expect(navigateSpy.mock.lastCall[0]).toContain('136630001');
  });
  it('does not send queued gestures after a failed UCSC request', () => {
    request(136610000);
    request(136620000);
    ajaxHandlers['ajaxComplete.lorax'](null, { status: 500 }, { url: '/cgi-bin/hgTracks', data: 'hgt.trackImgOnly=1' });
    expect(bridge.getState().busy).toBe(false);
    expect(navigateSpy).toHaveBeenCalledTimes(1);
    expect(document.getElementById('lorax-host-status').textContent).toContain('failed');
  });
  it('waits for overlapping native track requests before sending a queued gesture', () => {
    const settings = { url: '/cgi-bin/hgTracks', data: 'hgt.trackImgOnly=1' };
    const first = { status: 200 }, second = { status: 200 };
    ajaxHandlers['ajaxSend.lorax'](null, first, settings);
    ajaxHandlers['ajaxSend.lorax'](null, second, settings);
    request(136610000);
    ajaxHandlers['ajaxComplete.lorax'](null, first, settings);
    expect(bridge.getState().busy).toBe(true);
    expect(navigateSpy).not.toHaveBeenCalled();
    ajaxHandlers['ajaxComplete.lorax'](null, second, settings);
    expect(navigateSpy).toHaveBeenCalledTimes(1);
  });
  it('follows only the configured visible hub row across in-place track updates', () => {
    bridge.destroy();
    // An old local opt-in cannot enable a disconnected hub, and a saved
    // checkbox opt-out cannot override an explicit native show.
    localStorage.setItem('lorax.ucsc.visible', 'true');
    const body = document.querySelector('#imgTbl tbody');
    const native = document.getElementById(hubRowId);
    native.id = 'tr_hub_17_otherLorax';
    bridge = installBridge(window, autosomes);
    const update = () => { window.imageV2.afterReload(); vi.advanceTimersByTime(1); };
    expect(bridge.getState().enabled).toBe(false);
    expect(document.querySelector('#lorax-track-toggle, #lorax-track-frame')).toBeNull();
    localStorage.setItem('lorax.ucsc.visible', 'false');
    native.id = `tr_hub_17_${autosomes.hubTrack}`;
    update();
    const frame = document.getElementById('lorax-track-frame');
    expect(native.nextElementSibling).toBe(frame.closest('tr'));
    window.dragReorder.sort([body.parentElement]);
    update();
    expect(document.getElementById('lorax-track-frame')).toBe(frame);
    native.hidden = true;
    update();
    expect(bridge.getState().enabled).toBe(false);
    expect(document.getElementById('lorax-track-frame')).toBeNull();
    native.hidden = false;
    update();
    expect(document.querySelectorAll('#lorax-track-frame')).toHaveLength(1);
    native.remove();
    update();
    expect(document.getElementById('lorax-track-frame')).toBeNull();
  });
});

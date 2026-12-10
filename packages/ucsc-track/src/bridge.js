import { message, isMessage, parsePosition, formatPosition, sameLocus, datasetForChrom, unsupportedReason, validGeometry, SETTLE_MS } from './protocol.js';

const ROW_ID = 'lorax-track-row';
const CONTROL_ID = 'lorax-track-control';
const FRAME_ID = 'lorax-track-frame';

export function installBridge(win, config, viewerAddress = '/lorax/index.html') {
  const viewerUrl = new URL(viewerAddress, win.location.href);
  if (viewerUrl.origin !== win.location.origin) viewerUrl.searchParams.set('parentOrigin', win.location.origin);
  const doc = win.document;
  const cleanup = [];
  let frame = null;
  let ready = false;
  let revision = 0;
  let lastKey = '';
  let lastViewportKey = '';
  let timer;
  let requestTimer;
  let busy = false;
  const activeRequests = new Set();
  let pending = null;
  let issuingLorax = false;
  let hostDragging = false;
  let destroyed = false;
  // UCSC assigns the numeric hub ID per installation. Its native row exists
  // when the user has connected the hub and made this specific track visible.
  const hubRowId = config.hubTrack && new RegExp(config.nativeTrack ? `^tr_${config.nativeTrack}$` : `^tr_hub_[0-9]+_${config.hubTrack}$`);
  let enabled = !hubRowId;
  if (!hubRowId) {
    try { enabled = win.localStorage.getItem('lorax.ucsc.visible') !== 'false'; } catch { /* storage is optional */ }
  }

  function anchorRow(table) {
    if (!hubRowId) return table.querySelector('#tr_ruler');
    return Array.from(table.rows).find(row => hubRowId.test(row.id)
      && !row.hidden && win.getComputedStyle(row).display !== 'none');
  }

  function locus() {
    const hg = win.hgTracks || {};
    const parsed = parsePosition(win.genomePos?.get(), win.getDb?.());
    return parsed && { ...parsed, reverse: Boolean(hg.revCmplDisp), multiRegion: Boolean(
      (hg.virtModeType && hg.virtModeType !== 'default') || hg.windows?.length > 1 || parsed.chrom === 'multi'
    ) };
  }

  function geometry() {
    const table = doc.getElementById('imgTbl');
    // sliceDiv is the clipped portal. The panImg inside it is deliberately wider.
    const slice = table?.querySelector('#td_data_ruler .sliceDiv')
      || table?.querySelector('tr.imgOrd .tdData .sliceDiv');
    const tableRect = table?.getBoundingClientRect();
    const dataRect = slice?.getBoundingClientRect();
    const frameRect = frame?.getBoundingClientRect();
    if (!tableRect || !dataRect || !frameRect) return null;
    const value = { width: frameRect.width, left: dataRect.left - frameRect.left, dataWidth: dataRect.width };
    return validGeometry(value) ? value : null;
  }

  function sendViewport() {
    if (!ready || !frame || !enabled || destroyed) return;
    const rect = frame.getBoundingClientRect();
    const visibleBounds = {
      left: Math.max(0, Math.min(rect.width, -rect.left)),
      top: Math.max(0, Math.min(rect.height, -rect.top)),
      right: Math.max(0, Math.min(rect.width, win.innerWidth - rect.left)),
      bottom: Math.max(0, Math.min(rect.height, win.innerHeight - rect.top)),
    };
    visibleBounds.right = Math.max(visibleBounds.left, visibleBounds.right);
    visibleBounds.bottom = Math.max(visibleBounds.top, visibleBounds.bottom);
    const key = JSON.stringify(visibleBounds);
    if (key === lastViewportKey) return;
    lastViewportKey = key;
    frame.contentWindow.postMessage(message('set-viewport', { bounds: visibleBounds }), viewerUrl.origin);
  }

  function sendLocus(force = false) {
    if (!ready || !frame || !enabled || destroyed) return;
    const current = locus();
    const bounds = geometry();
    if (!bounds) return;
    sendViewport();
    const key = JSON.stringify({ locus: current, geometry: bounds });
    if (!force && key === lastKey) return;
    lastKey = key;
    revision += 1;
    const selected = current?.assembly === config.assembly ? datasetForChrom(config, current.chrom) : null;
    const caption = doc.getElementById('lorax-active-chrom');
    const chromLabel = selected ? ` · ${selected.chrom}` : '';
    if (caption && caption.textContent !== chromLabel) caption.textContent = chromLabel;
    frame.contentWindow.postMessage(message('set-locus', { locus: current, geometry: bounds, dataset: selected, revision }), viewerUrl.origin);
  }

  function schedule(delay = SETTLE_MS) {
    win.clearTimeout(timer);
    timer = win.setTimeout(() => {
      ensureRow();
      sendViewport();
      if (!busy && !hostDragging) sendLocus();
    }, delay);
  }

  function status(text) {
    const element = doc.getElementById('lorax-host-status');
    if (element) element.textContent = text;
  }

  function finishRequest(failed = false) {
    if (!busy) return;
    win.clearTimeout(requestTimer);
    busy = false;
    status(failed ? 'UCSC navigation failed. Retry the gesture or use UCSC navigation.' : '');
    ensureRow();
    const next = pending;
    pending = null;
    sendLocus(true);
    if (!failed && next && !sameLocus(next, locus())) navigate(next);
  }

  function navigate(target) {
    const current = locus();
    const selected = current?.assembly === config.assembly ? datasetForChrom(config, current.chrom) : null;
    if (!selected || target?.chrom !== current?.chrom || unsupportedReason(target, selected) || !enabled) return;
    if (busy) { pending = target; return; }
    if (sameLocus(target, locus())) return;
    busy = true;
    status('Updating UCSC tracks…');
    requestTimer = win.setTimeout(() => finishRequest(true), 120_000);
    issuingLorax = true;
    try {
      const position = formatPosition(target);
      if (win.imageV2.inPlaceUpdate) {
        win.imageV2.navigateInPlace(`position=${encodeURIComponent(position)}`, null, false);
      } else {
        win.genomePos.set(position);
        const form = doc.TrackHeaderForm || doc.querySelector('form[name="TrackHeaderForm"]');
        if (form) form.submit();
        else {
          const url = new URL(win.location.href);
          url.searchParams.set('position', position);
          win.location.assign(url.href);
        }
      }
    } catch (error) {
      finishRequest(true);
      win.console.error('Lorax UCSC navigation:', error);
    } finally { issuingLorax = false; }
  }

  function ensureRow() {
    if (destroyed) return;
    const table = doc.getElementById('imgTbl');
    if (!table) return;
    const anchor = anchorRow(table);
    if (hubRowId) enabled = Boolean(anchor);
    let control = doc.getElementById(CONTROL_ID);
    if (!hubRowId && !control) {
      control = doc.createElement('div');
      control.id = CONTROL_ID;
      control.style.cssText = 'font:13px Arial,sans-serif;margin:6px 0;text-align:left';
      const label = doc.createElement('label');
      const toggle = doc.createElement('input');
      toggle.type = 'checkbox';
      toggle.checked = enabled;
      toggle.id = 'lorax-track-toggle';
      toggle.addEventListener('change', () => {
        enabled = toggle.checked;
        pending = null;
        try { win.localStorage.setItem('lorax.ucsc.visible', String(enabled)); } catch { /* optional */ }
        ensureRow();
      });
      label.append(toggle, ' Show Lorax');
      const hostStatus = doc.createElement('span');
      hostStatus.id = 'lorax-host-status';
      hostStatus.setAttribute('role', 'status');
      hostStatus.style.marginLeft = '12px';
      control.append(label, hostStatus);
      table.before(control);
    }
    let row = doc.getElementById(ROW_ID);
    if (!enabled) {
      row?.remove();
      pending = null;
      frame = null;
      ready = false;
      return;
    }
    if (!row) {
      ready = false;
      lastKey = '';
      lastViewportKey = '';
      row = doc.createElement('tr');
      row.id = ROW_ID;
      // Do not participate in UCSC image handlers or the trackDb/reorder registry.
      row.className = 'nodrag nodrop';
      const cell = doc.createElement('td');
      cell.colSpan = table.querySelector('tr')?.cells.length || 3;
      cell.style.cssText = 'padding:0;border:0;overflow:hidden';
      const header = doc.createElement('div');
      header.style.cssText = 'background:#eef6f1;border-block:1px solid #bbd6c5;padding:4px 8px;font:12px Arial,sans-serif;text-align:left';
      header.append(config.label);
      if (config.chromosomes) {
        const caption = doc.createElement('span');
        caption.id = 'lorax-active-chrom';
        header.append(caption);
      }
      header.append(' · Drag / horizontal scroll: genomic pan · Ctrl+wheel: genomic zoom · Wheel: tree-time zoom');
      if (hubRowId) {
        const hostStatus = doc.createElement('span');
        hostStatus.id = 'lorax-host-status';
        hostStatus.setAttribute('role', 'status');
        header.append(' ', hostStatus);
      }
      frame = doc.createElement('iframe');
      frame.id = FRAME_ID;
      frame.title = 'Interactive Lorax ancestral recombination graph track';
      frame.referrerPolicy = 'origin';
      frame.src = viewerUrl.href;
      frame.style.cssText = 'display:block;width:100%;height:360px;border:0;background:white';
      cell.append(header, frame);
      row.append(cell);
    }
    const parent = anchor?.parentElement || table.tBodies[0] || table;
    const before = anchor ? anchor.nextElementSibling : parent.firstElementChild;
    if (before !== row) {
      if (row.parentElement === parent && parent.moveBefore) parent.moveBefore(row, before);
      else parent.insertBefore(row, before);
    }
  }

  function wrap(object, key, after) {
    const original = object?.[key];
    if (typeof original !== 'function') return;
    function wrapped(...args) {
      const result = original.apply(this, args);
      after(...args);
      return result;
    }
    object[key] = wrapped;
    cleanup.push(() => { if (object[key] === wrapped) object[key] = original; });
  }

  function onMessage(event) {
    if (event.origin !== viewerUrl.origin || event.source !== frame?.contentWindow) return;
    if (isMessage(event.data, 'ready')) {
      ready = true;
      sendLocus(true);
    } else if (isMessage(event.data, 'navigate') && event.data.revision === revision) {
      navigate(event.data.locus);
    }
  }

  const compatible = win.genomePos?.get && win.genomePos?.set && win.getDb
    && win.imageV2?.afterReload && win.imageV2?.navigateInPlace && win.dragReorder?.sort;
  if (!compatible) {
    const alert = doc.createElement('p');
    alert.textContent = 'Lorax could not attach: this UCSC version lacks the required navigation hooks.';
    doc.getElementById('imgTbl')?.before(alert);
    return { destroy() {}, getState: () => ({ compatible: false }) };
  }

  wrap(win.genomePos, 'set', () => { if (!busy) schedule(); });
  wrap(win.imageV2, 'afterReload', () => schedule(0));
  wrap(win.imageV2, 'afterImgChange', () => schedule(0));
  wrap(win.imageV2, 'navigateInPlace', () => {
    // A new UCSC action wins over queued Lorax gestures.
    if (!issuingLorax) pending = null;
  });

  // UCSC's sorter appends every row, which reloads even an unchanged iframe.
  // Keep the embedded row connected and move only native rows around it.
  if (win.dragReorder?.sort) {
    const original = win.dragReorder.sort;
    function sortWithLorax(table) {
      const element = table?.nodeType ? table : table?.[0];
      const row = doc.getElementById(ROW_ID);
      if (!row || !element?.contains(row)) return original.apply(this, arguments);
      const body = row.parentElement;
      const ordered = Array.from(body.rows).filter(item => item !== row)
        .sort((a, b) => Number(a.getAttribute('abbr')) - Number(b.getAttribute('abbr')));
      ordered.splice(ordered.indexOf(anchorRow(element)) + 1, 0, row);
      let next = null;
      for (const item of ordered.reverse()) {
        if (item !== row && item.nextSibling !== next) body.insertBefore(item, next);
        next = item;
      }
      return true;
    }
    win.dragReorder.sort = sortWithLorax;
    cleanup.push(() => { if (win.dragReorder.sort === sortWithLorax) win.dragReorder.sort = original; });
  }

  const jq = win.jQuery;
  if (jq) {
    const isTrackRequest = (settings) => /(?:^|\/)hgTracks(?:\?|$)/.test(settings.url)
      && String(settings.data || settings.url).includes('hgt.trackImgOnly');
    const onSend = (_event, _xhr, settings) => {
      if (!isTrackRequest(settings)) return;
      activeRequests.add(_xhr);
      if (!issuingLorax) pending = null;
      busy = true;
    };
    const onComplete = (_event, xhr, settings) => {
      if (!isTrackRequest(settings)) return;
      activeRequests.delete(xhr);
      const failed = xhr.status < 200 || xhr.status >= 400;
      if (failed) pending = null;
      if (!activeRequests.size) finishRequest(failed);
    };
    jq(doc).on('ajaxSend.lorax', onSend).on('ajaxComplete.lorax', onComplete);
    cleanup.push(() => jq(doc).off('.lorax'));
  }

  const onDown = (event) => { if (event.target.closest?.('#imgTbl')) hostDragging = true; };
  const onUp = () => { hostDragging = false; schedule(0); };
  for (const [target, type, handler] of [[win, 'message', onMessage], [doc, 'mousedown', onDown], [doc, 'mouseup', onUp], [win, 'pageshow', onUp]]) {
    target.addEventListener(type, handler);
    cleanup.push(() => target.removeEventListener(type, handler));
  }
  const onViewport = () => schedule(0);
  win.addEventListener('resize', onViewport);
  win.addEventListener('scroll', onViewport, true);
  cleanup.push(() => {
    win.removeEventListener('resize', onViewport);
    win.removeEventListener('scroll', onViewport, true);
  });
  const observer = new win.MutationObserver(records => {
    if (records.some(record => record.type === 'childList' || hubRowId?.test(record.target.id))) schedule(0);
  });
  observer.observe(doc.getElementById('imgTbl').parentElement, {
    childList: true, subtree: true, attributeFilter: ['hidden', 'style', 'class'],
  });
  cleanup.push(() => observer.disconnect());
  const resize = new win.ResizeObserver(() => schedule(0));
  resize.observe(doc.getElementById('imgTbl'));
  cleanup.push(() => resize.disconnect());
  ensureRow();

  return {
    getState: () => ({ compatible: true, enabled, ready, revision, busy, locus: locus(), geometry: geometry() }),
    destroy() {
      destroyed = true;
      win.clearTimeout(timer);
      win.clearTimeout(requestTimer);
      cleanup.reverse().forEach(fn => fn());
      doc.getElementById(ROW_ID)?.remove();
      doc.getElementById(CONTROL_ID)?.remove();
    },
  };
}

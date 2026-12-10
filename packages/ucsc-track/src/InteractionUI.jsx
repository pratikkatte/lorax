import React, { useEffect, useRef, useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import InfoFilter from '../../website/src/components/info/InfoFilter.jsx';
import './filter.css';
import { HoverTooltip, formatTooltipValue } from '@lorax/core';
import { displayedInterval, metadataLabel } from './interactionUtils.js';

function useVisibleBounds(hostBounds) {
  const [bounds, setBounds] = useState({ left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight });
  useEffect(() => {
    if (hostBounds) return;
    let parent;
    const measure = () => {
      let next = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
      try {
        const rect = window.frameElement?.getBoundingClientRect();
        if (rect) next = {
          left: Math.max(0, -rect.left), top: Math.max(0, -rect.top),
          right: Math.min(window.innerWidth, window.parent.innerWidth - rect.left),
          bottom: Math.min(window.innerHeight, window.parent.innerHeight - rect.top),
        };
      } catch { /* Remote embeds receive their visible bounds from the host. */ }
      setBounds(previous => Object.keys(next).every(key => next[key] === previous[key]) ? previous : next);
    };
    measure();
    window.addEventListener('resize', measure);
    try {
      parent = window.parent;
      parent.addEventListener('resize', measure);
      parent.addEventListener('scroll', measure, true);
    } catch { parent = null; }
    return () => {
      window.removeEventListener('resize', measure);
      parent?.removeEventListener('resize', measure);
      parent?.removeEventListener('scroll', measure, true);
    };
  }, [hostBounds]);
  return hostBounds ?? bounds;
}

function DetailRows({ value }) {
  if (!value || typeof value !== 'object') return <p>{formatTooltipValue(value)}</p>;
  return <dl className="detail-rows">{Object.entries(value).map(([key, item]) => <React.Fragment key={key}>
    <dt>{metadataLabel(key)}</dt><dd>{formatTooltipValue(item)}</dd>
  </React.Fragment>)}</dl>;
}

function Inspector({ state }) {
  const { selection, details, dataset, detailsLoading, detailsError, retryDetails } = state;
  if (!selection) return null;
  const item = selection.item;
  return <>
    <DetailRows value={selection.kind === 'tip'
      ? { tree: item.tree_idx, node_id: item.node_id }
      : { tree: item.tree_idx, parent_id: item.parent_id, child_id: item.child_id, parent_time: item.parent_time, child_time: item.child_time }} />
    {detailsLoading && <p role="status">Loading details…</p>}
    {detailsError && <div role="alert">{detailsError} <button onClick={retryDetails}>Retry details</button></div>}
    {details?.tree && <section><h3>Tree</h3><DetailRows value={{
      interval: displayedInterval(details.tree.interval, dataset),
      nodes: details.tree.num_nodes, roots: details.tree.num_roots,
      mutations: details.tree.mutations?.length ?? 0, time_units: state.timeUnits,
    }} /></section>}
    {['node', 'individual', 'population'].map(key => details?.[key] && <section key={key}>
      <h3>{metadataLabel(key)}</h3><DetailRows value={details[key]} />
    </section>)}
  </>;
}

export function InteractionUI({ state, enabled, filterProps, visibleBounds }) {
  const bounds = useVisibleBounds(visibleBounds);
  const closeRef = useRef(null);
  const panelRef = useRef(null);
  useEffect(() => { if (state.panel) closeRef.current?.focus({ preventScroll: true }); }, [state.panel]);
  useEffect(() => {
    const node = panelRef.current;
    if (!node) return;
    const wheel = event => {
      event.stopPropagation();
      if (event.target.closest?.('.track-filter')) return;
      if ((event.deltaY < 0 && node.scrollTop <= 0)
        || (event.deltaY > 0 && node.scrollTop + node.clientHeight >= node.scrollHeight)) event.preventDefault();
    };
    node.addEventListener('wheel', wheel, { passive: false });
    return () => node.removeEventListener('wheel', wheel);
  }, [state.panel]);
  const availableWidth = Math.max(0, bounds.right - bounds.left - 16);
  const width = Math.min(state.panel === 'filter' ? 520 : 340, availableWidth);
  const panelTop = Math.max(42, bounds.top + 8);
  const height = Math.max(0, bounds.bottom - panelTop - 8);
  const stop = event => event.stopPropagation();
  const groups = state.metadataOptionGroups?.length ? state.metadataOptionGroups : [{
    source: null, label: 'Metadata', options: state.metadataKeys.map(key => ({ key })),
  }];
  return <>
    <div className="track-toolbar" role="toolbar" aria-label="Lorax track controls"
      style={{ left: bounds.left, width: Math.max(0, bounds.right - bounds.left), right: 'auto' }}
      onPointerDown={stop} onClick={stop} onWheel={stop}>
      <label>Color by <select aria-label="Color by" value={state.colorBy || ''} disabled={!enabled || !state.metadataKeys.length}
        onChange={event => state.changeColorBy(event.target.value)}>
        {!state.colorBy && <option value="">{state.metadataKeys.length ? 'Loading…' : 'No metadata'}</option>}
        {groups.map(group => <optgroup key={group.label} label={group.label}>{group.options.map(option =>
          <option key={option.key} value={option.key}>{metadataLabel(option.key, group.source)}</option>
        )}</optgroup>)}
      </select></label>
      <button onClick={state.toggleLegend} disabled={!enabled || !state.colorsReady} aria-expanded={state.panel === 'legend'}>Legend</button>
      <label><input type="checkbox" checked={state.descendants} onChange={event => state.changeDescendants(event.target.checked)} disabled={!enabled} /> Highlight descendants</label>
      <button onClick={state.clearSelection} disabled={!state.selection && !state.pinnedEdge && !state.tooltip}>Clear selection</button>
      <button onClick={state.toggleFilter} disabled={!enabled} aria-expanded={state.panel === 'filter'}>Search &amp; Filter</button>
      {state.metadataLoading ? <span role="status">Loading colors…</span> : enabled && state.colorBy && !state.colorsReady
        ? <button onClick={state.retryColors}>Retry colors</button> : null}
    </div>
    {state.panel && width > 0 && height > 0 && <div ref={panelRef} className="track-popover" role="dialog" aria-modal="false"
      aria-labelledby="lorax-popover-title" style={{ left: bounds.left + 8, top: panelTop, width, maxHeight: height }}
      onPointerDown={stop} onClick={stop} onKeyDown={stop}>
      <div className="popover-heading"><h2 id="lorax-popover-title">{state.panel === 'filter' ? 'Search & Filter' : state.panel === 'legend' ? `${state.colorLabel} legend` : state.selection?.kind === 'tip' ? 'Sample details' : 'Tree / edge details'}</h2>
        <button ref={closeRef} aria-label="Close popover" onClick={state.closePanel}>×</button></div>
      {state.panel === 'filter' ? <div className="track-filter"><MemoryRouter><InfoFilter {...filterProps} /></MemoryRouter></div> : state.panel === 'legend' ? <ul className="color-legend">{Object.entries(state.metadataColors).map(([value, color]) =>
        <li key={value}><span className="color-swatch" data-color={color.join(',')} style={{ background: `rgba(${color.slice(0, 3).join(',')},${(color[3] ?? 255) / 255})` }} /><span>{value}</span></li>
      )}</ul> : <Inspector state={state} />}
    </div>}
    {state.tooltip && !state.panel && width > 0 && <HoverTooltip tooltip={state.tooltip} style={{
      minWidth: 0, width, maxWidth: width,
      left: Math.max(bounds.left + 8, Math.min(state.tooltip.x + 12, bounds.right - width - 8)),
      top: Math.max(bounds.top + 8, Math.min(state.tooltip.y + 12, bounds.bottom - 195)),
      maxHeight: Math.max(0, Math.min(185, bounds.bottom - bounds.top - 16)),
    }} />}
  </>;
}

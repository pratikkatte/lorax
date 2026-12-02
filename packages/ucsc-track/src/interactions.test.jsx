import React from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initialColorBy, metadataValue, readPreferences, savePreferences } from './interactionUtils.js';
import { useTrackInteractions } from './useTrackInteractions.jsx';
import { InteractionUI } from './InteractionUI.jsx';

let context;
vi.mock('@lorax/core', async () => {
  const tooltips = await import('../../core/src/components/tooltip/HoverTooltip.jsx');
  return { ...tooltips, HoverTooltip: tooltips.default, useLorax: () => context };
});
const dataset = { id: 'test', assembly: 'hg19', chrom: 'chr20', offset: -1, length: 63025522, chromosomeLength: 63025520, defaultColorBy: 'name' };
const tip = { tree_idx: 10, node_id: 0, node_time: 0 };
const edge = { tree_idx: 10, parent_id: 12, child_id: 0, parent_time: 100, child_time: 0 };
function setup() {
  const deckRef = { current: { clearInteractionHighlights: vi.fn() } };
  const hook = renderHook(props => useTrackInteractions({ deckRef, dataset, revision: 1, enabled: true, ...props }));
  return { ...hook, deckRef };
}
beforeEach(() => {
  const storage = new Map();
  vi.stubGlobal('localStorage', {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
  });
  context = {
    isConnected: true, loraxSid: 'sid', queryDetails: vi.fn().mockResolvedValue({ tree: { interval: [10, 20] }, node: { id: 0 } }),
    selectedColorBy: 'name', setSelectedColorBy: vi.fn(), metadataKeys: ['name', 'super_population'],
    metadataKeysBySource: { population: ['name', 'super_population'] },
    metadataOptionGroups: [{ source: 'population', label: 'Populations', options: [{ key: 'name' }, { key: 'super_population' }] }],
    metadataArrays: { name: { uniqueValues: ['CHB'], indices: [0], nodeIdToIdx: new Map([[0, 0]]) } },
    metadataColors: { name: { CHB: [1, 2, 3, 255] } }, tsconfig: { time_units: 'unknown' },
  };
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('track metadata preferences', () => {
  const config = { metadata_schema: { metadata_keys: ['name', 'super_population', 'sample'] }, default_color_by: 'sample' };
  it('chooses saved valid field, configured field, then the standalone default', () => {
    expect(initialColorBy(config, dataset)).toBe('name');
    savePreferences('test', { colorBy: 'super_population', descendants: false });
    expect(initialColorBy(config, dataset)).toBe('super_population');
    expect(readPreferences('test').descendants).toBe(false);
    savePreferences('test', { colorBy: 'removed' });
    expect(initialColorBy(config, { ...dataset, defaultColorBy: 'removed' })).toBe('sample');
    expect(initialColorBy({}, dataset)).toBeNull();
  });
  it('tolerates unavailable or malformed storage and metadata', () => {
    expect(readPreferences('test', { getItem: () => { throw Error('denied'); } })).toEqual({ colorBy: null, descendants: true });
    expect(metadataValue(context.metadataArrays, 'name', 0)).toBe('CHB');
    expect(metadataValue(context.metadataArrays, 'name', 3)).toBeNull();
    expect(metadataValue({}, 'name', 0)).toBeNull();
  });
  it('persists field and toggle choices without triggering details queries', () => {
    const { result } = setup();
    act(() => result.current.changeColorBy('super_population'));
    expect(context.setSelectedColorBy).toHaveBeenCalledWith('super_population');
    expect(readPreferences('test').colorBy).toBe('super_population');
    act(() => result.current.changeDescendants(false));
    expect(readPreferences('test').descendants).toBe(false);
    expect(context.queryDetails).not.toHaveBeenCalled();
  });
});

describe('track picking and inspector lifecycle', () => {
  it('builds hover tooltips from loaded data only, including missing metadata', () => {
    const { result } = setup();
    act(() => result.current.onTipHover(tip, { x: 5, y: 6 }));
    expect(result.current.tooltip.rows).toContainEqual({ k: 'Population', v: 'CHB' });
    act(() => result.current.onTipHover({ ...tip, node_id: 3 }, { x: 5, y: 6 }));
    expect(result.current.tooltip.rows).toContainEqual({ k: 'Population', v: '—' });
    act(() => result.current.onEdgeHover(edge, { x: 5, y: 6 }));
    expect(result.current.tooltip.title).toBe('Edge');
    expect(context.queryDetails).not.toHaveBeenCalled();
  });
  it('pins edges, preserves pins on dismissal/navigation, and clears explicitly', async () => {
    const { result, rerender, deckRef } = setup();
    await act(async () => result.current.onEdgeClick(edge));
    expect(result.current.pinnedEdge).toEqual(edge);
    act(() => result.current.closePanel());
    rerender({ revision: 2 });
    expect(result.current.pinnedEdge).toEqual(edge);
    act(() => result.current.clearSelection());
    expect(result.current.pinnedEdge).toBeNull();
    expect(result.current.selection).toBeNull();
    expect(deckRef.current.clearInteractionHighlights).toHaveBeenCalled();
  });
  it('ignores superseded and dismissed detail replies', async () => {
    let first, second;
    context.queryDetails.mockImplementationOnce(() => new Promise(resolve => { first = resolve; }))
      .mockImplementationOnce(() => new Promise(resolve => { second = resolve; }));
    const { result } = setup();
    act(() => result.current.onTipClick(tip));
    act(() => result.current.onTipClick({ ...tip, node_id: 1 }));
    await act(async () => first({ node: { id: 0 } }));
    expect(result.current.details).toBeNull();
    act(() => result.current.closePanel());
    await act(async () => second({ node: { id: 1 } }));
    expect(result.current.details).toBeNull();
    expect(result.current.panel).toBeNull();
  });
  it('resets details on disconnect and offers retry after a failed query', async () => {
    context.queryDetails.mockRejectedValueOnce(Error('Unavailable'));
    const { result, rerender } = setup();
    await act(async () => result.current.onTipClick(tip));
    expect(result.current.detailsError).toBe('Unavailable');
    await act(async () => result.current.retryDetails());
    expect(context.queryDetails).toHaveBeenLastCalledWith({ treeIndex: 10, node: 0, comprehensive: true });
    expect(result.current.details.node.id).toBe(0);
    context.isConnected = false;
    rerender({});
    expect(result.current.details).toBeNull();
  });
  it('times out missing replies and ignores their late results', async () => {
    vi.useFakeTimers();
    let resolve;
    context.queryDetails.mockImplementation(() => new Promise(done => { resolve = done; }));
    const { result } = setup();
    act(() => result.current.onTipClick(tip));
    act(() => vi.advanceTimersByTime(20_000));
    expect(result.current.detailsError).toContain('timed out');
    await act(async () => resolve({ node: { id: 0 } }));
    expect(result.current.details).toBeNull();
  });
  it('opens the website filter and retains its sample selection after dismissal', () => {
    function TrackControls() {
      const [searchTerm, setSearchTerm] = React.useState('');
      const [enabledValues, setEnabledValues] = React.useState(new Set(['CHB', 'CEU']));
      Object.assign(context, { searchTerm, setSearchTerm, enabledValues, setEnabledValues });
      const deckRef = React.useRef(null);
      const state = useTrackInteractions({ deckRef, dataset, revision: 1, enabled: true });
      return <InteractionUI state={state} enabled />;
    }
    context.metadataColors.name.CEU = [4, 5, 6, 255];
    render(<TrackControls />);
    const button = screen.getByRole('button', { name: 'Search & Filter' });
    fireEvent.click(button);
    fireEvent.change(screen.getByPlaceholderText('Search...'), { target: { value: 'chb' } });
    expect(screen.queryByText('CEU')).toBeNull();
    fireEvent.click(screen.getByTitle('Remove'));
    expect([...context.enabledValues]).toEqual(['CEU']);
    fireEvent.keyDown(screen.getByPlaceholderText('Search...'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(button);
    expect(screen.getByTitle('Add')).toBeTruthy();
  });
  it('renders grouped controls and a legend that Escape closes', () => {
    function UI() {
      const ref = React.useRef({ clearInteractionHighlights() {} });
      const state = useTrackInteractions({ deckRef: ref, dataset, revision: 1, enabled: true });
      return <InteractionUI state={state} enabled />;
    }
    render(<UI />);
    expect(screen.getByRole('option', { name: 'Population' }).value).toBe('name');
    fireEvent.click(screen.getByRole('button', { name: 'Legend' }));
    expect(screen.getByRole('dialog').textContent).toContain('CHB');
    fireEvent.keyDown(screen.getByRole('button', { name: 'Close popover' }), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

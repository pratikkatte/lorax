import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useGenomicCoordinates } from '../../core/src/hooks/useGenomicCoordinates.jsx';
import { useDeckViews } from '../../core/src/hooks/useDeckViews.jsx';
import { viewConfigForGeometry } from './protocol.js';

afterEach(() => { vi.useRealTimers(); });

describe('embed URL isolation', () => {
  const options = {
    viewState: { target: [50, 0], zoom: [0, 8] }, deckWidth: 100,
    globalBpPerUnit: 10, genomeLength: 10000, tsconfigValue: [200, 400],
  };
  it('disables URL reads and writes while keeping camera conversion and setters working', () => {
    vi.useFakeTimers();
    window.history.replaceState({}, '', '/?genomiccoordstart=700&genomiccoordend=800');
    const spy = vi.spyOn(window.history, 'replaceState');
    const { result, unmount } = renderHook(() => useGenomicCoordinates({ ...options, urlSyncEnabled: false }));
    expect(result.current.genomicCoords).toEqual([200, 400]);
    act(() => { result.current.setGenomicCoords([400, 600]); });
    expect(result.current.genomicCoords).toEqual([400, 600]);
    act(() => vi.advanceTimersByTime(400));
    expect(result.current.genomicCoords).toEqual([0, 1000]);
    expect(spy).not.toHaveBeenCalled();
    expect(window.location.search).toContain('genomiccoordstart=700');
    unmount();
  });
  it('retains standalone URL initialization and writes by default', () => {
    window.history.replaceState({}, '', '/?genomiccoordstart=700&genomiccoordend=800');
    const { result, unmount } = renderHook(() => useGenomicCoordinates(options));
    expect(result.current.genomicCoords).toEqual([700, 800]);
    act(() => { result.current.setGenomicCoords([400, 600]); });
    expect(window.location.search).toContain('genomiccoordstart=400');
    unmount();
  });
  it('forwards URL isolation through the real deck view hook', () => {
    vi.useFakeTimers();
    window.history.replaceState({}, '', '/?genomiccoordstart=700&genomiccoordend=800');
    const spy = vi.spyOn(window.history, 'replaceState');
    const { result, unmount } = renderHook(() => useDeckViews({
      viewConfig: viewConfigForGeometry({ width: 1000, left: 100, dataWidth: 900 }),
      enabledViews: ['ortho', 'genome-info', 'tree-time'], zoomAxis: 'all',
      globalBpPerUnit: 10, genomeLength: 10000, tsconfigValue: [200, 400], urlSyncEnabled: false,
    }));
    act(() => result.current.setDecksize({ width: 1000, height: 360 }));
    act(() => result.current.setGenomicCoords([300, 500]));
    act(() => vi.advanceTimersByTime(400));
    expect(result.current.genomicCoords).toEqual([300, 500]);
    expect(spy).not.toHaveBeenCalled();
    unmount();
  });
});

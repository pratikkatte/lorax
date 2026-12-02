import { useCallback, useEffect, useRef, useState } from 'react';
import { useLorax, formatTooltipTime, getTooltipClientCoords } from '@lorax/core';
import { metadataLabel, metadataValue, readPreferences, savePreferences } from './interactionUtils.js';

const time = value => value == null ? '—' : formatTooltipTime(value);

export function useTrackInteractions({ deckRef, dataset, revision, enabled }) {
  const {
    queryDetails, isConnected, loraxSid, selectedColorBy, setSelectedColorBy,
    metadataKeys, metadataKeysBySource, metadataOptionGroups, metadataArrays,
    metadataColors, metadataLoading, fetchMetadataArrayForKey, tsconfig,
  } = useLorax();
  const [descendants, setDescendants] = useState(() => readPreferences(dataset.id).descendants);
  const [tooltip, setTooltip] = useState(null);
  const [panel, setPanel] = useState(null);
  const [selection, setSelection] = useState(null);
  const [pinnedEdge, setPinnedEdge] = useState(null);
  const [details, setDetails] = useState(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState(null);
  const request = useRef(0);
  const timeout = useRef(null);
  const invalidate = useCallback(() => {
    request.current++;
    window.clearTimeout(timeout.current);
  }, []);
  const closePanel = useCallback(() => {
    invalidate();
    setPanel(null);
    setTooltip(null);
    setDetailsLoading(false);
  }, [invalidate]);
  const clearSelection = useCallback(() => {
    closePanel();
    deckRef.current?.clearInteractionHighlights();
    setPinnedEdge(null);
    setSelection(null);
    setDetails(null);
    setDetailsError(null);
  }, [closePanel, deckRef]);

  useEffect(() => {
    clearSelection();
    return invalidate;
  }, [enabled, isConnected, loraxSid, dataset.id, clearSelection, invalidate]);
  useEffect(() => { setTooltip(null); }, [revision]);
  useEffect(() => {
    if (!enabled || !metadataKeys?.includes(selectedColorBy)) return;
    savePreferences(dataset.id, { colorBy: selectedColorBy, descendants });
  }, [enabled, dataset.id, metadataKeys, selectedColorBy, descendants]);
  useEffect(() => {
    const keyDown = event => {
      if (event.key !== 'Escape') return;
      closePanel();
    };
    window.addEventListener('keydown', keyDown, true);
    return () => window.removeEventListener('keydown', keyDown, true);
  }, [closePanel]);

  const colorSource = metadataKeysBySource?.population?.includes(selectedColorBy) ? 'population' : null;
  const colorLabel = selectedColorBy ? metadataLabel(selectedColorBy, colorSource) : 'Metadata';
  const showTooltip = useCallback((kind, rows, info, event) => {
    if (!enabled || !isConnected) return;
    const point = getTooltipClientCoords(info, event);
    if (point) setTooltip({ kind, title: kind === 'tip' ? 'Sample tip' : 'Edge', rows, ...point });
  }, [enabled, isConnected]);
  const onTipHover = useCallback((tip, info, event) => {
    if (!tip) { setTooltip(current => current?.kind === 'tip' ? null : current); return; }
    showTooltip('tip', [
      { k: 'Tree', v: tip.tree_idx }, { k: 'Node ID', v: tip.node_id },
      { k: 'Node time', v: time(tip.node_time) },
      ...(selectedColorBy ? [{ k: colorLabel, v: metadataValue(metadataArrays, selectedColorBy, tip.node_id) ?? '—' }] : []),
    ], info, event);
  }, [showTooltip, selectedColorBy, metadataArrays, colorLabel]);
  const onEdgeHover = useCallback((edge, info, event) => {
    if (!edge) { setTooltip(current => current?.kind === 'edge' ? null : current); return; }
    showTooltip('edge', [
      { k: 'Tree', v: edge.tree_idx }, { k: 'Parent', v: edge.parent_id },
      { k: 'Parent time', v: time(edge.parent_time) }, { k: 'Child', v: edge.child_id },
      { k: 'Child time', v: time(edge.child_time) },
    ], info, event);
  }, [showTooltip]);

  const loadDetails = useCallback(async next => {
    if (!enabled || !isConnected) return;
    invalidate();
    const sequence = request.current;
    setTooltip(null);
    setSelection(next);
    setPanel('details');
    setDetails(null);
    setDetailsError(null);
    setDetailsLoading(true);
    // A missing reply must not leave the inspector spinning indefinitely.
    timeout.current = window.setTimeout(() => {
      if (request.current !== sequence) return;
      request.current++;
      setDetailsLoading(false);
      setDetailsError('Details request timed out. Please retry.');
    }, 20_000);
    try {
      const data = await queryDetails({
        treeIndex: next.item.tree_idx,
        ...(next.kind === 'tip' ? { node: next.item.node_id, comprehensive: true } : {}),
      });
      if (request.current !== sequence) return;
      if (!data || data.error) throw new Error(data?.error || 'No details were returned.');
      setDetails(data);
    } catch (error) {
      if (request.current === sequence) setDetailsError(error.message || 'Could not load details.');
    } finally {
      if (request.current === sequence) {
        window.clearTimeout(timeout.current);
        setDetailsLoading(false);
      }
    }
  }, [enabled, isConnected, invalidate, queryDetails]);
  const onTipClick = useCallback(tip => {
    if (Number.isInteger(tip?.tree_idx) && Number.isInteger(tip?.node_id)) loadDetails({ kind: 'tip', item: tip });
  }, [loadDetails]);
  const onEdgeClick = useCallback(edge => {
    if (!Number.isInteger(edge?.tree_idx)) return;
    if (descendants) setPinnedEdge(edge);
    loadDetails({ kind: 'edge', item: edge });
  }, [loadDetails, descendants]);
  const changeDescendants = useCallback(value => {
    setDescendants(value);
    savePreferences(dataset.id, { colorBy: selectedColorBy, descendants: value });
    if (!value) {
      deckRef.current?.clearInteractionHighlights();
      setPinnedEdge(null);
    }
  }, [dataset.id, selectedColorBy, deckRef]);
  const changeColorBy = useCallback(key => {
    if (!metadataKeys?.includes(key)) return;
    setTooltip(null);
    setSelectedColorBy(key);
    savePreferences(dataset.id, { colorBy: key, descendants });
  }, [metadataKeys, setSelectedColorBy, dataset.id, descendants]);
  const togglePanel = useCallback(next => {
    closePanel();
    if (panel !== next) setPanel(next);
  }, [panel, closePanel]);

  return {
    descendants, changeDescendants, tooltip, clearTooltip: () => setTooltip(null),
    panel, closePanel, toggleLegend: () => togglePanel('legend'), toggleFilter: () => togglePanel('filter'), selection, pinnedEdge, clearSelection,
    details, detailsLoading, detailsError, retryDetails: () => selection && loadDetails(selection),
    onTipHover, onEdgeHover, onTipClick, onEdgeClick,
    colorBy: selectedColorBy, colorLabel, changeColorBy, metadataOptionGroups,
    metadataKeys: metadataKeys || [], metadataColors: metadataColors?.[selectedColorBy] || {},
    metadataLoading, colorsReady: Boolean(metadataArrays?.[selectedColorBy]),
    retryColors: () => fetchMetadataArrayForKey?.(selectedColorBy),
    timeUnits: tsconfig?.time_units || 'unknown', dataset,
  };
}

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { LoraxProvider, LoraxDeckGL, useLorax, worldToGenomic } from '@lorax/core';
import { message, isMessage, validGeometry, validateDataset, datasetFileRequest, unsupportedReason, toLocal, fromLocal, sameLocus, treeIntervalToLocus, viewConfigForGeometry, SETTLE_MS } from './protocol.js';
import { parentOrigin, validVisibleBounds } from './protocol.js';
import { initialColorBy } from './interactionUtils.js';
import { useTrackInteractions } from './useTrackInteractions.jsx';
import { InteractionUI } from './InteractionUI.jsx';
import { interactionDiagnostics, interactionTargets } from './diagnostics.js';
import './style.css';

let hostOrigin;
try { hostOrigin = parentOrigin(window.location, document.referrer); } catch { hostOrigin = null; }

class ViewerBoundary extends React.Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  render() {
    return this.state.error
      ? <div className="notice" role="alert">Lorax could not render: {this.state.error.message}. <button onClick={() => window.location.reload()}>Retry</button></div>
      : this.props.children;
  }
}

function Track({ packet, visibleBounds }) {
  const { queryFile, handleConfigUpdate, isConnected, loraxSid, globalBpPerUnit, tsconfig } = useLorax();
  const deckRef = useRef(null);
  const latest = useRef(packet);
  latest.current = packet;
  const [loaded, setLoaded] = useState(false);
  const backendFilename = useRef(null);
  const [error, setError] = useState(null);
  const [retry, setRetry] = useState(0);
  const [treeLoading, setTreeLoading] = useState(true);
  const [visibleTrees, setVisibleTrees] = useState([]);
  const [treeColors, setTreeColors] = useState({});
  const [hoveredTreeIndex, setHoveredTreeIndex] = useState(null);
  const polygonOptions = useMemo(() => ({ treeColors }), [treeColors]);
  const treeCount = visibleTrees.length;
  const [sizeTick, setSizeTick] = useState(0);
  const gestureTimer = useRef(null);
  const appliedRevision = useRef(-1);
  const fittedY = useRef(false);
  const dataset = packet.dataset;
  const reason = unsupportedReason(packet.locus, dataset);
  const config = useMemo(() => viewConfigForGeometry(packet.geometry), [packet.geometry]);
  const interactions = useTrackInteractions({ deckRef, dataset, revision: packet.revision, enabled: loaded && !reason });

  useEffect(() => {
    if (!isConnected || !loraxSid) return;
    let cancelled = false;
    setLoaded(false);
    backendFilename.current = null;
    setError(null);
    fittedY.current = false;
    const initial = toLocal(latest.current.locus, dataset);
    queryFile({
      ...datasetFileRequest(dataset),
      ...(initial ? { genomiccoordstart: initial[0], genomiccoordend: initial[1] } : {}),
    }).then(result => {
      if (cancelled) return;
      if (!result?.config) throw new Error('Lorax returned no dataset configuration.');
      if (dataset.file && result.filename && result.filename !== dataset.file) throw new Error('Lorax returned a different chromosome file than requested.');
      if (result.config.genome_length !== dataset.length) throw new Error('Dataset length does not match the configured coordinate mapping.');
      backendFilename.current = result.filename;
      handleConfigUpdate({ ...result.config, default_color_by: initialColorBy(result.config, dataset) }, toLocal(latest.current.locus, dataset), dataset.id);
      setLoaded(true);
    }).catch(e => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [isConnected, loraxSid, queryFile, handleConfigUpdate, dataset.id, dataset.filePath, dataset.project, dataset.file, dataset.length, retry]);

  useEffect(() => {
    window.clearTimeout(gestureTimer.current);
    if (!loaded || reason) return;
    let animation;
    let cancelled = false;
    const apply = () => {
      if (cancelled) return;
      const deck = deckRef.current;
      if (!deck?.coordsReady) { animation = requestAnimationFrame(apply); return; }
      deck.setGenomicCoords(toLocal(packet.locus, dataset));
      appliedRevision.current = packet.revision;
    };
    animation = requestAnimationFrame(apply);
    return () => { cancelled = true; cancelAnimationFrame(animation); };
  }, [packet.revision, loaded, reason, sizeTick, dataset]);

  useEffect(() => () => window.clearTimeout(gestureTimer.current), []);

  const cameraLocus = useCallback(() => {
    const deck = deckRef.current;
    const viewport = deck?.getDeck()?.getViewports()?.find(view => view.id === 'ortho');
    const coords = worldToGenomic(deck?.getViewState()?.ortho, viewport?.width, globalBpPerUnit);
    return coords && fromLocal(coords, latest.current.dataset);
  }, [globalBpPerUnit]);

  const onCameraChange = useCallback(event => {
    if (event.viewId !== 'ortho' || !event.oldViewState) return;
    const before = event.oldViewState;
    const after = event.viewState;
    if (before.target[0] === after.target[0] && before.zoom[0] === after.zoom[0]) return;
    const currentRevision = latest.current.revision;
    window.clearTimeout(gestureTimer.current);
    gestureTimer.current = window.setTimeout(() => {
      const current = latest.current;
      if (current.revision !== currentRevision || appliedRevision.current !== currentRevision) return;
      const next = cameraLocus();
      if (!next || sameLocus(next, current.locus)) return;
      // Snap the local camera to the same legal integer interval sent to UCSC.
      deckRef.current?.setGenomicCoords(toLocal(next, current.dataset));
      window.parent.postMessage(message('navigate', { locus: next, revision: currentRevision }), hostOrigin);
    }, SETTLE_MS);
  }, [cameraLocus]);

  const onResize = useCallback(() => setSizeTick(value => value + 1), []);
  const onTreeLoading = useCallback(loading => {
    setTreeLoading(loading);
    const deck = deckRef.current;
    if (!loading && deck?.treeDataError) setError(String(deck.treeDataError.message || deck.treeDataError));
    if (!loading && !fittedY.current && deck?.treeData?.node_id?.length) {
      const preserve = cameraLocus();
      fittedY.current = Boolean(deck.viewAdjustY());
      // viewAdjustY's fallback resets both axes; never let it override the host X range.
      if (preserve) deck.setGenomicCoords(toLocal(preserve, latest.current.dataset));
    }
  }, [cameraLocus]);


  const onPolygonClick = useCallback(payload => {
    const current = latest.current;
    if (!loaded || unsupportedReason(current.locus, current.dataset) || appliedRevision.current !== current.revision) return;
    const polygon = payload?.polygon || deckRef.current?.polygons?.find(item => item.treeIndex === payload?.treeIndex);
    const target = treeIntervalToLocus([polygon?.intervalLeft, polygon?.intervalRight], current.dataset);
    if (!target) return;
    window.clearTimeout(gestureTimer.current);
    deckRef.current?.setGenomicCoords(toLocal(target, current.dataset));
    if (!sameLocus(target, current.locus)) {
      window.parent.postMessage(message('navigate', { locus: target, revision: current.revision }), hostOrigin);
    }
  }, [loaded]);

  // Read-only diagnostics used by the local smoke test and version report.
  useEffect(() => {
    window.loraxTrack = {
      getInteractionTargets: () => interactionTargets(deckRef.current),
      projectPosition: localPosition => {
        const viewport = deckRef.current?.getDeck()?.getViewports()?.find(view => view.id === 'genome-info');
        return viewport && Number.isFinite(localPosition) && globalBpPerUnit
          ? viewport.x + viewport.project([localPosition / globalBpPerUnit, 0])[0] : null;
      },
      getState: () => {
        const deck = deckRef.current;
        const viewport = deck?.getDeck()?.getViewports()?.find(view => view.id === 'ortho');
        return {
          loaded, connected: isConnected, treeLoading, treeCount, error, reason,
          artifactFormat: tsconfig?.artifact_format ?? null,
          datasetId: dataset.id, filename: backendFilename.current, sampleCount: tsconfig?.num_samples, totalTreeCount: tsconfig?.num_trees,
          intervalBoundaries: Array.from(deck?.localBins?.values() || []).flatMap(bin => [bin.s, bin.e]).filter(Number.isFinite),
          nodeCount: deck?.treeData?.node_id?.length || 0,
          locus: cameraLocus(), hostLocus: packet.locus, revision: packet.revision,
          geometry: packet.geometry,
          viewport: viewport ? { x: viewport.x, width: viewport.width } : null,
          viewState: deck?.getViewState()?.ortho,
          interactions: {
            colorBy: interactions.colorBy, colorsReady: interactions.colorsReady,
            colors: interactions.metadataColors, descendants: interactions.descendants,
            pinnedEdge: interactions.pinnedEdge, selection: interactions.selection,
            ...interactionDiagnostics(deck),
          },
        };
      },
    };
    return () => { delete window.loraxTrack; };
  }, [loaded, isConnected, treeLoading, treeCount, error, reason, cameraLocus, packet, globalBpPerUnit, tsconfig, dataset.id, interactions]);

  if (reason) return <div className="notice" role="status">{reason}</div>;
  if (error) return <div className="notice" role="alert">{error} <button onClick={() => setRetry(value => value + 1)}>Retry</button></div>;
  return <>
    <InteractionUI state={interactions} enabled={loaded && isConnected} visibleBounds={visibleBounds}
      filterProps={{ visibleTrees, treeColors, setTreeColors, hoveredTreeIndex, setHoveredTreeIndex }} />
    {loaded && <div className="track-canvas" onPointerLeave={interactions.clearTooltip}><LoraxDeckGL
      ref={deckRef}
      viewConfig={config}
      onViewStateChange={onCameraChange}
      onResize={onResize}
      onTreeLoadingChange={onTreeLoading}
      onVisibleTreesChange={setVisibleTrees}
      polygonOptions={polygonOptions}
      hoveredTreeIndex={interactions.panel === 'filter' ? hoveredTreeIndex : null}
      onTipHover={interactions.onTipHover}
      onTipClick={interactions.onTipClick}
      onEdgeHover={interactions.onEdgeHover}
      onEdgeClick={interactions.onEdgeClick}
      onPolygonClick={onPolygonClick}
      highlightDescendantsOnHover={interactions.descendants}
      enableTimeAxisWheelPan
      showPolygons
      treeLayersEnabled
    /></div>}
    {(!isConnected || !loaded || treeLoading) && <div className="loading" role="status">
      {!isConnected ? 'Connecting to Lorax…' : !loaded ? 'Loading ARG…' : 'Loading genealogies…'}
    </div>}
  </>;
}

function App() {
  const [visibleBounds, setVisibleBounds] = useState(null);
  const [packet, setPacket] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!hostOrigin) { setError('Cannot verify the UCSC embedding page.'); return; }
    const receive = event => {
      if (event.source !== window.parent || event.origin !== hostOrigin) return;
      if (isMessage(event.data, 'set-viewport')) {
        if (validVisibleBounds(event.data.bounds, window.innerWidth, window.innerHeight)) {
          setVisibleBounds(event.data.bounds);
        }
        return;
      }
      if (!isMessage(event.data, 'set-locus')) return;
      const data = event.data;
      if (!validGeometry(data.geometry) || !Number.isSafeInteger(data.revision)) return;
      try {
        if (data.dataset !== null) validateDataset(data.dataset);
        setPacket(previous => !previous || data.revision >= previous.revision ? data : previous);
        setError(null);
      } catch (e) { setError(e.message); }
    };
    window.addEventListener('message', receive);
    window.parent.postMessage(message('ready'), hostOrigin);
    return () => window.removeEventListener('message', receive);
  }, []);
  if (error) return <div className="notice" role="alert">{error}</div>;
  if (!packet) return <div className="notice">Waiting for the UCSC track display…</div>;
  if (!packet.dataset) return <div className="notice" role="status">This Lorax track has no dataset for {packet.locus ? `${packet.locus.chrom} (${packet.locus.assembly})` : 'this region'}.</div>;
  return <ViewerBoundary key={JSON.stringify([packet.dataset.id, packet.dataset.apiBase])}>
    <LoraxProvider apiBase={packet.dataset.apiBase ?? '/api'} isProd enableConfig enableMetadataFilter urlSyncEnabled={false}>
      <Track packet={packet} visibleBounds={visibleBounds} />
    </LoraxProvider>
  </ViewerBoundary>;
}

createRoot(document.getElementById('root')).render(<App />);

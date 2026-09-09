import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { LoraxProvider, LoraxDeckGL, useLorax, worldToGenomic } from '@lorax/core';
import { message, isMessage, validGeometry, validateDataset, unsupportedReason, toLocal, fromLocal, sameLocus, viewConfigForGeometry, SETTLE_MS } from './protocol.js';
import './style.css';

class ViewerBoundary extends React.Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  render() {
    return this.state.error
      ? <div className="notice" role="alert">Lorax could not render: {this.state.error.message}. <button onClick={() => window.location.reload()}>Retry</button></div>
      : this.props.children;
  }
}

function Track({ packet }) {
  const { queryFile, handleConfigUpdate, isConnected, loraxSid, globalBpPerUnit, tsconfig } = useLorax();
  const deckRef = useRef(null);
  const latest = useRef(packet);
  latest.current = packet;
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(null);
  const [retry, setRetry] = useState(0);
  const [treeLoading, setTreeLoading] = useState(true);
  const [treeCount, setTreeCount] = useState(0);
  const [sizeTick, setSizeTick] = useState(0);
  const gestureTimer = useRef(null);
  const appliedRevision = useRef(-1);
  const fittedY = useRef(false);
  const dataset = packet.dataset;
  const reason = unsupportedReason(packet.locus, dataset);
  const config = useMemo(() => viewConfigForGeometry(packet.geometry), [packet.geometry]);

  useEffect(() => {
    if (!isConnected || !loraxSid) return;
    let cancelled = false;
    setLoaded(false);
    setError(null);
    fittedY.current = false;
    const initial = toLocal(latest.current.locus, dataset);
    queryFile({
      file_path: dataset.filePath,
      ...(initial ? { genomiccoordstart: initial[0], genomiccoordend: initial[1] } : {}),
    }).then(result => {
      if (cancelled) return;
      if (!result?.config) throw new Error('Lorax returned no dataset configuration.');
      if (result.config.genome_length !== dataset.length) throw new Error('Dataset length does not match the configured coordinate mapping.');
      handleConfigUpdate(result.config, toLocal(latest.current.locus, dataset), dataset.id);
      setLoaded(true);
    }).catch(e => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [isConnected, loraxSid, queryFile, handleConfigUpdate, dataset.id, dataset.filePath, dataset.length, retry]);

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
      window.parent.postMessage(message('navigate', { locus: next, revision: currentRevision }), window.location.origin);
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
  const onVisibleTrees = useCallback(trees => setTreeCount(trees.length), []);

  // Read-only diagnostics used by the local smoke test and version report.
  useEffect(() => {
    window.loraxTrack = {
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
          datasetId: dataset.id, sampleCount: tsconfig?.num_samples, totalTreeCount: tsconfig?.num_trees,
          intervalBoundaries: Array.from(deck?.localBins?.values() || []).flatMap(bin => [bin.s, bin.e]).filter(Number.isFinite),
          nodeCount: deck?.treeData?.node_id?.length || 0,
          locus: cameraLocus(), hostLocus: packet.locus, revision: packet.revision,
          geometry: packet.geometry,
          viewport: viewport ? { x: viewport.x, width: viewport.width } : null,
          viewState: deck?.getViewState()?.ortho,
        };
      },
    };
    return () => { delete window.loraxTrack; };
  }, [loaded, isConnected, treeLoading, treeCount, error, reason, cameraLocus, packet, globalBpPerUnit, tsconfig, dataset.id]);

  if (reason) return <div className="notice" role="status">{reason}</div>;
  if (error) return <div className="notice" role="alert">{error} <button onClick={() => setRetry(value => value + 1)}>Retry</button></div>;
  return <>
    {loaded && <LoraxDeckGL
      ref={deckRef}
      viewConfig={config}
      onViewStateChange={onCameraChange}
      onResize={onResize}
      onTreeLoadingChange={onTreeLoading}
      onVisibleTreesChange={onVisibleTrees}
      enableTimeAxisWheelPan
      showPolygons
      treeLayersEnabled
    />}
    {(!isConnected || !loaded || treeLoading) && <div className="loading" role="status">
      {!isConnected ? 'Connecting to Lorax… If the backend is stopped, restart it; the track reconnects automatically.' : !loaded ? 'Loading ARG…' : 'Loading genealogies…'}
    </div>}
  </>;
}

function App() {
  const [packet, setPacket] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    const receive = event => {
      if (event.source !== window.parent || event.origin !== window.location.origin || !isMessage(event.data, 'set-locus')) return;
      const data = event.data;
      if (!validGeometry(data.geometry) || !Number.isSafeInteger(data.revision)) return;
      try {
        validateDataset(data.dataset);
        setPacket(previous => !previous || data.revision >= previous.revision ? data : previous);
        setError(null);
      } catch (e) { setError(e.message); }
    };
    window.addEventListener('message', receive);
    window.parent.postMessage(message('ready'), window.location.origin);
    return () => window.removeEventListener('message', receive);
  }, []);
  if (error) return <div className="notice" role="alert">{error}</div>;
  if (!packet) return <div className="notice">Waiting for the UCSC track display…</div>;
  return <ViewerBoundary key={packet.dataset.id}>
    <LoraxProvider apiBase="/api" isProd enableConfig urlSyncEnabled={false}>
      <Track packet={packet} />
    </LoraxProvider>
  </ViewerBoundary>;
}

createRoot(document.getElementById('root')).render(<App />);

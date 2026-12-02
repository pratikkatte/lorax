// Read-only snapshots of the actual rendered layers, used by browser tests.
function renderData(viewer) {
  return viewer?.getDeck()?.props.layers?.find(layer => layer?.id === 'main-trees')?.props.renderData;
}
export function interactionDiagnostics(viewer) {
  const data = renderData(viewer);
  return {
    tipCount: data?.tipCount || 0,
    descendantEdgeCount: data?.descendantEdgeIndices?.length || 0,
    matchingEdgeCount: data?.matchingEdgeIndices?.length || 0,
    descendantTipCount: data?.highlightData?.filter(item => item.kind === 'descendant-tip').length || 0,
  };
}
export function interactionTargets(viewer) {
  const deck = viewer?.getDeck();
  const viewport = deck?.getViewports()?.find(view => view.id === 'ortho');
  const data = renderData(viewer);
  if (!viewport || !data) return { tips: [], edges: [], polygons: [] };
  const canvas = deck.canvas.getBoundingClientRect();
  const project = position => {
    const [x, y] = viewport.project(position);
    return { x: canvas.left + viewport.x + x, y: canvas.top + viewport.y + y };
  };
  const visible = point => point.x > canvas.left + viewport.x + 8 && point.x < canvas.left + viewport.x + viewport.width - 8
    && point.y > canvas.top + viewport.y + 8 && point.y < canvas.top + viewport.y + viewport.height - 8;
  const tips = [];
  const seenPixels = new Set();
  for (let index = 0; index < (data.tipData?.length || 0) && tips.length < 80; index++) {
    const tip = data.tipData[index];
    const point = project(tip.position);
    const key = `${Math.round(point.x / 8)},${Math.round(point.y / 8)}`;
    if (!visible(point) || seenPixels.has(key)) continue;
    seenPixels.add(key);
    tips.push({ ...tip, ...point, color: Array.from(data.tipColors.slice(index * 4, index * 4 + 4)) });
  }
  const edges = [];
  const edgeTrees = new Map();
  for (const edge of data.edgeData || []) {
    const key = `${edge.parent_id}:${edge.child_id}`;
    if (!edgeTrees.has(key)) edgeTrees.set(key, new Set());
    edgeTrees.get(key).add(edge.tree_idx);
  }
  for (let index = 0; index < (data.edgeData?.length || 0) && edges.length < 100; index++) {
    const start = data.pathStartIndices[index];
    const end = data.pathStartIndices[index + 1];
    if (end - start < 2) continue;
    // Midpoint of the vertical segment avoids the crowded sample-tip baseline.
    const a = project([data.pathPositions[(end - 2) * 2], data.pathPositions[(end - 2) * 2 + 1]]);
    const b = project([data.pathPositions[(end - 1) * 2], data.pathPositions[(end - 1) * 2 + 1]]);
    const point = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (!visible(point) || Math.hypot(a.x - b.x, a.y - b.y) < 12) continue;
    const edge = data.edgeData[index];
    edges.push({ ...edge, ...point, matchingTrees: edgeTrees.get(`${edge.parent_id}:${edge.child_id}`).size });
  }
  return {
    tips, edges,
    polygons: (viewer.polygons || []).map(polygon => ({
      treeIndex: polygon.treeIndex, interval: [polygon.intervalLeft, polygon.intervalRight],
      vertices: polygon.vertices.map(([x, y]) => ({ x: canvas.left + viewport.x + x, y: canvas.top + viewport.y + y })),
    })),
  };
}

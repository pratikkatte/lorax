import { formatPosition, treeIntervalToLocus } from './protocol.js';

const preferenceKey = id => `lorax.ucsc.interactions.v1:${id}`;
export function readPreferences(id, storage) {
  try {
    const value = JSON.parse((storage || window.localStorage).getItem(preferenceKey(id)) || '{}');
    return {
      colorBy: typeof value?.colorBy === 'string' ? value.colorBy : null,
      descendants: typeof value?.descendants === 'boolean' ? value.descendants : true,
    };
  } catch { return { colorBy: null, descendants: true }; }
}
export function savePreferences(id, value) {
  try { window.localStorage.setItem(preferenceKey(id), JSON.stringify(value)); } catch { /* optional storage */ }
}
export function initialColorBy(config, dataset) {
  const keys = config.metadata_schema?.metadata_keys || [];
  return [readPreferences(dataset.id).colorBy, dataset.defaultColorBy, config.default_color_by, 'sample', keys[0]]
    .find(key => key && keys.includes(key)) || null;
}
export function metadataValue(arrays, key, nodeId) {
  const array = arrays?.[key];
  const index = array?.nodeIdToIdx?.get(nodeId);
  if (index === undefined) return null;
  return array.uniqueValues?.[array.indices?.[index]] ?? null;
}
export function metadataLabel(key, source) {
  if (source === 'population' && key === 'name') return 'Population';
  return String(key).replaceAll('_', ' ').replace(/\b\w/g, c => c.toUpperCase());
}
export function displayedInterval(interval, dataset) {
  const locus = treeIntervalToLocus(interval, dataset);
  return locus ? formatPosition(locus) : 'Outside dataset coverage';
}

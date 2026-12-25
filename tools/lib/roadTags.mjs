// Význam značek OSM na silnici: směr, pruhy a chodníky (sdílí stavba dlaždic a silničního grafu).
import { WAY } from '../../src/data/roadCodec.mjs';

export const CAR = new Set(['motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link', 'unclassified', 'residential', 'living_street', 'service', 'service_minor']);
const SIDEWALK_DEFAULT = new Set(['primary', 'secondary', 'tertiary', 'residential', 'unclassified']);

export function onewayOf(t, cls) {
  const o = t.oneway;
  if (o === 'yes' || o === '1' || o === 'true') return 1;
  if (o === '-1' || o === 'reverse') return -1;
  if (o === 'no') return 0;
  if (t.junction === 'roundabout' || t.junction === 'circular') return 1;
  if (cls === 'motorway' || cls === 'motorway_link') return 1;
  return 0;
}

export function sidewalks(t, cls) {
  const val = (v) => v === 'yes' || v === 'both' || v === 'left' || v === 'right';
  let l, r;
  const s = t.sidewalk ?? t['sidewalk:both'];
  if (s !== undefined) {
    l = s === 'both' || s === 'left' || s === 'yes';
    r = s === 'both' || s === 'right' || s === 'yes';
  } else if (t['sidewalk:left'] !== undefined || t['sidewalk:right'] !== undefined) {
    l = val(t['sidewalk:left']) || t['sidewalk:left'] === undefined && false;
    r = val(t['sidewalk:right']);
  } else l = r = SIDEWALK_DEFAULT.has(cls);
  return (l ? WAY.SIDEWALK_L : 0) | (r ? WAY.SIDEWALK_R : 0);
}

export function lanesOf(t, cls, oneway) {
  const n = parseInt(t.lanes, 10);
  if (n > 0 && n < 16) return n;
  if (!CAR.has(cls) && cls !== 'busway') return 0;
  if (oneway) return ['motorway', 'trunk', 'primary'].includes(cls) ? 2 : 1;
  return ['motorway', 'trunk'].includes(cls) ? 4 : 2;
}

/** Přechod podle OSM: true = výslovně bez značení, false = značený, null = OSM to neuvádí. */
export function unmarkedCrossing(t) {
  const m = t['crossing:markings'];
  if (m !== undefined) return m === 'no';
  if (t.crossing === undefined) return null;
  return ['unmarked', 'informal', 'no'].includes(t.crossing);
}

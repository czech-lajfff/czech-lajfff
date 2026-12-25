/** Numeric value parsed from an OSM maxspeed tag, in km/h. */
export function parseMaxspeed(value) {
  if (value == null || value === '') return undefined;
  const s = String(value).toLowerCase();
  if (s === 'walk' || s === 'cz:walk') return 6;
  if (s.includes('living_street')) return 20;
  if (s.includes('urban')) return 50;
  if (s.includes('rural')) return 90;
  if (s.includes('motorway')) return 130;
  const m = s.replace(',', '.').match(/-?\d+(\.\d+)?/);
  if (!m) return undefined;
  const n = parseFloat(m[0]);
  if (!n || n <= 0) return undefined;
  return Math.round(s.includes('mph') ? n * 1.609 : n);
}

/**
 * Statutory default used by the Prague game map when an OSM maxspeed tag is absent.
 * It is intentionally separate from the traffic simulation's desired speed.
 */
export function defaultRoadLimit(roadClass, motorroad = false) {
  if (motorroad || roadClass === 'motorway' || roadClass === 'motorway_link') return 80;
  if (roadClass === 'living_street' || roadClass === 'pedestrian') return 20;
  return 50;
}

/** OSM's posted limit takes precedence; otherwise use the statutory in-town default. */
export function legalRoadLimit(maxspeed, roadClass, motorroad = false) {
  return Math.min(130, parseMaxspeed(maxspeed) ?? defaultRoadLimit(roadClass, motorroad));
}

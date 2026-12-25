// Povrch podle OSM; nehádat materiál ze sportu ani nemalovat garáž na střechu.
const LAND = new Set(['industrial', 'railway', 'construction', 'brownfield', 'allotments']);
export function groundArea(t) {
  if (t.building || t['building:part'] || t.indoor === 'yes' || t.location === 'underground' || Number(t.layer) < 0 || (t.bridge && t.bridge !== 'no')) return null;
  if (t.leisure === 'pitch') {
    if (t.surface === 'artificial_turf') return 'pitch_turf';
    if (['clay', 'tartan', 'rubber'].includes(t.surface)) return t.surface === 'clay' ? 'pitch_clay' : 'pitch_rubber';
    if (['asphalt', 'concrete', 'paved', 'acrylic'].includes(t.surface)) return 'pitch_hard';
    if (['sand', 'gravel', 'dirt/sand', 'fine_gravel', 'compacted', 'ground', 'dirt'].includes(t.surface)) return 'pitch_sand';
    return 'pitch';
  }
  if (t.amenity === 'grave_yard' || t.landuse === 'cemetery') return 'cemetery';
  if (t.amenity === 'parking') {
    if (t.parking && !['surface', 'uncovered'].includes(t.parking)) return null;
    if (['gravel', 'fine_gravel', 'compacted', 'ground', 'dirt', 'unpaved'].includes(t.surface)) return 'parking_gravel';
    if (t.surface === 'grass') return 'grass';
    return 'parking';
  }
  return LAND.has(t.landuse) ? t.landuse : null;
}

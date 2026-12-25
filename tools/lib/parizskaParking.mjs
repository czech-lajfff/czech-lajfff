import { geomToPts } from './outline.mjs';

// OSM mapuje pásy zvlášť, nikoli parking:*:orientation na ose. Rozsah a natočení viz
// docs/visuals/parizska-kolma-stani.md. Souřadnice pocházejí výhradně z prosincového snímku.
export const PARIZSKA_BANDS = [
  { way: 4353653, side: 1, id: 1318191533, facing: 1, degrees: 45 },
  { way: 4353653, side: 1, id: 1318191537, facing: 1, degrees: 45 },
  { way: 4353653, side: -1, id: 1318191534, facing: -1, degrees: 45 },
  { way: 4353797, side: 1, id: 1318191532, facing: 1, observed: 'perpendicular' },
  { way: 4353797, side: -1, id: 1318191531, facing: -1, degrees: 45, observed: 'diagonal' },
];
export const PARIZSKA_DATE = '2026-12-01T00:00:00Z';

export function parizskaParking(...sources) {
  const ids = new Set(PARIZSKA_BANDS.map(b => b.id)), mapped = new Map();
  for (const elements of sources) for (const el of elements) {
    if (el.type === 'way' && ids.has(el.id)) mapped.set(el.id, el);
  }
  const byWay = new Map();
  for (const { way, side, id, facing, observed, degrees } of PARIZSKA_BANDS) {
    const el = mapped.get(id), t = el?.tags;
    if (t?.amenity !== 'parking' || t.parking !== 'street_side' || el.geometry?.length < 4 || !el.geometry || !el.nodes?.length || el.nodes[0] !== el.nodes.at(-1)) continue;
    const orientation = t.orientation ?? observed;
    if (!['parallel', 'diagonal', 'perpendicular'].includes(orientation)) continue;
    const list = byWay.get(way) ?? [];
    list.push({ side, orientation, facing, degrees: orientation === 'diagonal' ? degrees : undefined, ring: geomToPts(el.geometry) });
    byWay.set(way, list);
  }
  return byWay;
}

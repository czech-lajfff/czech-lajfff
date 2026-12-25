import polygonClipping from 'polygon-clipping';
import { localRoofs, meshes } from '../../src/data/iprPreciseCut.mjs';
import { asPolygon, boundaryOffset, clipRegion, clipTriangle, crossTrackOffset, multiArea, overlap, projectedFootprint, roadFootprint, triangulateFace } from './geometry.mjs';
import { iprToLocal } from './projection.mjs';

export const BUILDING_TILE = [-4, -1];
// Výřez sahá za přední řadu budov, aby šlo posoudit i sousední a sloučené kandidáty.
export const BUILDING_BOUNDS = [-1710, -180, -1510, -95];
export const PRAHA1_BUILDING_BATCHES = [
  { tile: [-3, -1], bounds: [-1565, -210, -1310, -39] },
  { tile: [-3, 0], bounds: [-1500, -60, -1120, 160] },
  { tile: [-2, 0], bounds: [-1080, -10, -812, 270] },
  { tile: [-1, 0], bounds: [-600, -100, 100, 600] },
  { tile: [-2, -1], bounds: [-870, -530, -630, -290] },
  { tile: [-5, 0], bounds: [-2600, -100, -1900, 600] },
];
export const BRIDGE_BOUNDS = [1060, -1225, 1205, -660];

// Jen severní fronta Nerudovy pro pilot. Slot je aplikační klíč, nezávislý na ID zdrojů.
export const BUILDINGS = [
  { slot: 1, id: 6336726 }, { slot: 2, id: 182671154 }, { slot: 3, id: 182671142 },
  { slot: 4, id: 182671150 }, { slot: 5, id: 182671133 }, { slot: 6, id: 2432482 },
  { slot: 7, id: 182671143, exclude: 'Palác na okraji pilotu, ponechán jako kontrolní soused.' },
];
export const BRIDGES = [
  { slot: 21, section: 'jižní', iprId: 1000515, ids: [4819574, 170577485] },
  { slot: 22, section: 'severní', iprId: 1000547, ids: [115327085, 115327095, 142816858, 170577483, 488348629,
    904580034, 904677924, 995250142, 1080841064, 1245678637, 1245678638] },
];

const TYPE = { Strecha: 1, Detail: 2, Most: 3 };

const ringSources = new Set([...localRoofs, ...meshes].filter(s => s.rings).map(s => s.rings));

export function prepareObjects(faces, datum) {
  const groups = new Map(), converted = new Map();
  const shells = new Map(localRoofs.filter(s => s.shell).map(s => [s.shell, []]));
  for (const f of faces) {
    shells.get(f.id)?.push(f);
    const wall = f.type === 'Stena';
    const kind = Object.hasOwn(TYPE, f.type) ? TYPE[f.type] : undefined;
    if (!kind && !wall) continue;
    if (!groups.has(f.id)) groups.set(f.id, { id: f.id, dates: new Set(), faces: [], walls: [], invalid: [] });
    const object = groups.get(f.id);
    object.dates.add(f.date);
    if (shells.has(f.id)) {
      object.shell = shells.get(f.id);
      object.datum = datum;
    }
    try {
      const rings = f.rings.map(r => r.map(p => {
        const key = p.join(',');
        if (!converted.has(key)) converted.set(key, iprToLocal(p, datum));
        return converted.get(key);
      }));
      if (wall) {
        // Podklad pro řez D168. Běžný průmět stěn ztrácí patu a korunu.
        if ((f.id === 73920 && [50445, 50450, 50451, 50452].includes(f.record)) ||
            (f.id === 79284 && f.record === 43012))
          (object.stepWalls ??= []).push([f.record, f.rings]);
        for (const ring of rings) object.walls.push([...ring, ring[0]].map(([x, , z]) => [x, z]));
      } else {
        // Párování používá nezměněný průmět. Pro vlastní převod
        // uchováme také původní prstence před volbou úhlopříček.
        if (kind === 1 && ringSources.has(f.id)) {
          object.datum = datum;
          (object.roofRings ??= []).push(f.rings);
        }
        for (const points of triangulateFace(rings)) object.faces.push({ kind, points });
      }
    } catch (e) {
      object.invalid.push({ record: f.record, type: f.type, reason: e.message });
    }
  }
  return [...groups.values()].sort((a, b) => a.id - b.id).map(o => {
    const triangle = o.faces.filter(f => f.kind !== TYPE.Detail).map(f => f.points);
    const dates = [...o.dates].sort();
    return { ...o, dates, footprint: projectedFootprint(triangle) };
  });
}

const points = (p) => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
export const buildingFootprint = b => [[asPolygon(points(b.p))[0][0], ...(b.holes ?? []).map(h => asPolygon(points(h))[0][0])]];

export function chooseMatch(candidates, { minIou, maxOffset, minGap, expected }) {
  const scored = candidates.filter(x => x.iou > 0).sort((a, b) => b.iou - a.iou || a.id - b.id);
  const [best, second] = scored;
  let status = 'rejected', reason;
  if (!best) reason = 'Žádný geometrický překryv.';
  else if (expected !== undefined && best.id !== expected) reason = 'Nejlepší překryv má jiné než doložené ID IPR.';
  else if (best.iou < minIou || best.offset === null || best.offset > maxOffset) reason = 'Překryv nebo odstup nesplnil mez.';
  else if (second && best.iou - second.iou < minGap) {
    status = 'ambiguous';
    reason = 'Příliš malý odstup skóre dalších kandidátů.';
  } else {
    status = 'accepted';
    reason = 'Jednoznačný překryv a odstup.';
  }
  return { status, reason, candidates: scored.slice(0, 3) };
}

function score(footprint, objects, compare = overlap) {
  if (!multiArea(footprint)) throw new Error('Prázdný referenční půdorys.');
  return objects.map(o => ({ id: o.id, ...compare(footprint, o.footprint) }));
}

// Zachovat všechny konkurenty. Dvojice s disjunktními obálkami mají vždy IoU 0.
function box(shape) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [outer] of shape) for (const [x, z] of outer) {
    b[0] = Math.min(b[0], x);
    b[1] = Math.min(b[1], z);
    b[2] = Math.max(b[2], x);
    b[3] = Math.max(b[3], z);
  }
  return b;
}

export function matchBuildings(records, objects, selection = BUILDINGS) {
  const byId = new Map(records.map(b => [b.id, b]));
  const byObject = new Map(objects.map(o => [o.id, o]));
  const bounds = objects.map(o => box(o.footprint));
  const rows = selection.map(({ slot, id, exclude, iprId }) => {
    const b = byId.get(id);
    if (!b) throw new Error(`V herní dlaždici chybí pilotní budova OSM ${id}.`);
    const footprint = buildingFootprint(b);
    const [x0, z0, x1, z1] = box(footprint);
    const nearby = objects.filter((_, i) => {
      const [a, b, c, d] = bounds[i];
      return a <= x1 && b <= z1 && c >= x0 && d >= z0;
    });
    const match = chooseMatch(score(footprint, nearby), { minIou: 0.65, maxOffset: 3, minGap: 0.15, expected: iprId });
    for (const candidate of match.candidates) {
      const object = byObject.get(candidate.id);
      candidate.roofEdgeOffset = boundaryOffset(object.footprint.flat(1), footprint);
      candidate.wallOffset = boundaryOffset(object.walls ?? [], footprint);
    }
    if (exclude) Object.assign(match, { status: 'rejected', reason: exclude });
    return { slot, osmIds: [id], name: b.name, ...match };
  });
  for (const row of rows.filter(r => r.status === 'accepted')) {
    if (rows.some(other => other !== row && other.candidates[0]?.id === row.candidates[0].id &&
      other.candidates[0].iou >= 0.50)) {
      Object.assign(row, { status: 'ambiguous', reason: 'Jednu střechu si nárokuje více obrysů OSM.' });
    }
  }
  return rows;
}

function compareBridge(road, model) {
  const { iou } = overlap(road, model);
  return { iou, offset: iou ? crossTrackOffset(road, model) : null };
}

export function matchBridges(records, objects, selection = BRIDGES) {
  const byId = new Map(records.map(b => [b.id, b]));
  return selection.map(({ slot, section, iprId, ids }) => {
    const branches = ids.map(id => byId.get(id));
    if (branches.some(r => !r?.bridge || r.tunnel)) throw new Error(`V herních datech chybí větev mostu (${section}).`);
    return {
      slot, osmIds: ids, name: section,
      ...chooseMatch(score(roadFootprint(branches), objects, compareBridge), { minIou: 0.55, maxOffset: 4, minGap: 0.15, expected: iprId }),
    };
  });
}

export function acceptedObjects(matches, objects) {
  const byId = new Map(objects.map(o => [o.id, o]));
  return matches.flatMap(row => {
    if (row.status !== 'accepted') return [];
    const o = byId.get(row.candidates[0].id);
    const invalid = o.invalid.filter(f => f.type === 'Strecha' || f.type === 'Most');
    if (invalid.length) {
      Object.assign(row, { status: 'rejected', reason: 'Neplatná geometrie nosné plochy.', invalid });
      return [];
    }
    const { secondIprId: second, clip, part } = row.candidates[0];
    if (part) {
      // Díl D183: jen plochy v oblasti dílu, oblasti dílů téhož objektu jsou disjunktní.
      const faces = clipRegion(o.faces, part);
      // Průmět dílu z průmětu celku. Sjednocení střepů po ořezu polygon-clipping nemusí sestavit.
      return [{ slot: row.slot, ...o, faces, part, whole: o.footprint, footprint: polygonClipping.intersection(o.footprint, part) }];
    }
    if (clip) {
      // Ořez D182: jen plochy v obdélníku obrysu, přesný ořez provede fitIprRoof.
      const faces = o.faces.flatMap(({ kind, points }) => clipTriangle(points, clip).map(p => ({ kind, points: p })));
      return [{ slot: row.slot, ...o, faces, clip,
        footprint: projectedFootprint(faces.filter(f => f.kind === TYPE.Strecha).map(f => f.points)) }];
    }
    if (second === undefined) return [{ slot: row.slot, ...o }];
    const other = byId.get(second);
    if (!other || other === o || other.invalid.length || o.invalid.length) throw new Error('Neúplná dvojice IPR.');
    return [{ slot: row.slot, ...o, second: { id: other.id, dates: other.dates },
      footprint: projectedFootprint([...o.faces, ...other.faces].filter(f => f.kind === TYPE.Strecha).map(f => f.points)),
      faces: [...o.faces, ...other.faces], walls: [...o.walls, ...other.walls] }];
  });
}

// Jediný herní obrys, dvě úplná ID_BUD. Důkaz se vztahuje na původní
// PolygonZ včetně Stena a detailů, ještě před převodem a kvantováním.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import pc from 'polygon-clipping';
import { multiArea, overlap } from './geometry.mjs';
import { buildingFootprint, chooseMatch } from './pilot.mjs';

const proofs = new Map([
  [1941, {
    osm: 179176517, ids: [72652, 72873], sheet: '56-1',
    outline: '864f2c4f8dcb4ba802ffc64b44002d9bcc45fc1f782c4f5a9c9d4cdd7187beec',
    sources: ['17100446974bffd0d859424e3246a2eaa6006f4096aed9328d448b91892db17e',
      '78141d51a80fa24121eb39e0a6e293359d3462dca8a92ab51b22b01c2c75505a'],
  }],
  [4384, {
    osm: 182783342, ids: [77694, 77740], sheet: '57-1',
    outline: 'a94bd9b5c33764989ada2c3124d38d17231158004cad9f9ba0964180988f4b1c',
    sources: ['100cf810580e81918a70478af3c7ba133dff497dc6fc2d37f497fd8d0f7d4086',
      '02846e466f0027defc0ee61b0c737bd31088c3c34e07f4e683985887c6c1a255'],
  }],
  [426, {
    osm: 5627951, ids: [86875, 87184], sheet: '57-1',
    outline: 'bf48c310e0e0225b32cd2da0b4abdf2d0122f4cf1966d7d341470bfffcaf160b',
    sources: ['52096590677f53589d8bed5b0bb530762572f5878546830bae4fec236f77f6ac',
      'e89561ed7dd784144d642440d27bae57139f4e014a0ba1c81e55d627267652af'],
  }],
  [1588, {
    osm: 12535545, ids: [97611, 97681], sheet: '57-2',
    outline: '5bc14a6f322b434ff4bf416c13e6751902999d58d604a1ce2b070fb32110420f',
    sources: ['24152497853c6b15370030f923f885853000e6775b826d2d5ae28aa8e54d4c84',
      '9491a9eea46759426cfaeb24ea57970f8e907600050c4a21cbcbc1c3e862ea54'],
  }],
  [4630, {
    osm: 34686456, ids: [77939, 77977], sheet: '58-1',
    outline: '561868c96cb2e8e86fe552a4f163c2805ad0bbb71c0d9e56b5e8a91dd005c7b7',
    sources: ['9ffcadac8b040377bed990e62a56483ea1678ab646b2b608b10118f497ffe383',
      'f07312613a1cf2fb0c2676721f60d8d8c7923e8d131d5f1629dce40e0f14d0f8'],
  }],
  [4631, {
    osm: 570947097, ids: [77556, 77949], sheet: '58-1',
    outline: '8c30d5f09c08e3fae8d9d32df175a17047f70bcbaf9335a2a84ea93c358d1a48',
    sources: ['b6c9fadc2ae8b8c5a2c4a2fc6926743e44865ef21356634439511cca1cded0bd',
      '2603f31f4d8618243321e3e4402232ada6368ce580d98565048f3be5f6928adf'],
  }],
]);
const sha = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');

export function verifyCompounds(selection, records) {
  for (const { slot, id, iprId, secondIprId } of selection) {
    const p = proofs.get(slot);
    if (!p && secondIprId === undefined) continue;
    assert(p && id === p.osm && iprId === p.ids[0] && secondIprId === p.ids[1], 'Změněná dvojice IPR.');
    for (const [i, source] of p.ids.entries()) {
      const rows = records.filter(f => f.id === source).map(f => [f.id, f.record, f.type, f.date, f.rings]);
      assert.equal(sha(rows.sort((a, b) => a[1] - b[1])), p.sources[i], 'Změněné stěny nebo střecha IPR.');
    }
  }
}

// Původní kóty a vazbu Stena–Strecha dokládají otisky PolygonZ výše.
// Po projekci musí zůstat protisměrný úsek stěn s totožnými konci
// a na každé straně odpovídající hrana krytiny.
function eaves(o) {
  const edges = new Set();
  for (const f of o.faces) if (f.kind === 1) {
    const xy = f.points.map(([x, , z]) => [x, z].join());
    xy.forEach((v, i) => edges.add([v, xy[(i + 1) % 3]].sort().join(';')));
  }
  return o.walls.flatMap(r => r.slice(1).flatMap((b, i) => {
    const a = r[i];
    return a.join() !== b.join() && edges.has([a.join(), b.join()].sort().join(';')) ? [[a.join(), b.join()]] : [];
  }));
}

export function matchCompound(building, input, parts, singles) {
  const [a, b] = parts;
  assert(a && b && a.id !== b.id && !a.invalid.length && !b.invalid.length, 'Neúplné objekty IPR.');
  const other = new Set(eaves(b).map(([p, q]) => q + ';' + p));
  assert(eaves(a).some(([p, q]) => other.has(p + ';' + q)), 'Chybí společná stěna IPR.');
  const shape = pc.union(a.footprint, b.footprint);
  assert(shape.length === 1 && multiArea(pc.intersection(a.footprint, b.footprint)) === 0, 'Nesouvislé nebo překryté střechy.');
  const target = buildingFootprint(building);
  const group = { id: a.id, secondIprId: b.id, ...overlap(target, shape) };
  // singles obsahuje první tři z úplné soutěže. Každý člen se jí
  // zúčastnil sám a při výpočtu náskoku zůstává soupeřem sjednocení.
  const result = chooseMatch([...singles, group], { minIou: .65, maxOffset: 3, minGap: .15 });
  assert(result.status === 'accepted' && result.candidates[0] === group, 'Nejednoznačné sjednocení IPR.');
  for (const rec of input) if (rec !== building) {
    const rival = buildingFootprint(rec);
    for (const s of [a.footprint, b.footprint, shape]) {
      assert(overlap(rival, s).iou < .50, 'Dvojí nárok na objekt IPR.');
    }
  }
  return result;
}

export function matchApprovedCompound(row, building, input, objects, singles) {
  const p = proofs.get(row.slot);
  assert(p && p.osm === row.id && !row.exclude && p.ids[0] === row.iprId && p.ids[1] === row.secondIprId);
  const outline = [building.p, ...(building.holes ?? [])].map(r => Array.from(r, c => Math.round(c * 10) / 10));
  assert.equal(sha(outline), p.outline, 'Změněný obrys OSM.');
  const parts = p.ids.map(id => {
    const sources = objects.filter(o => o.id === id);
    assert(sources.length === 1 && sources[0].sheet === p.sheet, 'Nejednoznačný zdroj IPR.');
    return sources[0];
  });
  return matchCompound(building, input, parts, singles);
}

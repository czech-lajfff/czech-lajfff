import { crossings, eaves, paired, meshes, additions, patches, localRoofs } from '../../src/data/iprPreciseCut.mjs';
import { roofFile } from '../lib/ipr-catalog.mjs';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import pc from 'polygon-clipping';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { collectIprLodNeighbours, restoreIprLodSeams } from '../../src/world/iprLodSeams';
import { fitIprRoof } from '../../src/world/iprRoof';
import { IPR_LOW_EAVE } from '../../src/world/facade';
import { buildLodGeometry } from '../../src/world/buildingGeometry';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { sampleHeight } from '../../src/world/heightfield';
import { cross, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { coverage } from '../../tools/ipr-3d/roof-overlap.mjs';

const read = f => Uint8Array.from(readFileSync('public/data/' + f)).buffer;
const registry = JSON.parse(readFileSync('src/data/iprBuildingTiles.json'));
const terrain = decodeTerrain(read('terrain.bin'));
const lod = decodeLod(read('world/lod.bin')).tiles;
const polygon = b => [b.p, ...(b.holes ?? [])].map(ring =>
  Array.from({ length: ring.length / 2 }, (_, i) => [ring[i * 2], ring[i * 2 + 1]]));

// Průnik smí zůstat tam, kde se domy překrývaly už v detailu nebo v přehledu.
// Plochu navíc porovnáváme s pruhem šířky jednoho kroku Float32 podél
// obvodu průniku. Žádné takové zaokrouhlení nepovolí nový samostatný styk.
function supported(current, detail, previous) {
  if (!current.length) return true;
  if (!detail.length && !previous.length) return false;
  const extra = multiArea(pc.difference(current, detail, previous));
  const points = current.flat(2);
  const step = 2 ** (Math.floor(Math.log2(Math.max(...points.flat().map(Math.abs)))) - 23);
  let length = 0;
  for (const ring of current.flat()) for (let i = 1; i < ring.length; i++) {
    length += Math.hypot(ring[i][0] - ring[i-1][0], ring[i][1] - ring[i-1][1]);
  }
  return extra <= length * step;
}

it('nepřijme nový průnik ani přemístěný menší průnik', () => {
  const box = (x, width) => [[[[x,0],[x+width,0],[x+width,1],[x,1],[x,0]]]];
  expect(supported(box(500, .00001), [], [])).toBe(false);
  expect(supported(box(500, .2), [], box(501, 2))).toBe(false);
  expect(supported(box(500, .2), box(500, .2), [])).toBe(true);
});

it.each([
  [-1, -1, 214, 214], [0, 0, 2528, 2529],
  [-4, -1, 4543, 4543],
  [0, 0, 2532, 2533], [0, 0, 2531, 2531], [1, 0, 1332, 1332], [-3, 0, 4041, 4042],
  [0, 0, 2530, 2530], [-1, -1, 216, 216],
  [1, 0, 1331, 1331], [-3, 0, 4040, 4040],
  [-2, -1, 4385, 4385],
  [-2, 0, 4132, 4132], [-2, 0, 4133, 4134], [-5, 0, 4629, 4629],
  [-3, -1, 3916, 3916],
  [0, 1, 1243, 1243],
  [-3, -1, 3915, 3915],
  [-3, -1, 3914, 3914], [-3, 0, 4039, 4039],
  [1, -1, 2403, 2403], [-1, -1, 215, 215],
  [-3, -1, 3913, 3913],
  [-3, 0, 4038, 4038],
  [-3, -1, 3912, 3912],
  [-3, -1, 3911, 3911],
  [1, -1, 2402, 2402],
  [-3, 0, 4037, 4037],
  [1, -1, 2401, 2401],
  [-3, 1, 424, 424],
  [-4, 0, 1817, 1817],
  [-1, -1, 211, 213], [0, 0, 2526, 2527],
  [-3, -1, 3909, 3910], [-3, 0, 4034, 4036], [0, 0, 2525, 2525], [1, 0, 1329, 1330],
  [-4, -1, 4542, 4542],
  [-5, -1, 804, 804],
  [-1, -1, 207, 210], [-1, 0, 4348, 4349], [0, 0, 2523, 2524], [1, -1, 2399, 2400],
  [-2, 1, 653, 653],
  [-4, -1, 4538, 4538],
  [-1, 2, 2854, 2854],
  [0, 1, 1235, 1235],
  [0, 2, 1582, 1584],
  [-3, -1, 3908, 3908],
  [-1, -1, 202, 206],
  [1, -1, 2396, 2398],
  [-3, 0, 4032, 4033],
  [-2, 0, 4129, 4130],
  [-1, 0, 4345, 4347],
  [0, 0, 2518, 2521],
  [1, 0, 1325, 1328],
  [1, 1, 1443, 1443],
  [-5, -1, 803, 803],
  [-4, -1, 4541, 4541],
  [0, 0, 2522, 2522],
  [-3, 1, 423, 423],
  [1, 1, 1444, 1445],
  [-2, 0, 4131, 4131],
  [0, 1, 1240, 1242],
  [-4, -1, 4540, 4540],
  [-3, -1, 3906, 3907],
  [-3, 0, 4031, 4031],
  [-4, -1, 4539, 4539],
  [0, 2, 1585, 1587],
  [1, -1, 2394, 2395],
  [0, 1, 1236, 1239],
  [-3, 1, 422, 422],
  [0, 1, 1234, 1234],
  [1, -1, 2393, 2393],
  [0, 0, 2517, 2517],
  [-4, -1, 4536, 4537],
  [-3, -1, 3905, 3905],
  [-3, 0, 4030, 4030],
  [0, 1, 1232, 1233],
  [0, 2, 1581, 1581],
  [1, -1, 2388, 2392],
  [1, 0, 1324, 1324],
  [-4, -1, 4532, 4535],
  [-2, -1, 4383, 4383],
  [0, 0, 2516, 2516],
  [1, -1, 2386, 2387],
  [1, 0, 1323, 1323],
  [1, 1, 1441, 1442],
  [2, -2, 3074, 3074], [2, -2, 3075, 3076],
  [2, 0, 2695, 2696],
  [-4, -1, 4531, 4531],
  [1, -1, 2380, 2385],
  [1, 0, 1320, 1322],
  [0, 1, 1229, 1231],
  [-4, -1, 4530, 4530],
  [-2, -1, 4382, 4382],
  [-3, 0, 4029, 4029],
  [-2, 0, 4127, 4128],
  [0, 0, 2515, 2515],
  [0, 1, 1227, 1228],
  [1, -1, 2376, 2379],
  [1, 0, 1315, 1319],
  [1, 1, 1440, 1440],
  [-4, -1, 4527, 4529], [1, 0, 1305, 1314], [1, -1, 2372, 2375], [1, 1, 1439, 1439],
])('D90–148 %i/%i: krytí skutečného obrysu a sousedé po společném osazení', (tx, tz, first, last) => {
  const f = 't_' + tx + '_' + tz + '.bin';
  const details = decodeTile(read('world/' + f)).buildings.filter(b => !isHiddenBuilding(b));
  const far = lod.find(t => t.tx === tx && t.tz === tz).buildings.filter(b => !isHiddenBuilding(b));
  const data = decodeIprTile(read('ipr-3d/' + roofFile(f)), tx, tz);
  const rows = registry[f].filter(r => r.slot <= last);
  const selected = rows.filter(r => r.slot >= first);
  expect(selected).toHaveLength(last - first + 1);
  function overview(entries) {
    const ids = new Set(entries.map(r => r.id));
    const owners = details.filter(b => ids.has(b.id));
    const houses = new Map(owners.map(b => [b.id, b]));
    const paths = restoreIprLodSeams(far, collectIprLodNeighbours(details, owners), houses);
    return far.map(b => houses.get(b.id) ?? { ...b, p: paths.get(b.id) ?? b.p, holes: paths.courtyards?.get(b.id) });
  }
  const old = overview(rows.filter(r => r.slot < first)), now = overview(rows);
  for (const { id, slot } of selected) {
    const rec = details.find(b => b.id === id), i = now.indexOf(rec);
    expect(i).toBeGreaterThanOrEqual(0);
    const shape = polygon(rec);
    const base = Math.min(...shape[0].map(([x,z]) => sampleHeight(terrain, x, z)));
    const roof = fitIprRoof(rec, data.get(slot), base);
    if (slot === 4540 || slot === 3906 || slot === 3907 || slot === 4031) {
      const faces = data.get(slot);
      const plate = faces.find(f => f.kind === 1);
      expect(fitIprRoof(rec, [...faces, plate], base)).toBeNull();
      expect(fitIprRoof(rec, faces, roof.eave - IPR_LOW_EAVE + .01)).toBeNull();
    }
    // Dolní hranice délek skutečných krátkých výplní v obou LOD.
    const lengths = {
      85310: [.00014], 585682844: [.00051], 30789603: [.00051],
      30475796: [.00033, .00064], 390952689: [.00060], 31773694: [.00086],
    }[id];
    if (lengths) {
      for (const joins of [roof.joins, roof.farJoins]) {
        const length = j => Math.hypot(j.b[0] - j.a[0], j.b[2] - j.a[2]);
        for (const min of lengths) {
          expect(joins.some(j => length(j) > min && length(j) < min + .00001)).toBe(true);
        }
        for (const j of joins) {
          expect(joins.some(q => q !== j && Math.hypot(q.a[0] - j.b[0], q.a[2] - j.b[2]) < 1e-8)).toBe(true);
        }
      }
    }
    if (id === 31777130) {
      // Výsledek původní záložní cesty po vyčerpání fronty polygon-clipping,
      // včetně obou LOD, výplní a všech stupňů před převodem na Float32.
      expect(createHash('sha256').update(JSON.stringify(roof)).digest('hex'))
        .toBe('d4815a021a80d6897cbf2b1b96a8ae4b5332804ef75f980a410ed180d67e87ad');
    }
    for (const faces of [roof.near, roof.far]) {
      const { gap, outside, overlap } = coverage(faces, [shape.map(r => [...r, r[0]])]);
      expect(gap + outside + overlap).toBeLessThan(.01);
      expect(faces.every(t => cross(t)[1] > 0 && cross(t.map(p => p.map(Math.fround)))[1] > 0)).toBe(true);
    }
  }
  // Kontrolujeme i nově obnovené sousedy vůči dalším domům, nejen
  // samotnou dvojici střecha–soused. Původní přehled již zahrnuje starší IPR.
  for (const [i, rec] of now.entries()) {
    if (!selected.some(r => r.id === rec.id) && rec.p === old[i].p) continue;
    const shape = polygon(rec), id = rec.id;
    const actual = details.find(d => d.id === id);
    const xs = shape[0].map(p => p[0]), zs = shape[0].map(p => p[1]);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
    for (const [j, b] of now.entries()) {
      if (j === i) continue;
      const otherShape = polygon(b);
      if (otherShape[0].every(([x]) => x < minX) || otherShape[0].every(([x]) => x > maxX) ||
          otherShape[0].every(([,z]) => z < minZ) || otherShape[0].every(([,z]) => z > maxZ)) continue;
      const current = pc.intersection(shape, otherShape);
      if (!current.length) continue;
      const other = details.find(o => o.id === b.id);
      const detail = other && actual ? pc.intersection(polygon(actual), polygon(other)) : [];
      const previous = pc.intersection(polygon(old[i]), polygon(old[j]));
      expect(supported(current, detail, previous), id + ' / ' + b.id).toBe(true);
    }
  }
});

it.each([
  [1, 0, [30774546], [30774548]],
  [0, 0, [5117185], [12549432]],
  [0, 0, [173673094], [12551120]],
  [-3, 0, [29169206], [60023, 60025, 60027]],
  [0, 0, [173673013], [173673083, 173673133, 7098181, 1316953086]],
  [-2, 0, [36975861], [36975859]],
  [0, 1, [31516049], [31515653, 31515649, 31515656, 31515648, 31515645, 31515644]],
  [-3, -1, [77397], [77395, 77396]],
  [-3, -1, [29112562], [29112560, 29112565, 73235, 29112561, 5651358]],
  [-3, -1, [73472], [30765458, 30765447, 73474]],
  [-3, 0, [29169102, 29169107], [29169097, 29169101, 5651360]],
  [-3, 0, [29169102], [29169097, 29169101, 29169107, 5651360]],
  [1, -1, [158484394], [158483749, 158484393, 158483772]],
  [1, -1, [36733869, 36733872, 179172296], [35101816, 36733871, 161469, 179172300]],
  [-3, -1, [74162], [74161]],
  [-3, 0, [30790254], [30790252, 30790253]],
  [-3, 0, [30325783], [30325784]],
  [-3, -1, [4440724], [31616520]],
  [-3, -1, [26426952], [26426954]],
  [1, -1, [36746187], [36746180]],
  [-1, -1, [37086978], [37086980]], [-1, 0, [2850989], [2437983, 173673056]],
  [-4, -1, [140575], [42742293]],
  [0, 2, [31513597], [31513596]],
  [0, 2, [31514843], [31514845]],
  [0, 1, [27909228, 27909225], [27909223, 27916535, 27916536]],
  [0, 0, [34114710], [34114709]],
  [0, 1, [5912240], [27851227]],
  [-4, -1, [31616665], [430503887]],
  [1, -1, [179176530], [179176484]],
  [1, -1, [556379477], [179173610]],
  [-4, -1, [628001627], [1052956887]],
  [1, -1, [2390721], [179172302]],
  [-4, -1, [86198], [86200]],
  [1, -1, [36733869, 36733872], [35101816, 179172296, 36733871, 161469, 179172300]],
  [1, -1, [179172291, 179172304, 179172311], [35329644]],
  [1, 0, [27124730], [27124725]],
  [1, 0, [30001434], [66554, 1175032343]],
  [1, 0, [30763914], [274501592]],
  [0, 1, [27851035], [27851037, 556379484]],
  [0, 1, [27909228], [27909223, 27916535, 27916536, 27909225]],
])('D92–143 %i/%i obnoví skupinu %j včetně dvorů jen při úplné shodě obou vrstev', (tx, tz, ids, neighbours) => {
  const file = 't_' + tx + '_' + tz + '.bin';
  const all = decodeTile(read('world/' + file)).buildings;
  const far = lod.find(t => t.tx === tx && t.tz === tz).buildings;
  const owners = all.filter(b => ids.includes(b.id));
  const active = new Map(owners.map(b => [b.id, b]));
  const source = collectIprLodNeighbours(all, owners);
  const paths = restoreIprLodSeams(far, source, active);
  const first = neighbours[0];
  const rejects = (coarse, details, roofs = active) => {
    const restored = restoreIprLodSeams(coarse, details, roofs);
    expect(neighbours.some(id => restored.has(id))).toBe(false);
  };
  // I vzdálenější sousedé a poslední vlastník musí být ověřeni před
  // obnovou první hrany. Pořadí záznamů v obou vrstvách nerozhoduje.
  const reversed = collectIprLodNeighbours(all.slice().reverse(), owners.slice().reverse());
  const back = restoreIprLodSeams(far.slice().reverse(), reversed, new Map([...active].reverse()));
  for (const id of neighbours) {
    expect(back.get(id)).toEqual(paths.get(id));
    expect(back.courtyards?.get(id)).toEqual(paths.courtyards?.get(id));
  }
  for (const id of ids) rejects(far, source, new Map([...active].filter(([key]) => key !== id)));
  const last = neighbours[neighbours.length - 1];
  rejects(far, collectIprLodNeighbours(all.filter(b => b.id !== last), owners));
  rejects(far.map(b => b.id === last ? { ...b, p: b.p.slice(2) } : b), source);
  rejects(far.filter(b => b.id !== first), source);
  rejects([...far, far.find(b => b.id === first)], source);
  rejects(far.map(b => b.id === first ? { ...b, p: b.p.slice(2) } : b), source);
  rejects(far, collectIprLodNeighbours([...all, { ...all[0], id: first + 2 ** 32 }], owners));
  rejects(far, collectIprLodNeighbours(all.map(b => b.id === first ? { ...b, p: b.p.slice(2) } : b), owners));

  const bin = decodeIprTile(read('ipr-3d/' + file), tx, tz);
  const level = b => Math.min(...polygon(b)[0].map(([x,z]) => sampleHeight(terrain, x, z)));
  const roofs = new Map(owners.map(rec => {
    const base = level(rec), slot = registry[file].find(r => r.id === rec.id).slot;
    return [rec.id, { rec, base, iprRoof: fitIprRoof(rec, bin.get(slot), base) }];
  }));
  for (const id of neighbours) {
    const rec = all.find(b => b.id === id);
    if (id === 26426954) {
      // Pouze původní vrchol 9 mezi kotvami 8 a 10.
      const previous = [...far.find(b => b.id === id).p];
      expect(previous).toEqual([...rec.p.slice(0, 2), ...rec.p.slice(8, 18), ...rec.p.slice(20, 22)]);
      previous.splice(12, 0, ...rec.p.slice(18, 20));
      expect([...paths.get(id)]).toEqual(previous);
      expect(rec.holes ?? []).toHaveLength(0);
      continue;
    }
    expect(paths.get(id)).toEqual(rec.p);
    expect(paths.courtyards.get(id)).toEqual(rec.holes ?? []);
    if (!rec.holes?.length) continue;
    rejects(far, collectIprLodNeighbours(all.map(b => b === rec ? { ...b, holes: [] } : b), owners));
    // Dům první v bufferu. Za čtveřicemi vrcholů stěn následuje kryt,
    // včetně všech otvorů. Zkoušíme skutečný výstup přehledového workeru.
    const list = [id, ...ids, ...neighbours.filter(n => n !== id)].map(k => {
      const b = far.find(h => h.id === k);
      return { b, base: level(b), tx, tz };
    });
    const g = buildLodGeometry(list, undefined, true, roofs, source);
    const shape = polygon(rec), n = shape.flat().length;
    const top = i => [g.position[3*i], g.position[3*i+2]];
    const triangles = [];
    for (let i = 6*n; i < g.index.length && g.index[i] < 5*n; i += 3) {
      const [a,b,c] = Array.from(g.index.slice(i, i + 3), top);
      expect((b[0]-a[0])*(c[1]-a[1]) - (c[0]-a[0])*(b[1]-a[1])).toBeLessThan(0);
      triangles.push([[a,b,c,a]]);
    }
    const cap = pc.union(...triangles);
    expect(multiArea(pc.xor(cap, shape))).toBeLessThan(1e-8);
    let at = 0;
    for (const ring of shape) for (const [i, a] of ring.entries()) {
      const b = ring[(i+1) % ring.length];
      expect(top(at)).toEqual(a);
      expect(top(at+1)).toEqual(b);
      expect(g.position[3*at+1]).toBeLessThan(g.position[3*(at+2)+1]);
      at += 4;
    }
  }
});

// Přesah nemá druhého vlastníka. Ani při vypnutí libovolného BIN
// nesmí osazený dům zasáhnout do nové části protějšího půdorysu.
it.each([crossings, eaves, paired, meshes, additions, patches, localRoofs].map(batch => [batch]))('zachová přes hranice styky v obou LOD i se záložním sousedem', batch => {
  const tiles = new Map();
  function states(tx, tz) {
    const file = 't_' + tx + '_' + tz + '.bin';
    if (tiles.has(file)) return tiles.get(file);
    const detail = decodeTile(read('world/' + file)).buildings.filter(b => !isHiddenBuilding(b));
    const coarse = lod.find(t => t.tx === tx && t.tz === tz).buildings.filter(b => !isHiddenBuilding(b));
    const ids = new Set(registry[file].map(r => r.id));
    const added = new Set(batch.map(c => c.slot));
    const old = new Set(registry[file].filter(r => !added.has(r.slot)).map(r => r.id));
    function overview(selected) {
      const owners = detail.filter(b => selected.has(b.id));
      const active = new Map(owners.map(b => [b.id, b]));
      const paths = restoreIprLodSeams(coarse, collectIprLodNeighbours(detail, owners), active);
      return coarse.map(b => active.get(b.id) ?? { ...b, p: paths.get(b.id) ?? b.p, holes: paths.courtyards?.get(b.id) });
    }
    const result = [detail, overview(old), overview(ids), coarse];
    tiles.set(file, result);
    return result;
  }
  for (const { tx, tz, x, z, slot, segments } of batch) {
    if (!segments) continue;
    const file = 't_' + tx + '_' + tz + '.bin';
    const { id } = registry[file].find(r => r.slot === slot);
    const [detail, old, active, fallback] = states(tx, tz).map(list => list.find(b => b.id === id));
    expect(active).toBe(detail);
    const shape = polygon(detail);
    const xs = shape[0].map(p => p[0]), zs = shape[0].map(p => p[1]);
    const [near, prior, far, plain] = states(x, z);
    for (const list of [near, far, plain]) {
      for (const b of list) {
        if (b.id === id) throw new Error('Druhý vlastník ' + id);
        const other = polygon(b);
        if (other[0].every(([u]) => u < Math.min(...xs)) || other[0].every(([u]) => u > Math.max(...xs)) ||
            other[0].every(([,v]) => v < Math.min(...zs)) || other[0].every(([,v]) => v > Math.max(...zs))) continue;
        const face = near.find(h => h.id === b.id);
        const earlier = list === far ? prior.find(h => h.id === b.id) : b;
        const original = pc.intersection(shape, polygon(face));
        for (const owner of [active, fallback]) {
          const previous = pc.intersection(polygon(owner === active ? old : fallback), polygon(earlier));
          const current = pc.intersection(polygon(owner), other);
          const corner = slot === 653 && b.id === 32122021;
          const generali = slot === 1242 && b.id === 31776142;
          if ((corner || generali) && owner === active && list !== near) {
            // D105 a D123 přebírají přesný detail místo opsaného obdélníku. V rohu
            // zůstane totožný styk jako dříve při prolnutí
            // detailu s přehledem souseda, i když soused IPR nenačte.
            expect(original).toEqual([]);
            expect(current).toEqual(pc.intersection(shape, polygon(earlier)));
            expect(multiArea(current)).toBeCloseTo(generali ? 5.00975 : 2.87388, 5);
            expect(multiArea(previous)).toBeCloseTo(generali ? 28.74039 : 5.58754, 5);
            const extra = pc.difference(current, previous);
            expect(extra).toHaveLength(1);
            expect(extra[0]).toHaveLength(1);
            const [a, tip, c, end] = extra[0][0];
            expect(extra[0][0]).toHaveLength(4);
            expect(end).toEqual(a);
            // Na skutečném obvodu je klín užší než půlkrok obrysu OSM.
            const length = Math.max(...[[a, tip], [tip, c], [c, a]].map(([p, q]) =>
              Math.hypot(p[0] - q[0], p[1] - q[1])));
            expect(2 * multiArea(extra) / length).toBeLessThan(.05);
          } else {
            expect(supported(current, original, previous), id + ' / ' + b.id).toBe(true);
          }
        }
      }
    }
  }
});

it('D143 na Truhlářské zmenší starý styk a zachová jeho přesný rozsah z detailu', () => {
  const all = decodeTile(read('world/t_1_-1.bin')).buildings;
  const far = lod.find(t => t.tx === 1 && t.tz === -1).buildings;
  const house = all.find(b => b.id === 158484394);
  const paths = restoreIprLodSeams(far, collectIprLodNeighbours(all, [house]), new Map([[house.id, house]]));
  const contact = rows => pc.intersection(...[158483749, 158484395].map(id => polygon(rows.find(b => b.id === id))));
  const prior = contact(far);
  const restored = contact(far.map(b => paths.has(b.id) ? { ...b, p: paths.get(b.id) } : b));
  // Samotný přehled D70 by odmítl i malý trojúhelník obsažený v původním detailu.
  expect(multiArea(pc.difference(restored, prior))).toBeCloseTo(.000553925, 8);
  expect(multiArea(restored)).toBeLessThan(multiArea(prior));
  expect(pc.xor(restored, contact(all))).toEqual([]);
});

// npx vite-node tests/offline/novy-svet-okna.mjs --ipr=/…/out1
// Zkušební výstup #620 čteme mimo registr hry. Datový podklad © IPR Praha,
// obrysy © přispěvatelé OpenStreetMap. Postup a licence: docs/IPR-NOVY-SVET-OKNA.md.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Ray, Triangle, Vector3 } from 'three';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry, markShopEdges } from '../../src/world/buildingGeometry';
import { bayCount, floorCount, FLOOR_H, MIN_WINDOW_WALL, STREET_FLAG } from '../../src/world/facade';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';

const dir = process.argv.find(a => a.startsWith('--ipr='))?.slice(6);
assert.ok(dir, 'Chybí --ipr=/…/out1 z dočasného převodu #620.');
const tile = tileFile(-5, -1), bytes = readFileSync(dir + '/' + tile);
const sha = data => createHash('sha256').update(data).digest('hex');
assert.equal(sha(bytes), '09cd6aa9f1666c58cb19b09f83ec909161e38bccc600def6e7c9ceeddb139a9d');
const links = JSON.parse(readFileSync(dir + '/osm-links.json'));
const roofs = bindIprBuildingTile(decodeIprTile(Uint8Array.from(bytes).buffer, -5, -1),
  new Map([[30, 42743899], [31, 42743900]]), links.buildings);
assert.equal(roofs.size, 2);
const read = file => readFileSync('public/data/' + file);
assert.equal(sha(read('world/' + tile)), links.sources['world/' + tile]);
const terrain = decodeTerrain(read('terrain.bin'));
const height = (x, z) => sampleHeight(terrain, x, z);
const world = decodeTile(read('world/' + tile));
const far = decodeLod(read('world/lod.bin')).tiles.find(t => t.tx === -5 && t.tz === -1);
const ids = [42743898, 42743899, 42743900, 42743901];

function levels(p) {
  const hs = Array.from({ length: p.length / 2 }, (_, i) => height(p[2*i], p[2*i+1]));
  return [Math.min(...hs), Math.max(...hs)];
}

function house(id, active) {
  const rec = world.buildings.find(b => b.id === id);
  const [base, max] = levels(rec.p);
  const info = { rec, base, top: max + rec.h, streetHeight: height };
  markShopEdges([info], world.pois);
  if (active && roofs.has(id)) {
    info.iprRoof = fitIprRoof(rec, roofs.get(id), base);
    assert.ok(info.iprRoof);
  }
  const b = far.buildings.find(b => b.id === id);
  const [low, high] = levels(b.p);
  const block = { b: { ...b, h: b.h + (high - low) }, base: low, tx: -5, tz: -1 };
  return {
    rec, lod0: buildTileGeometry([info], () => false),
    lod1: buildLodGeometry([block], height, true, info.iprRoof && new Map([[id, info]])),
  };
}

function triangles(g) {
  const faces = [];
  for (let i = 0; i < g.index.length; i += 3) {
    const vertices = [0, 1, 2].map(j => {
      const k = g.index[i + j];
      return { p: new Vector3().fromArray(g.position, 3*k), n: new Vector3().fromArray(g.normal, 3*k),
        fac: Array.from(g.extra.subarray(4*k, 4*k+4)) };
    });
    const tri = new Triangle(...vertices.map(v => v.p));
    const normal = tri.getNormal(new Vector3());
    for (const v of vertices) assert.ok(normal.dot(v.n) > 0, 'Vinutí proti normále');
    faces.push({ vertices, tri, normal });
  }
  return faces;
}

// Sutherland–Hodgman: řežeme přímo interpolované atributy trojúhelníků.
// Bod = [s od ulice, y, u, v, výška chodníku nad patou].
function clip(poly, ...planes) {
  for (const f of planes) poly = poly.flatMap((p, i) => {
    const q = poly[(i + 1) % poly.length], a = f(p), b = f(q);
    const out = a >= 0 ? [p] : [];
    if (a*b < 0) out.push(p.map((x, k) => x + (q[k] - x)*a/(a-b)));
    return out;
  });
  return poly;
}

function area(poly) {
  return Math.abs(poly.reduce((sum, [s, y], i) => {
    const [t, h] = poly[(i + 1) % poly.length];
    return sum + s*h - t*y;
  }, 0)) / 2;
}

function bounds(values) {
  return [Math.min(...values), Math.max(...values)];
}

// Specializace makeMaterial pro obyčejné stěny této řady, nikoli odhad
// z polohy okapu. Na každé z nich je nad přízemím nanejvýš jedno patro.
function windows(face, lod, sAt) {
  const { vertices } = face;
  const poly = vertices.map(({ p, n, fac: [u, v, , code] }) => {
    const rise = Math.floor(Math.max(0, -code) / STREET_FLAG) * .25;
    return [sAt(p), p.y, lod ? p.x*n.z - p.z*n.x : u, v, rise];
  });
  if (lod) {
    // makeLodMaterial: pouze v noci; geometrická hranice masky před AA,
    // detailní mřížka lev=0. Sloučení vzdálených buněk závisí na kameře.
    const [lo, hi] = bounds(poly.map(p => p[2]));
    const cells = [];
    for (let i = Math.floor(lo/3.1); i <= Math.floor(hi/3.1); i++) {
      for (let j = 20; j <= 22; j++) {
        const pane = clip(poly, p => .2*3.1 - (p[2] - (i+.5)*3.1), p => .2*3.1 + (p[2] - (i+.5)*3.1),
          p => p[1] - (j+.21)*3.4, p => (j+.79)*3.4 - p[1]);
        if (area(pane) > 1e-8) cells.push([`noc ${i}/${j}`, pane]);
      }
    }
    return cells;
  }
  const len = vertices[0].fac[2];
  if (!len) {
    assert.ok(vertices.every(v => v.fac[1] === -1)); // PLAIN: výplň nad okapem
    return [];
  }
  const heights = vertices.map(({ fac: [, , w, code] }) => {
    assert.ok(w === len && w >= MIN_WINDOW_WALL && w < 5);
    return code < 0 ? (-code % STREET_FLAG)*.05 : code;
  });
  const H = heights[0], fh = H - FLOOR_H;
  assert.ok(heights.every(h => h < 7 && Math.abs(h - H) < 1e-5));
  assert.equal(floorCount(H), 1);
  const count = bayCount(len), bay = len / count, panes = [];
  for (let i = 0; i < count; i++) {
    const center = (i+.5)*bay;
    if (i !== Math.floor(count/2)) { // místo prostředního okna kreslí shader dveře
      panes.push([`přízemí ${i}`, clip(poly, p => p[2]-center+.5, p => center+.5-p[2],
        p => p[3]-p[4]-1.2, p => 2.7-p[3]+p[4])]);
    }
    if (fh >= 1.4) {
      const scale = Math.min(fh, 3.9)/FLOOR_H;
      panes.push([`patro ${i}`, clip(poly, p => p[2]-center+.59, p => center+.59-p[2],
        p => p[3]-FLOOR_H-.85*scale, p => FLOOR_H+2.75*scale-p[3],
        p => FLOOR_H+.70*scale-3.6-p[4])]);
    }
  }
  return panes;
}

// První zásah líce, ne průsečík nekonečné roviny.
function hit(from, target, faces) {
  const ray = new Ray(from, target.clone().sub(from).normalize());
  let best = Infinity;
  for (const { tri } of faces) {
    const p = ray.intersectTriangle(tri.a, tri.b, tri.c, true, new Vector3());
    if (p) best = Math.min(best, p.distanceTo(from));
  }
  return best;
}

function audit(pair, levels) {
  const row = pair.map((b, i) => ({ ...b, lod0: b['lod' + levels[i]] }));
  const [cut] = partyWalls(row);
  assert.ok(cut.exact && cut.lod0.length);
  const { length, towardB: [nx, nz] } = cut;
  const [start, end] = [cut.from, cut.to].sort((a, b) => a[1] - b[1]);
  const dx = (end[0]-start[0])/length, dz = (end[1]-start[1])/length;
  const point = (s, y) => new Vector3(start[0]+s*dx, y, start[1]+s*dz);
  const sAt = p => (p.x-start[0])*dx + (p.z-start[1])*dz;
  const axis = new Vector3(nx, 0, nz);
  const sides = row.map((b, i) => {
    const faces = triangles(b.lod0);
    const walls = faces.filter(f => f.vertices.every(({ p }) =>
      Math.abs((p.x-start[0])*nx + (p.z-start[1])*nz) < .0005));
    assert.ok(walls.length >= 2 && walls.every(f => f.normal.dot(axis)*(i ? -1 : 1) > .999));
    return { faces, walls };
  });
  const faces = sides.flatMap(side => side.faces);
  const steps = [], cuts = [];
  let rays = 0;
  for (const { state, from, to } of cut.lod0) {
    assert.ok(['shoda', 'krytý'].includes(state));
    const a = start === cut.from ? from.s : length - from.s;
    const b = start === cut.from ? to.s : length - to.s;
    cuts.push({ a, b, from, to });
    steps.push(from.step, to.step);
    if (Math.abs(a-b) < .001) continue;
    const s = (a+b)/2;
    const [low, high] = bounds(from.y.map((y, i) => (y+to.y[i])/2));
    // Pod oběma střechami: dva protilehlé líce. V pásu: právě jeden.
    // Nad oběma profily: nic. Testujeme i správné odmítnutí rubu.
    for (const y of [low-.1, ...(high-low > .002 ? [(low+high)/2] : []), high+.1]) {
      const target = point(s, y);
      for (const sign of [-1, 1]) {
        const d = hit(target.clone().addScaledVector(axis, sign*.01), target, faces);
        const i = sign > 0 ? 0 : 1;
        const expected = y < (from.y[i]+to.y[i])/2;
        assert.equal(Math.abs(d-.01) < .0005, expected, JSON.stringify({ target, sign, d, levels }));
        rays++;
      }
    }
  }
  const masks = sides.map(({ walls }, i) => {
    const groups = new Map();
    for (const wall of walls) for (const [key, pane] of windows(wall, levels[i], sAt)) {
      if (!groups.has(key)) groups.set(key, { full: [], exposed: [] });
      const { full, exposed } = groups.get(key);
      if (area(pane) < 1e-8) continue;
      full.push(pane);
      for (const { a, b, from, to } of cuts) {
        const y = from.y[1-i], slope = (to.y[1-i]-y)/(b-a);
        const part = clip(pane, p => p[0]-Math.min(a,b), p => Math.max(a,b)-p[0],
          p => p[1]-y-slope*(p[0]-a));
        if (area(part) > 1e-8) exposed.push(part);
      }
    }
    return Object.fromEntries([...groups].map(([key, { full, exposed }]) => {
      const summary = pieces => {
        if (!pieces.length) return null;
        const points = pieces.flat();
        const s = bounds(points.map(p => p[0])), y = bounds(points.map(p => p[1]));
        return { area: pieces.reduce((a, p) => a+area(p), 0), s, y,
          envelope: s.map((t, j) => point(t, y[j]).toArray()),
          // Střed obálky může ležet přesně na hraně šikmé střechy.
          // Průměr vrcholů největší konvexní části je uvnitř.
          witness: pieces.reduce((a, b) => area(a) > area(b) ? a : b)
            .reduce((v, [t, h], _, poly) => v.addScaledVector(point(t, h), 1/poly.length), new Vector3()).toArray() };
      };
      return [key, { full: summary(full), exposed: summary(exposed) }];
    }));
  });
  const profile = cuts.map(({ a, b, from, to }) => ({ a, b, low: from.y, high: to.y }));
  return { start, end, step: bounds(steps), rays, masks, profile };
}

const report = {};
for (const mode of ['main', 'davka']) {
  const row = ids.map(id => house(id, mode === 'davka'));
  const sections = {};
  for (const i of [0, 1, 2]) {
    const pair = row.slice(i, i+2);
    for (const levels of [[0,0], [0,1], [1,0], [1,1]]) {
      sections[`${81+i}/${82+i}:${levels.join('')}`] = audit(pair, levels);
    }
  }
  // Ověření proti skutečným indexům workeru včetně vinutí, normál a aFac.
  const hashes = ['lod0', 'lod1'].map((lod, i) => row.flatMap(b => triangles(b[lod]).map(({ vertices }) =>
    sha(JSON.stringify(vertices.flatMap(({ p, n, fac }) => [...p.toArray(), ...n.toArray(), ...(i ? [] : fac)]))))));
  report[mode] = { sections, hashes };
}
console.log(JSON.stringify(report, (_, v) => typeof v === 'number' ? +v.toFixed(7) : v, 2));

// Regrese nálezu, nikoliv souhlas s vydáním. --strict je brána bez nových
// odkrytých oken v LOD0, která má nad neopravenou dvojicí selhat.
const strict = process.argv.includes('--strict');
const blockers = [];
for (const [mode, { sections }] of Object.entries(report)) {
  for (const [label, { masks }] of Object.entries(sections)) {
    const [pair, levels] = label.split(':');
    const active = mode === 'davka';
    const i = Number(pair.slice(0, 2)) - 81;
    const higher = (active ? [1, 1, 0] : [0, 0, 1])[i];
    const night = levels[higher] === '1';
    const visible = Object.values(masks[higher]).filter(m => m.exposed);
    assert.ok(Object.values(masks[1-higher]).every(m => !m.exposed));
    if (strict && active && !night) {
      for (const { exposed } of visible) blockers.push({ label, envelope: exposed.envelope });
    } else {
      const expected = night ? (active ? [2, 1, 3] : [2, 1, 2]) : (active ? [1, 0, 2] : [0, 0, 0]);
      assert.equal(visible.length, expected[i], mode + ' ' + label);
    }
  }
}
assert.deepEqual(blockers, [], 'Odkrytá okna LOD0 na společných stěnách');

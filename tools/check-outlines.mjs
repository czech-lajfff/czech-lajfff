// Kontrola obrysů budov ve vygenerovaných datech proti OSM (#100). Pro každý obrys budovy (building) z OSM porovná
// plochu z OSM (souřadnice zaokrouhlené jako v pipeline) s plochou stejného id v dlaždicích a hlásí:
// - `ztráta plochy`: obrysy, které mají v datech o víc než 5 % menší plochu a ani části nebo jiné budovy chybějící
//   plochu nepokrývají (ukousnutý roh po zjednodušení, zbytek obrysu bez zadního křídla),
// - `nepokryté části`: obrysy nahrazené částmi (building:part), jejichž části pokrývají méně než 90 % obrysu a víc
//   než 20 m² zůstalo prázdných (zadní křídlo bez části by zmizelo),
// - počet vrcholů obrysů v dlaždicích (víc bodů = víc trojúhelníků stěn).
// Obrysy, které přesahují okraj dat nebo mají stejné id jako jiný prvek, se přeskočí. Plochy jsou bez dvorů.
// Čte data-raw (OSM) a public/data (dlaždice), běží offline. „Centrum“ = těžiště do --radius od počátku.
// Použití: node tools/check-outlines.mjs [--osm=data-raw/osm.json] [--data=public/data] [--radius=1500] [--list]
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { decodeTile, tileFile } from '../src/data/worldCodec.mjs';
import { round1 } from './lib/proj.mjs';
import { ringArea, pointInRing, polygonsOf } from './lib/outline.mjs';
import { centroid } from './lib/buildingParts.mjs';

const argv = process.argv.slice(2);
const arg = (name, def) => { const a = argv.find((x) => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3) : def; };
const OSM = arg('osm', 'data-raw/osm.json');
const DATA = arg('data', 'public/data');
const R = Number(arg('radius', 1500));
const LIST = argv.includes('--list');
const LOSS = 0.05, COVER = 0.9, UNCOVERED_MIN = 20;

const netArea = (polys) => polys.reduce((s, q) => s + Math.abs(ringArea(q.p)) - (q.holes ?? []).reduce((t, h) => t + Math.abs(ringArea(h)), 0), 0);
const bboxOf = (p) => {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); b = Math.min(b, p[i + 1]); c = Math.max(c, p[i]); d = Math.max(d, p[i + 1]); }
  return [a, b, c, d];
};

// ---------- data (dlaždice) ----------
const index = JSON.parse(await readFile(path.join(DATA, 'world/index.json'), 'utf8'));
const { bbox } = index;
const data = new Map(); // id → záznamy budov
const all = [];
let verts = 0, vertsCenter = 0;
for (const [tx, tz] of index.list) {
  const buf = await readFile(path.join(DATA, 'world', tileFile(tx, tz)));
  for (const b of decodeTile(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)).buildings) {
    (data.get(b.id) ?? data.set(b.id, []).get(b.id)).push(b);
    all.push(b);
    const n = (b.p.length + (b.holes ?? []).reduce((s, h) => s + h.length, 0)) / 2;
    verts += n;
    const [cx, cz] = centroid(b.p);
    if (Math.hypot(cx, cz) <= R) vertsCenter += n;
  }
}
const G = 100;
const grid = new Map();
const boxes = all.map((b) => bboxOf(b.p));
all.forEach((b, i) => {
  const [a, c0, c, d] = boxes[i];
  for (let gz = Math.floor(c0 / G); gz <= Math.floor(d / G); gz++)
    for (let gx = Math.floor(a / G); gx <= Math.floor(c / G); gx++) (grid.get(`${gx},${gz}`) ?? grid.set(`${gx},${gz}`, []).get(`${gx},${gz}`)).push(i);
});
/** podíl obrysu (vzorky v mřížce) pokrytý budovami z dat (s `other` jen jinými než `id`) */
function coverage(id, polys, other) {
  const [x0, z0, x1, z1] = polys.reduce((m, q) => { const b = bboxOf(q.p); return [Math.min(m[0], b[0]), Math.min(m[1], b[1]), Math.max(m[2], b[2]), Math.max(m[3], b[3])]; }, [Infinity, Infinity, -Infinity, -Infinity]);
  const step = Math.max(0.5, Math.sqrt(netArea(polys) / 3000));
  const cand = new Set();
  for (let gz = Math.floor(z0 / G); gz <= Math.floor(z1 / G); gz++)
    for (let gx = Math.floor(x0 / G); gx <= Math.floor(x1 / G); gx++) for (const i of grid.get(`${gx},${gz}`) ?? []) if (!other || all[i].id !== id) cand.add(i);
  const cs = [...cand].sort((a, b) => a - b);
  let n = 0, hit = 0;
  for (let z = z0 + step / 2; z < z1; z += step)
    for (let x = x0 + step / 2; x < x1; x += step) {
      if (!polys.some((q) => pointInRing(x, z, q.p) && !(q.holes ?? []).some((h) => pointInRing(x, z, h)))) continue;
      n++;
      for (const i of cs) {
        const [a, b, c, d] = boxes[i];
        if (x < a || x > c || z < b || z > d) continue;
        const s = all[i];
        if (pointInRing(x, z, s.p) && !(s.holes ?? []).some((h) => pointInRing(x, z, h))) { hit++; break; }
      }
    }
  return n ? hit / n : 1;
}

// ---------- OSM ----------
const raw = JSON.parse(await readFile(OSM, 'utf8'));
const seen = new Map();
for (const el of raw.elements) if (el.type !== 'node') seen.set(el.id, (seen.get(el.id) ?? 0) + 1);
const inside = (p) => { const [a, b, c, d] = bboxOf(p); return a >= bbox.minX && c <= bbox.maxX && b >= bbox.minZ && d <= bbox.maxZ; };
const loss = [], uncovered = [];
let outlines = 0, lossCenter = 0, uncCenter = 0, replaced = 0;
for (const el of raw.elements) {
  const t = el.tags || {};
  if (el.type === 'node' || !t.building || t.building === 'no' || t.location === 'underground' || t.tunnel === 'yes') continue;
  if (seen.get(el.id) > 1) continue;
  const polys = polygonsOf(el).map((q) => ({ p: q.outer.map(round1), holes: q.holes.map((h) => h.map(round1)) }));
  if (!polys.length || !polys.every((q) => inside(q.p))) continue;
  const A = netArea(polys);
  if (A < 1) continue;
  outlines++;
  const [cx, cz] = centroid(polys[0].p);
  const center = Math.hypot(cx, cz) <= R;
  const row = { id: el.id, type: el.type, x: Math.round(cx), z: Math.round(cz), A: Math.round(A), name: t.name };
  const recs = data.get(el.id);
  if (recs) {
    const B = netArea(recs);
    if (B < A * (1 - LOSS) && coverage(el.id, polys, false) < 1 - LOSS) { loss.push({ ...row, B: Math.round(B) }); if (center) lossCenter++; }
    continue;
  }
  // obrys v datech není: nahrazený částmi (nebo zahozený jako příliš malý)
  replaced++;
  const cov = coverage(el.id, polys, true);
  if (cov < COVER && (1 - cov) * A > UNCOVERED_MIN) { uncovered.push({ ...row, cov: Math.round(cov * 100) }); if (center) uncCenter++; }
}

console.log(`obrysů budov z OSM: ${outlines} (nahrazených částmi nebo vynechaných: ${replaced})`);
console.log(`ztráta plochy > ${LOSS * 100} %: ${loss.length} (centrum do ${R} m: ${lossCenter})`);
console.log(`nahrazené obrysy, části pokrývají < ${COVER * 100} %: ${uncovered.length} (centrum: ${uncCenter})`);
console.log(`vrcholů obrysů v dlaždicích: ${verts} (centrum: ${vertsCenter})`);
if (LIST) {
  for (const r of loss.sort((a, b) => (b.A - b.B) - (a.A - a.B))) console.log(`  ztráta    ${r.type} ${r.id} [${r.x}, ${r.z}] ${r.A} → ${r.B} m²${r.name ? ` ${r.name}` : ''}`);
  for (const r of uncovered.sort((a, b) => a.cov - b.cov)) console.log(`  pokrytí   ${r.type} ${r.id} [${r.x}, ${r.z}] ${r.A} m², části ${r.cov} %${r.name ? ` ${r.name}` : ''}`);
}

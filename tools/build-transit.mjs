#!/usr/bin/env node
// Sestavení transit.json (PID GTFS), transit-osm.json (OSM) a transit-ferries.json (rozpis PID).
// Použití: node tools/build-transit.mjs [--date=YYYYMMDD] [--gtfs=data-raw/gtfs] [--out=public/data]
//          [--world=<out>/world] [--bbox=S,W,N,E] [--ferries=tools/data/ferries.json] [--ferry-piers=<vedle ferries.json>] [--check-manifest]
// Bez --date se používá první středa platnosti feedu. Vstupy metra a koleje pro OSM doplňky
// pocházejí z build-world; výstup je deterministický pro stejné vstupy. Licence: public/data/LICENSE-DATA.md.
import { checkManifestForBuild } from './data-manifest.mjs';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { toLocal, BBOX as DEFAULT_BBOX, round1 } from './lib/proj.mjs';
import { decodeBase, decodeTile, tileFile } from '../src/data/worldCodec.mjs';
import { fitRailOffsets } from '../src/transit/railOffset.mjs';
import { compareRoute, compareText, compareDeparture, entranceName, ferryGeometry, ferrySchedule, osmEntrances, writeTransitFiles } from './lib/transit-files.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sarg = (name, def) => { const a = process.argv.find((x) => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3) : def; };
const GTFS = path.resolve(sarg('gtfs', path.join(ROOT, 'data-raw', 'gtfs')));
const OUT_DIR = path.resolve(sarg('out', path.join(ROOT, 'public', 'data')));
const WORLD_DIR = path.resolve(sarg('world', path.join(OUT_DIR, 'world')));
const WORLD_BASE = path.join(WORLD_DIR, 'base.bin');
const FERRIES = path.resolve(sarg('ferries', path.join(ROOT, 'tools', 'data', 'ferries.json')));
const FERRY_PIERS = path.resolve(sarg('ferry-piers', path.join(path.dirname(FERRIES), 'ferry-piers.json')));
// Standardní podklady v tools/data už hlídá Git; externí vstupy musí být v data-raw.
await checkManifestForBuild(path.join(ROOT, 'data-raw'), [
  GTFS,
  FERRIES !== path.join(ROOT, 'tools', 'data', 'ferries.json') ? FERRIES : null,
  FERRY_PIERS !== path.join(ROOT, 'tools', 'data', 'ferry-piers.json') ? FERRY_PIERS : null,
]);
const bboxArg = sarg('bbox');
const BBOX = bboxArg ? (([south, west, north, east]) => ({ south, west, north, east }))(bboxArg.split(',').map(Number)) : DEFAULT_BBOX;

const MARGIN = 150; // clip margin around BBOX (m)
const ROW_MARGIN = 300; // keep stop_times rows for stops within this margin (m)
const DP_TOL = 0.5; // Douglas–Peucker tolerance (m)
const HW_FROM = 7 * 3600;
const HW_TO = 19 * 3600;
const HW_FALLBACK = 600;

const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);

// ---------- args / service date ----------
/** first Wednesday on/after YYYYMMDD (typical weekday service), deterministic for a given feed */
function firstWednesday(start) {
  const d = new Date(Date.UTC(+start.slice(0, 4), +start.slice(4, 6) - 1, +start.slice(6, 8)));
  while (d.getUTCDay() !== 3) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10).replace(/-/g, '');
}
const dateArg = sarg('date');
let serviceDate = dateArg ?? '';

// ---------- CSV ----------
function parseCsvLine(line) {
  if (line.indexOf('"') < 0) return line.split(',');
  const out = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQ) {
      if (c === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; } else inQ = false;
      } else cur += c;
    } else if (c === '"') inQ = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

/** Stream a GTFS file; onRow(fields, col) where col maps header name → index.
 *  prefilter(line) may return false to skip parsing a line cheaply. */
async function streamCsv(name, onRow, prefilter) {
  const file = path.join(GTFS, name);
  if (!fs.existsSync(file)) return false;
  const rl = readline.createInterface({ input: fs.createReadStream(file, { encoding: 'utf8', highWaterMark: 1 << 20 }), crlfDelay: Infinity });
  let col = null;
  for await (let line of rl) {
    if (line.endsWith('\r')) line = line.slice(0, -1);
    if (!col) {
      if (line.charCodeAt(0) === 0xfeff) line = line.slice(1);
      col = {};
      parseCsvLine(line).forEach((h, i) => { col[h.trim()] = i; });
      continue;
    }
    if (!line) continue;
    if (prefilter && !prefilter(line)) continue;
    onRow(parseCsvLine(line), col);
  }
  return true;
}

function parseTime(t) {
  if (!t) return NaN;
  const p = t.trim().split(':');
  if (p.length < 2) return NaN;
  return (+p[0]) * 3600 + (+p[1]) * 60 + (+(p[2] || 0));
}

// ---------- geometry ----------
const [bx0, bz0] = toLocal(BBOX.north, BBOX.west); // min x, min z (north = -z)
const [bx1, bz1] = toLocal(BBOX.south, BBOX.east); // max x, max z
const RECT = { minX: Math.min(bx0, bx1), maxX: Math.max(bx0, bx1), minZ: Math.min(bz0, bz1), maxZ: Math.max(bz0, bz1) };
const expand = (r, m) => ({ minX: r.minX - m, maxX: r.maxX + m, minZ: r.minZ - m, maxZ: r.maxZ + m });
const CLIP = expand(RECT, MARGIN);
const ROWRECT = expand(RECT, ROW_MARGIN);
const inRect = (r, x, z) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ;

/** Liang–Barsky: returns [t0, t1] of segment inside rect or null */
function clipSeg(ax, az, bx, bz, r) {
  const dx = bx - ax, dz = bz - az;
  let u0 = 0, u1 = 1;
  const p = [-dx, dx, -dz, dz];
  const q = [ax - r.minX, r.maxX - ax, az - r.minZ, r.maxZ - az];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return null;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) { if (t > u1) return null; if (t > u0) u0 = t; }
      else { if (t < u0) return null; if (t < u1) u1 = t; }
    }
  }
  return [u0, u1];
}

/** pts: [{x,z,d}] → array of inside parts (each [{x,z,d}]) */
function clipPolyline(pts, r) {
  const parts = [];
  let cur = null;
  const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, d: a.d + (b.d - a.d) * t });
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    const c = clipSeg(a.x, a.z, b.x, b.z, r);
    if (!c) { if (cur) { parts.push(cur); cur = null; } continue; }
    const [u0, u1] = c;
    if (!cur || u0 > 0) {
      if (cur) parts.push(cur);
      cur = [u0 > 0 ? lerp(a, b, u0) : a];
    }
    cur.push(u1 < 1 ? lerp(a, b, u1) : b);
    if (u1 < 1) { parts.push(cur); cur = null; }
  }
  if (cur) parts.push(cur);
  return parts.filter((p) => p.length >= 2);
}

function polyLen(pts) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  return L;
}

/** iterative Douglas–Peucker on [{x,z}] */
function simplify(pts, tol) {
  const n = pts.length;
  if (n <= 2) return pts.slice();
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  const tol2 = tol * tol;
  while (stack.length) {
    const [i0, i1] = stack.pop();
    const a = pts[i0], b = pts[i1];
    const dx = b.x - a.x, dz = b.z - a.z;
    const L2 = dx * dx + dz * dz;
    let maxD = -1, idx = -1;
    for (let i = i0 + 1; i < i1; i++) {
      const p = pts[i];
      let d2;
      if (L2 === 0) d2 = (p.x - a.x) ** 2 + (p.z - a.z) ** 2;
      else {
        let t = ((p.x - a.x) * dx + (p.z - a.z) * dz) / L2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        d2 = (p.x - a.x - t * dx) ** 2 + (p.z - a.z - t * dz) ** 2;
      }
      if (d2 > maxD) { maxD = d2; idx = i; }
    }
    if (maxD > tol2 && idx > 0) {
      keep[idx] = 1;
      stack.push([i0, idx], [idx, i1]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** polyline with cumulative distances: {pts:[{x,z}], cum:[]} */
function withCum(pts) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  return { pts, cum, length: cum[cum.length - 1] };
}

/** project (px,pz) onto poly segments whose s-range overlaps [sMin, sMax]; returns {s,x,z,dist} */
function project(poly, px, pz, sMin = -Infinity, sMax = Infinity) {
  let best = null;
  const { pts, cum } = poly;
  for (let i = 0; i + 1 < pts.length; i++) {
    if (cum[i + 1] < sMin || cum[i] > sMax) continue;
    const a = pts[i], b = pts[i + 1];
    const dx = b.x - a.x, dz = b.z - a.z;
    const L2 = dx * dx + dz * dz;
    let t = L2 > 0 ? ((px - a.x) * dx + (pz - a.z) * dz) / L2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    let s = cum[i] + t * (cum[i + 1] - cum[i]);
    // respect window bounds inside a segment
    if (s < sMin && L2 > 0) { t = (sMin - cum[i]) / (cum[i + 1] - cum[i]); s = sMin; }
    const x = a.x + t * dx, z = a.z + t * dz;
    const dist = Math.hypot(px - x, pz - z);
    if (!best || dist < best.dist) best = { s, x, z, dist };
  }
  return best;
}

const median = (arr) => {
  const a = arr.slice().sort((x, y) => x - y);
  const n = a.length;
  return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2;
};

// ---------- 1. feed info, calendar ----------
let feedVersion = '';
let feedStart = '';
await streamCsv('feed_info.txt', (f, c) => {
  feedVersion = (c.feed_version != null && f[c.feed_version]) || [f[c.feed_start_date], f[c.feed_end_date]].filter(Boolean).join('-') || '';
  feedStart = (c.feed_start_date != null && f[c.feed_start_date]) || '';
});
if (!serviceDate) {
  if (!feedStart) await streamCsv('calendar.txt', (f, c) => { if (!feedStart || f[c.start_date] < feedStart) feedStart = f[c.start_date]; });
  if (!/^\d{8}$/.test(feedStart)) { console.error('Cannot derive service date from the feed, use --date=YYYYMMDD'); process.exit(1); }
  serviceDate = firstWednesday(feedStart);
}
if (!/^\d{8}$/.test(serviceDate)) {
  console.error(`Invalid --date: ${serviceDate} (expected YYYYMMDD)`);
  process.exit(1);
}

const activeServices = new Set();
{
  const y = +serviceDate.slice(0, 4), m = +serviceDate.slice(4, 6), d = +serviceDate.slice(6, 8);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  const dayCol = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][dow];
  await streamCsv('calendar.txt', (f, c) => {
    if (f[c[dayCol]] === '1' && f[c.start_date] <= serviceDate && f[c.end_date] >= serviceDate) activeServices.add(f[c.service_id]);
  });
  await streamCsv('calendar_dates.txt', (f, c) => {
    if (f[c.date] !== serviceDate) return;
    if (f[c.exception_type] === '1') activeServices.add(f[c.service_id]);
    else if (f[c.exception_type] === '2') activeServices.delete(f[c.service_id]);
  });
}
log(`service date ${serviceDate}: ${activeServices.size} active service_ids, feed ${feedVersion}`);
if (!activeServices.size) console.warn('WARNING: no active services — is the date inside the feed validity?');

// ---------- 2. routes ----------
const MODE = { 0: 'tram', 1: 'metro', 2: 'rail', 3: 'bus', 4: 'ferry', 7: 'funicular', 11: 'trolleybus' };
const DEFAULT_COLOR = { tram: '7A0603', bus: '007DA8', funicular: '8F6E4E', ferry: '00B2E3', trolleybus: '80166F', metro: '888888', rail: '251E62' };
const METRO_COLOR = { A: '00A562', B: 'F8B322', C: 'CF003D' };
const routes = new Map(); // route_id → info
await streamCsv('routes.txt', (f, c) => {
  const id = f[c.route_id];
  const mode = MODE[+f[c.route_type]];
  if (!mode) return;
  const short = (f[c.route_short_name] || '').trim();
  if (short.startsWith('X')) return;
  if (c.is_substitute_transport != null && f[c.is_substitute_transport] === '1') return;
  // rail: only Esko S and R lines (no long-distance / special trains)
  if (mode === 'rail' && !/^[SR]\d+$/.test(short)) return;
  const isNight = (c.is_night != null && f[c.is_night] === '1') || (mode !== 'rail' && /^9\d{1,2}$/.test(short));
  const hex = (s) => (s && /^[0-9a-fA-F]{6}$/.test(s.trim()) ? s.trim().toUpperCase() : null);
  const color = hex(f[c.route_color]) || (mode === 'metro' ? METRO_COLOR[short] : null) || DEFAULT_COLOR[mode];
  const textColor = hex(f[c.route_text_color]) || (mode === 'metro' && short === 'B' ? '000000' : 'FFFFFF');
  routes.set(id, { id, short, long: (f[c.route_long_name] || '').trim(), mode, color: '#' + color, textColor: '#' + textColor, isNight });
});
log(`${routes.size} candidate routes`);

// ---------- 3. stops ----------
const stopIdx = new Map();
const stops = []; // {id,name,x,z,lt,parent,lat,lon}
await streamCsv('stops.txt', (f, c) => {
  const lat = +f[c.stop_lat], lon = +f[c.stop_lon];
  const [x, z] = Number.isFinite(lat) && Number.isFinite(lon) ? toLocal(lat, lon) : [NaN, NaN];
  stopIdx.set(f[c.stop_id], stops.length);
  stops.push({ id: f[c.stop_id], name: (f[c.stop_name] || '').trim(), x, z, lt: +(f[c.location_type] || 0), parent: (f[c.parent_station] || '').trim(), platform: c.platform_code != null ? (f[c.platform_code] || '').trim() : '' });
});
const stopInRow = new Uint8Array(stops.length);
const stopInBbox = new Uint8Array(stops.length);
stops.forEach((s, i) => { stopInRow[i] = inRect(ROWRECT, s.x, s.z) ? 1 : 0; stopInBbox[i] = inRect(RECT, s.x, s.z) ? 1 : 0; });
log(`${stops.length} stops`);

// ---------- 4. trips ----------
const tripIdx = new Map(); // trip_id → index
const trips = []; // {id, route, dir, shape, headsign}
await streamCsv('trips.txt', (f, c) => {
  const r = f[c.route_id];
  if (!routes.has(r) || !activeServices.has(f[c.service_id])) return;
  tripIdx.set(f[c.trip_id], trips.length);
  trips.push({ id: f[c.trip_id], route: r, dir: +(f[c.direction_id] || 0) === 1 ? 1 : 0, shape: f[c.shape_id] || '', headsign: (f[c.trip_headsign] || '').trim() });
});
log(`${trips.length} active trips on candidate routes`);

// group by route+dir, representative shape = most used
const groups = new Map(); // key route|dir → {route, dir, trips:[idx], repShape}
trips.forEach((t, i) => {
  const k = t.route + '|' + t.dir;
  let g = groups.get(k);
  if (!g) groups.set(k, (g = { route: t.route, dir: t.dir, trips: [] }));
  g.trips.push(i);
});
for (const g of groups.values()) {
  const cnt = new Map();
  for (const i of g.trips) { const s = trips[i].shape; if (s) cnt.set(s, (cnt.get(s) || 0) + 1); }
  let best = null, bc = -1;
  for (const [s, n] of cnt) if (n > bc || (n === bc && s < best)) { best = s; bc = n; }
  g.repShape = best;
}

// ---------- 5. stop_times (keep only rows near the area) ----------
const N = trips.length;
const firstSeq = new Float64Array(N).fill(Infinity);
const firstDep = new Float64Array(N).fill(NaN);
const lastSeq = new Float64Array(N).fill(-Infinity);
const rows = new Array(N); // per trip: [{stop, seq, arr, dep, d}]
await streamCsv('stop_times.txt', (f, c) => {
  const ti = tripIdx.get(f[c.trip_id]);
  if (ti === undefined) return;
  const seq = +f[c.stop_sequence];
  if (seq < firstSeq[ti]) { firstSeq[ti] = seq; firstDep[ti] = parseTime(f[c.departure_time] || f[c.arrival_time]); }
  if (seq > lastSeq[ti]) lastSeq[ti] = seq;
  const si = stopIdx.get(f[c.stop_id]);
  if (si === undefined || !stopInRow[si]) return;
  const dRaw = c.shape_dist_traveled != null ? f[c.shape_dist_traveled] : '';
  (rows[ti] || (rows[ti] = [])).push({
    stop: si, seq,
    arr: parseTime(f[c.arrival_time] || f[c.departure_time]),
    dep: parseTime(f[c.departure_time] || f[c.arrival_time]),
    d: dRaw === '' || dRaw == null ? NaN : +dRaw,
    noPickup: c.pickup_type != null && f[c.pickup_type] === '1',
    noDrop: c.drop_off_type != null && f[c.drop_off_type] === '1',
  });
}, (line) => tripIdx.has(line.slice(0, line.indexOf(','))));
// technical timing points (rail junctions, no boarding or alighting) are not stops
for (let i = 0; i < rows.length; i++) if (rows[i]) rows[i] = rows[i].filter((r) => !(r.noPickup && r.noDrop)).sort((a, b) => a.seq - b.seq);
log('stop_times streamed');

// choose representative trip per group (rep shape, first departure closest to 12:00) and filter routes
const neededShapes = new Set();
const routeOk = new Map(); // route → bool (bus: any direction has ≥2 strict-BBOX stops)
for (const g of groups.values()) {
  let best = -1, bd = Infinity;
  for (const i of g.trips) {
    if (trips[i].shape !== g.repShape) continue;
    const dt = Math.abs((firstDep[i] || 0) - 12 * 3600);
    if (dt < bd) { bd = dt; best = i; }
  }
  g.repTrip = best;
  const rr = best >= 0 ? rows[best] || [] : [];
  g.nRow = rr.length;
  g.nBbox = rr.filter((r) => stopInBbox[r.stop]).length;
  const prev = routeOk.get(g.route) || false;
  const mode = routes.get(g.route).mode;
  routeOk.set(g.route, prev || (mode === 'bus' || mode === 'rail' ? g.nBbox >= 2 : g.nRow >= 2));
}
for (const g of groups.values()) if (routeOk.get(g.route) && g.nRow >= 2 && g.repShape) neededShapes.add(g.repShape);
log(`${neededShapes.size} shapes needed`);

// ---------- 6. shapes ----------
const shapePts = new Map();
await streamCsv('shapes.txt', (f, c) => {
  const id = f[c.shape_id];
  let a = shapePts.get(id);
  if (!a) shapePts.set(id, (a = []));
  const [x, z] = toLocal(+f[c.shape_pt_lat], +f[c.shape_pt_lon]);
  const dRaw = c.shape_dist_traveled != null ? f[c.shape_dist_traveled] : '';
  a.push({ seq: +f[c.shape_pt_sequence], x, z, d: dRaw === '' || dRaw == null ? NaN : +dRaw });
}, (line) => neededShapes.has(line.slice(0, line.indexOf(','))));
for (const a of shapePts.values()) a.sort((p, q) => p.seq - q.seq);
log(`${shapePts.size} shapes loaded`);

// ---------- 7. build variants ----------
function buildVariant(g) {
  const pts0 = shapePts.get(g.repShape);
  if (!pts0 || pts0.length < 2) return null;
  const hasD = pts0.every((p) => Number.isFinite(p.d));
  const pts = pts0.map((p, i) => ({ x: p.x, z: p.z, d: hasD ? p.d : i }));
  const parts = clipPolyline(pts, CLIP);
  if (!parts.length) return null;
  let part = parts[0], pl = polyLen(part);
  for (const p of parts) { const L = polyLen(p); if (L > pl) { part = p; pl = L; } }
  const raw = withCum(part);
  const simp = withCum(simplify(part, DP_TOL));
  if (simp.length < 1) return null;

  const rr = rows[g.repTrip] || [];
  const out = [];
  let lastS = 0;
  const d0 = part[0].d, d1 = part[part.length - 1].d;
  for (const r of rr) {
    const st = stops[r.stop];
    let hit = null;
    if (hasD && Number.isFinite(r.d) && r.d >= d0 - 1e-6 && r.d <= d1 + 1e-6) {
      // locate by shape_dist_traveled on the clipped (unsimplified) part
      let i = 0;
      while (i + 2 < part.length && part[i + 1].d < r.d) i++;
      const a = part[i], b = part[i + 1];
      const t = b.d > a.d ? Math.min(1, Math.max(0, (r.d - a.d) / (b.d - a.d))) : 0;
      const px = a.x + (b.x - a.x) * t, pz = a.z + (b.z - a.z) * t;
      const sRaw = raw.cum[i] + t * (raw.cum[i + 1] - raw.cum[i]);
      if (Math.hypot(st.x - px, st.z - pz) < 150) {
        hit = project(simp, px, pz, Math.max(lastS, sRaw - 100), sRaw + 1);
      }
    }
    if (!hit && !hasD) {
      const h = project(simp, st.x, st.z, lastS);
      if (h && h.dist < 60) hit = h;
    }
    if (!hit) {
      if (inRect(CLIP, st.x, st.z)) dropped.push(`${routes.get(g.route).short} d${g.dir}: ${st.name} (${st.id}) d=${r.d} part ${d0.toFixed(3)}–${d1.toFixed(3)} of ${parts.length} parts`);
      continue;
    }
    if (hit.s < lastS) hit.s = lastS;
    lastS = hit.s;
    out.push({ r, stop: { id: st.id, name: st.name, s: round1(hit.s), x: round1(hit.x), z: round1(hit.z) } });
  }
  if (out.length < 2) return null;

  // runSec
  const first = out[0].r, last = out[out.length - 1].r;
  let runSec = Math.round(last.arr - first.dep);
  if (!Number.isFinite(runSec) || runSec < 0) runSec = 0;

  // headwaySec: departures at first in-area stop (match by stop name) of all trips of route+dir
  const fname = stops[first.stop].name;
  const deps = [];
  const allDeps = [];
  for (const i of g.trips) {
    const tr = rows[i];
    if (!tr) continue;
    const hitRow = tr.find((x) => x.stop === first.stop) || tr.find((x) => stops[x.stop].name === fname);
    if (!hitRow || !Number.isFinite(hitRow.dep)) continue;
    allDeps.push(hitRow.dep);
    const t = hitRow.dep % 86400; // services after midnight wrap to the service day clock
    if (t >= HW_FROM && t < HW_TO) deps.push(t);
  }
  const gapsOf = (list) => {
    const uniq = [...new Set(list)].sort((a, b) => a - b);
    const gaps = [];
    for (let i = 1; i < uniq.length; i++) gaps.push(uniq[i] - uniq[i - 1]);
    return gaps;
  };
  // night lines have no daytime departures: fall back to the whole service span
  const gaps = gapsOf(deps).length ? gapsOf(deps) : gapsOf(allDeps);
  const headwaySec = gaps.length ? Math.round(median(gaps)) : HW_FALLBACK;
  const depsSorted = [...new Set(allDeps)].sort((a, b) => a - b);
  const r0 = routes.get(g.route);

  const shape = [];
  for (const p of simp.pts) shape.push(round1(p.x), round1(p.z));
  return {
    dir: g.dir,
    headsign: trips[g.repTrip].headsign,
    shape,
    length: round1(simp.length),
    stops: out.map((o, i) => {
      // offset from the first in-area departure (s), monotone
      const t = i === 0 ? 0 : Math.round(o.r.arr - first.dep);
      return Number.isFinite(t) && t >= 0 ? { ...o.stop, t } : o.stop;
    }),
    headwaySec,
    runSec,
    // first and last departure at the first in-area stop (service-day seconds, may exceed 86400 after midnight)
    ...(depsSorted.length ? { span: [depsSorted[0], depsSorted[depsSorted.length - 1]] } : {}),
    ...(depsSorted.length && (r0.isNight || r0.mode === 'rail' || r0.mode === 'ferry') ? { deps: depsSorted } : {}),
  };
}

const dropped = []; // in-clip stops that could not be placed on the kept polyline part
const outRoutes = [];
const byRoute = new Map();
for (const g of groups.values()) {
  if (!routeOk.get(g.route) || g.nRow < 2 || g.repTrip < 0) continue;
  const v = buildVariant(g);
  if (!v) continue;
  if (!byRoute.has(g.route)) byRoute.set(g.route, []);
  byRoute.get(g.route).push(v);
}
for (const [rid, vars] of byRoute) {
  const r = routes.get(rid);
  vars.sort((a, b) => a.dir - b.dir);
  outRoutes.push({ id: r.id, short: r.short, long: r.long, mode: r.mode, color: r.color, textColor: r.textColor, ...(r.isNight ? { night: true } : {}), variants: vars });
}

// ---------- 7b. ferries: documented season and hours, seasonal lines missing from the feed ----------
const osm = { rail: [], metro: [], ferries: [] };
const ferrySchedules = [];
let ferryDoc = null;
if (fs.existsSync(FERRIES)) ferryDoc = JSON.parse(fs.readFileSync(FERRIES, 'utf8'));
const ferryPiers = fs.existsSync(FERRY_PIERS) ? JSON.parse(fs.readFileSync(FERRY_PIERS, 'utf8')).routes : {};
const FERRY_SPEED = 2.5; // m/s, small passenger boat
const FERRY_DWELL = 60; // s at intermediate piers
function ferryRoute(f) {
  const geo = ferryPiers[f.short];
  if (!geo || geo.piers.length !== f.pierNames.length) return null;
  const piers = geo.piers.map((p, i) => {
    const [x, z] = toLocal(p.lat, p.lon);
    return { name: f.pierNames[i], x, z, via: (geo.via?.[i] ?? []).map((q) => toLocal(q.lat, q.lon)) };
  }).filter((p) => inRect(CLIP, p.x, p.z));
  if (piers.length < 2) return null;
  const variants = [0, 1].map((dir) => {
    // dir 0 = order in the document; via[i] = waypoints in the water before pier i
    const seq = dir === 0 ? piers : piers.slice().reverse();
    const pts = [];
    const stopIdxs = [];
    for (let i = 0; i < seq.length; i++) {
      const pier = seq[i];
      if (i > 0) {
        const via = dir === 0 ? pier.via : seq[i - 1].via.slice().reverse();
        for (const [x, z] of via) pts.push({ x, z });
      }
      stopIdxs.push(pts.length);
      pts.push({ x: pier.x, z: pier.z });
    }
    const poly = withCum(pts);
    let t = 0;
    const vStops = seq.map((pier, i) => {
      const sPos = poly.cum[stopIdxs[i]];
      if (i > 0) t += (sPos - poly.cum[stopIdxs[i - 1]]) / FERRY_SPEED + (i > 1 ? FERRY_DWELL : 0);
      return { id: `${f.short}-${pier.name}`, name: pier.name, s: round1(sPos), x: round1(pier.x), z: round1(pier.z), t: Math.round(t) };
    });
    const runSec = vStops[vStops.length - 1].t;
    const shape = [];
    for (const p of pts) shape.push(round1(p.x), round1(p.z));
    return { dir, headsign: seq[seq.length - 1].name, shape, length: round1(poly.length), stops: vStops, runSec };
  });
  return { id: `F-${f.short}`, variants };
}
if (ferryDoc) {
  for (const f of ferryDoc.ferries) {
    const gtfs = outRoutes.find((x) => x.mode === 'ferry' && x.short === f.short);
    const r = gtfs ?? ferryRoute(f);
    if (!r) continue;
    const hours = { weekday: f.hours.weekday, weekend: f.hours.weekend, ...(f.endByMonth ? { endByMonth: f.endByMonth } : {}) };
    ferrySchedules.push(ferrySchedule(r.id, f.season, hours, gtfs ? undefined : { short: f.short, long: f.long, headwaySec: Math.round(f.headwayMin * 60), pierNames: r.variants[0].stops.map(s => s.name) }));
    if (!gtfs) osm.ferries.push(ferryGeometry(r));
  }
}

outRoutes.sort(compareRoute);
log(`${outRoutes.length} GTFS routes, ${osm.ferries.length} synthetic ferries built`);

// ---------- 7c. rail tunnels and per-section track offset from OSM rails (build-world tiles) ----------
{
  const railRoutes = outRoutes.filter((r) => r.mode === 'rail');
  const idx = path.join(WORLD_DIR, 'index.json');
  if (railRoutes.length && fs.existsSync(idx)) {
    const manifest = JSON.parse(fs.readFileSync(idx, 'utf8'));
    const CELL = 50;
    const grid = new Map(); // cell → [ax, az, bx, bz, tunnel]
    let nSeg = 0;
    for (const [tx, tz] of manifest.list) {
      const file = path.join(WORLD_DIR, tileFile(tx, tz));
      if (!fs.existsSync(file)) continue;
      for (const r of decodeTile(fs.readFileSync(file)).rails) {
        if (r.t !== 'rail') continue;
        const p = r.p;
        for (let i = 0; i + 3 < p.length; i += 2) {
          const seg = [p[i], p[i + 1], p[i + 2], p[i + 3], r.tunnel ? 1 : 0];
          const c0x = Math.floor(Math.min(seg[0], seg[2]) / CELL), c1x = Math.floor(Math.max(seg[0], seg[2]) / CELL);
          const c0z = Math.floor(Math.min(seg[1], seg[3]) / CELL), c1z = Math.floor(Math.max(seg[1], seg[3]) / CELL);
          for (let cx = c0x; cx <= c1x; cx++) for (let cz = c0z; cz <= c1z; cz++) {
            const k = cx + ',' + cz;
            let a = grid.get(k);
            if (!a) grid.set(k, (a = []));
            a.push(seg);
          }
          nSeg++;
        }
      }
    }
    /** is the nearest OSM rail (within 15 m) a tunnel? null = no rail nearby */
    const tunnelAt = (x, z) => {
      let best = 15, tun = null;
      const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        for (const [ax, az, bx, bz, t] of grid.get(cx + dx + ',' + (cz + dz)) ?? []) {
          const ex = bx - ax, ez = bz - az, L2 = ex * ex + ez * ez;
          let u = L2 > 0 ? ((x - ax) * ex + (z - az) * ez) / L2 : 0;
          u = u < 0 ? 0 : u > 1 ? 1 : u;
          const d = Math.hypot(x - ax - u * ex, z - az - u * ez);
          if (d < best) { best = d; tun = t; }
        }
      }
      return tun;
    };
    let nT = 0, nK = 0;
    const near = (x, z) => {
      const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), out = [];
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (const sg of grid.get(cx + dx + ',' + (cz + dz)) ?? []) out.push(sg);
      return out;
    };
    const offsets = fitRailOffsets(railRoutes.flatMap((r) => r.variants.map((v) => v.shape)), near);
    for (const r of railRoutes) for (const v of r.variants) {
      const pts = [];
      for (let i = 0; i < v.shape.length; i += 2) pts.push({ x: v.shape[i], z: v.shape[i + 1] });
      const poly = withCum(pts);
      const ranges = [];
      let start = -1, seg = 0;
      const STEP = 10;
      for (let sPos = 0; sPos <= poly.length; sPos += STEP) {
        while (seg + 2 < poly.cum.length && poly.cum[seg + 1] < sPos) seg++;
        const a = pts[seg], b = pts[seg + 1] ?? a;
        const L = poly.cum[seg + 1] - poly.cum[seg] || 1;
        const u = Math.min(1, Math.max(0, (sPos - poly.cum[seg]) / L));
        const t = tunnelAt(a.x + (b.x - a.x) * u, a.z + (b.z - a.z) * u);
        const inT = t === 1;
        if (inT && start < 0) start = sPos;
        if (!inT && start >= 0) { if (sPos - start >= 40) ranges.push([round1(start), round1(sPos)]); start = -1; }
      }
      if (start >= 0 && poly.length - start >= 40) ranges.push([round1(start), round1(poly.length)]);
      const railOff = offsets[osm.rail.length];
      osm.rail.push({ id: r.id, dir: v.dir, ...(ranges.length ? { tunnels: ranges } : {}), railOff });
      nT += ranges.length;
      nK += railOff.length / 2;
    }
    log(`rail tunnels: ${nT} ranges from ${nSeg} OSM rail segments`);
    log(`rail offsets: ${nK} knots`);
  }
}

// ---------- 7d. rail stations and departure boards ----------
const railStations = [];
{
  const railRouteIds = new Set(outRoutes.filter((r) => r.mode === 'rail').map((r) => r.id));
  const byKey = new Map();
  trips.forEach((t, ti) => {
    if (!railRouteIds.has(t.route) || !rows[ti]) return;
    const r = routes.get(t.route);
    for (const row of rows[ti]) {
      if (!stopInBbox[row.stop]) continue;
      const st = stops[row.stop];
      const key = st.parent && stopIdx.has(st.parent) ? st.parent : st.name;
      let s = byKey.get(key);
      if (!s) {
        const ps = st.parent && stopIdx.has(st.parent) ? stops[stopIdx.get(st.parent)] : null;
        byKey.set(key, (s = { id: ps ? ps.id : st.id, name: ps?.name || st.name, x: ps ? ps.x : st.x, z: ps ? ps.z : st.z, lines: new Set(), departures: [] }));
      }
      s.lines.add(r.short);
      if (row.noPickup || row.seq >= lastSeq[ti] || !Number.isFinite(row.dep)) continue;
      s.departures.push([row.dep % 86400, r.short, t.headsign, t.dir, st.platform || '']);
    }
  });
  for (const s of byKey.values()) {
    if (!s.departures.length) continue;
    s.departures.sort(compareDeparture);
    // de-duplicate (same time, line, headsign)
    const dep = [];
    for (const d of s.departures) {
      const p = dep[dep.length - 1];
      if (p && p[0] === d[0] && p[1] === d[1] && p[2] === d[2]) continue;
      dep.push(d);
    }
    railStations.push({ id: s.id, name: s.name, x: round1(s.x), z: round1(s.z), lines: [...s.lines].sort(compareText), departures: dep });
  }
  railStations.sort((a, b) => compareText(a.name, b.name));
  log(`${railStations.length} rail stations, ${railStations.reduce((n, s) => n + s.departures.length, 0)} departures`);
}

// ---------- 8. metro stations ----------
const metroStations = [];
{
  const stById = new Map(); // parent id → station
  const parentOf = (si) => stops[si].parent || null;
  for (const r of outRoutes) {
    if (r.mode !== 'metro') continue;
    for (const v of r.variants) {
      v.stops.forEach((s, idx) => {
        const pid = parentOf(stopIdx.get(s.id));
        if (!pid || !stopIdx.has(pid)) return;
        const p = stops[stopIdx.get(pid)];
        if (!inRect(RECT, p.x, p.z)) return;
        let st = stById.get(pid);
        if (!st) stById.set(pid, (st = { id: pid, name: p.name, lines: [], x: round1(p.x), z: round1(p.z), entrances: [], order: {} }));
        if (!st.lines.includes(r.short)) st.lines.push(r.short);
        if (v.dir === 0 && st.order[r.short] === undefined) st.order[r.short] = idx;
      });
    }
  }
  // lines with only a dir-1 variant: fall back to reversed dir-1 index
  for (const r of outRoutes) {
    if (r.mode !== 'metro' || r.variants.some((v) => v.dir === 0)) continue;
    const v = r.variants[0];
    if (!v) continue;
    v.stops.forEach((s, idx) => {
      const st = stById.get(parentOf(stopIdx.get(s.id)));
      if (st && st.order[r.short] === undefined) st.order[r.short] = v.stops.length - 1 - idx;
    });
  }
  // entrances: GTFS location_type=2 first
  let gtfsEnt = 0;
  for (const s of stops) {
    if (s.lt !== 2 || !s.parent) continue;
    const st = stById.get(s.parent);
    if (!st || !Number.isFinite(s.x)) continue;
    st.entrances.push({ x: round1(s.x), z: round1(s.z), ...entranceName(s.name) });
    gtfsEnt++;
  }
  // OSM fallback for stations without GTFS entrances
  const missing = [...stById.values()].filter((s) => !s.entrances.length);
  if (missing.length) {
    try {
      if (!fs.existsSync(WORLD_BASE)) console.warn(`WARNING: ${missing.length} metro station(s) without GTFS entrances and no world/base.bin`);
      else {
        const groups = osmEntrances([...stById.values()], decodeBase(fs.readFileSync(WORLD_BASE)).subwayEntrances);
        for (const { id } of missing) if (groups.has(id)) osm.metro.push({ id, entrances: groups.get(id) });
      }
    } catch (err) {
      console.warn('WARNING: failed to read OSM entrances:', err.message);
    }
  }
  metroStations.push(...stById.values());
  log(`${metroStations.length} metro stations, ${gtfsEnt} GTFS entrances, ${osm.metro.length} stations with OSM entrances`);
}

// ---------- 9. write ----------
const data = { serviceDate, feedVersion, routes: outRoutes, metroStations, railStations };
writeTransitFiles(OUT_DIR, data, osm, ferrySchedules);

// ---------- summary ----------
console.log('\n=== transit.json summary ===');
console.log(`service date ${serviceDate}, feed ${feedVersion}`);
const modes = {};
for (const r of outRoutes) (modes[r.mode] || (modes[r.mode] = [])).push(r.short);
for (const [m, list] of Object.entries(modes)) console.log(`${m.padEnd(11)} ${String(list.length).padStart(3)}: ${list.join(' ')}`);
const nVar = outRoutes.reduce((n, r) => n + r.variants.length, 0);
console.log(`variants: ${nVar}`);
for (const r of outRoutes.filter((x) => x.mode !== 'bus' && !(x.mode === 'tram' && x.night))) {
  for (const v of r.variants) {
    console.log(`  ${r.short.padEnd(4)} d${v.dir} → ${v.headsign.padEnd(28)} ${String(v.stops.length).padStart(3)} stops ${String(Math.round(v.length)).padStart(6)} m  hw ${v.headwaySec}s run ${v.runSec}s  [${v.stops[0].name} … ${v.stops[v.stops.length - 1].name}]`);
  }
}
if (dropped.length) {
  console.log(`in-area stops not on kept shape part: ${dropped.length}` + (process.argv.includes('--verbose') ? '' : ' (use --verbose to list)'));
  if (process.argv.includes('--verbose')) for (const d of dropped) console.log('  ' + d);
}
console.log('metro stations:');
for (const s of metroStations) console.log(`  ${s.name.padEnd(22)} ${s.lines.join('+').padEnd(4)} order ${JSON.stringify(s.order)} entrances ${s.entrances.length}`);
console.log('rail stations:');
for (const s of railStations) console.log(`  ${s.name.padEnd(28)} ${s.lines.join(' ').padEnd(40)} departures ${s.departures.length}`);

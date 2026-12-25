// Nezávislé na síti i DMR. Absolutní výšku dopočítá worker stejným vzorkovačem jako fasádu.
import { Blocked } from './green.mjs';
import { SegIndex } from './furniture.mjs';
import { centroid } from './buildingParts.mjs';
import { pointInRing, polygonsOf, ringArea } from './outline.mjs';
import { toLocal } from './proj.mjs';

const RED = /^[1-9][0-9]{0,3}$/;
const BLUE = /^[1-9][0-9]{0,3}[a-z]?$/;

export function parseHouseNumbers(tags) {
  const clean = k => (tags[k] ?? '').trim().toLowerCase();
  const house = clean('addr:housenumber');
  const pair = /^([1-9][0-9]{0,3})\s*\/\s*([1-9][0-9]{0,3}[a-z]?)$/.exec(house);
  let red = clean('addr:conscriptionnumber'), blue = clean('addr:streetnumber');
  // Samotné housenumber nelze v ulici spolehlivě barevně zařadit. Potvrdí ho dvojice,
  // písmenný dodatek, známé čp., nebo addr:place bez addr:street.
  red ||= pair?.[1] ?? (!tags['addr:street'] && tags['addr:place'] ? house : '');
  if (!RED.test(red)) red = '';
  blue ||= pair?.[2] ?? (tags['addr:street'] && (/[a-z]$/.test(house) || (red && house !== red)) ? house : '');
  if (!BLUE.test(blue)) blue = '';
  return red || blue ? { red, blue } : null;
}

function frame(p, i, side) {
  const ax = p[i], az = p[i + 1], j = (i + 2) % p.length;
  const dx = p[j] - ax, dz = p[j + 1] - az, len = Math.hypot(dx, dz);
  return { ax, az, dx, dz, len, nx: side * dz / len, nz: -side * dx / len };
}

/** Pravá strana vchodu při pohledu z ulice; u rohu přesuň tabulku na druhou stranu vchodu. */
export function besideEntrance(u, len, side) {
  const at = u * len, right = at - side * 0.95, left = at + side * 0.95, margin = 0.23;
  const chosen = right >= margin && right <= len - margin ? right : left;
  return Math.max(margin, Math.min(len - margin, chosen)) / len;
}

/** Nejbližší uliční stěna, u vchodu nejvýše 1,2 m od mapovaného bodu. */
export function selectFrontage(p, point, streetAt, blocked = () => false, clear = () => true) {
  const side = ringArea(p) > 0 ? 1 : -1;
  let best = null;
  for (let i = 0; i < p.length; i += 2) {
    const { ax, az, dx, dz, len, nx, nz } = frame(p, i, side);
    if (len < 1.5) continue;
    const clamp = (u, m) => Math.max(m, Math.min(1 - m, u));
    const at = clamp(((point.x - ax) * dx + (point.z - az) * dz) / (len * len), 0);
    const d = Math.hypot(ax + at * dx - point.x, az + at * dz - point.z);
    if (point.entrance && d > 1.2) continue;
    const u = point.entrance ? besideEntrance(at, len, side) : clamp(at, 0.23 / len);
    const x = ax + u * dx, z = az + u * dz;
    if (blocked(x, z, nx, nz)) continue;
    const road = streetAt(x, z);
    if (!road) continue;
    const rx = road.px - x, rz = road.pz - z;
    // Záporná normála míří do dvora, téměř tečná do boční slepé zdi.
    if (rx * nx + rz * nz <= Math.max(0.35, 0.25 * Math.hypot(rx, rz))) continue;
    if (!clear(x + nx * 0.05, z + nz * 0.05, road.px, road.pz)) continue;
    const score = d + 0.25 * Math.hypot(rx, rz);
    if (!best || score < best.score) best = { edge: i / 2, u, x, z, d, score, street: road.car };
  }
  return best;
}

// Úsečka k uliční ose nesmí projít vlastní ani cizí budovou, ani když je u čísla volný pruh.
function crossesRing(ax, az, bx, bz, p) {
  const rx = bx - ax, rz = bz - az;
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length, sx = p[j] - p[i], sz = p[j + 1] - p[i + 1];
    const det = rx * sz - rz * sx;
    if (Math.abs(det) < 1e-8) continue;
    const dx = p[i] - ax, dz = p[i + 1] - az;
    const t = (dx * sz - dz * sx) / det, u = (dx * rz - dz * rx) / det;
    if (t > 0 && t <= 1 && u >= 0 && u <= 1) return true;
  }
  return false;
}

function bounds(p) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (let i = 0; i < p.length; i += 2) {
    a = Math.min(a, p[i]); c = Math.max(c, p[i]);
    b = Math.min(b, p[i + 1]); d = Math.max(d, p[i + 1]);
  }
  return [a, b, c, d];
}
const contains = (b, x, z) => pointInRing(x, z, b.p) && !(b.holes ?? []).some(p => pointInRing(x, z, p));
const usefulEntrance = t => !!t.entrance && !['no', 'exit', 'emergency', 'service', 'garage'].includes(t.entrance);
const byId = (a, b) => (a.type < b.type ? -1 : a.type > b.type ? 1 : a.id - b.id);

export function assignHouseNumbers(elements, buildings, roads, inside = () => true) {
  if (!elements.some(e => parseHouseNumbers(e.tags ?? {}))) return new Map();
  const grid = new Blocked(24), streets = new SegIndex(48), passages = new Blocked();
  for (const b of buildings)
    if (!b.minH) grid.put(...bounds(b.p), b);
  for (const r of roads) {
    if (r.bp || r.arc) passages.addLine(r.p, (r.w ?? 2) / 2 + 0.3);
    else if (r.name && !r.tunnel && !r.bridge && !r.layer) streets.add(r.p, 0, r.name);
  }
  const hits = (x, z) => grid.m.get(`${Math.floor(x / grid.cell)},${Math.floor(z / grid.cell)}`) ?? [];
  const inBox = (ax, az, bx, bz) => {
    const found = new Set(), c = grid.cell;
    for (let x = Math.floor(Math.min(ax, bx) / c); x <= Math.floor(Math.max(ax, bx) / c); x++)
      for (let z = Math.floor(Math.min(az, bz) / c); z <= Math.floor(Math.max(az, bz) / c); z++)
        for (const b of grid.m.get(`${x},${z}`) ?? []) found.add(b);
    return [...found];
  };
  const clear = (ax, az, bx, bz) => !inBox(ax, az, bx, bz).some(b =>
    contains(b, ax, az) || crossesRing(ax, az, bx, bz, b.p) ||
    b.holes?.some(p => crossesRing(ax, az, bx, bz, p)));
  const find = (point, limit) => {
    const candidates = inBox(point.x - limit, point.z - limit, point.x + limit, point.z + limit)
      .filter(b => b.h >= 2.5 && b.t !== 'city_wall');
    const exact = candidates.filter(b => b.id === point.building);
    const contained = candidates.filter(b => contains(b, point.x, point.z));
    const onStreet = point.street ?? streets.nearest(point.x, point.z, 35)?.car;
    if (!onStreet) return null;
    const streetAt = (x, z) => streets.nearest(x, z, point.street ? 65 : 35, s => s[5] === onStreet);
    let best = null;
    for (const b of exact.length ? exact : contained.length ? contained : candidates) {
      const front = selectFrontage(b.p, point, streetAt, (x, z, nx, nz) =>
        passages.hit(x, z) || hits(x + nx * 0.35, z + nz * 0.35)
          .some(o => o !== b && contains(o, x + nx * 0.35, z + nz * 0.35)), clear);
      if (!front || (!contained.includes(b) && !exact.includes(b) && front.d > limit)) continue;
      const score = front.score;
      if (!best || score < best.score || (score === best.score && b.id < best.b.id)) best = { b, front, score };
    }
    return best;
  };
  const entries = [], doors = new Map(), result = new Map();
  for (const e of [...elements].sort(byId)) {
    const tags = e.tags ?? {}, labels = parseHouseNumbers(tags);
    const entrance = e.type === 'node' && usefulEntrance(tags);
    if (!labels && !entrance) continue;
    const onBuilding = tags.building && tags.building !== 'no' || tags['building:part'] && tags['building:part'] !== 'no';
    const points = e.type === 'node' ? [toLocal(e.lat, e.lon)]
      : onBuilding ? polygonsOf(e).map(p => centroid(p.outer)) : [];
    for (const [x, z] of points) {
      if (!inside(x, z)) continue;
      const point = { x, z, entrance, street: tags['addr:street'], building: onBuilding ? e.id : null };
      const hit = find(point, entrance ? 2 : 10);
      if (!hit) continue;
      if (entrance && !labels) {
        const list = doors.get(hit.b) ?? [];
        list.push({ ...point, ...hit }); doors.set(hit.b, list);
      }
      if (labels) entries.push({ ...point, ...hit, ...labels, node: e.type === 'node' });
    }
  }
  // Přesně mapované vchody > adresní bod > adresa na budově. Pro dorovnání neadresovaného
  // vchodu použij jen stejnou hranu, aby se adresa z ulice nepřestěhovala do dvora.
  entries.sort((a, b) => Number(b.entrance) - Number(a.entrance) ||
    Number(b.node) - Number(a.node) || Number(!!b.red && !!b.blue) - Number(!!a.red && !!a.blue));
  for (const e of entries) {
    const list = result.get(e.b) ?? [];
    const same = list.find(p => (p.street === e.front.street ||
      (!e.street || !p.namedStreet) && e.red && e.red === p.red && e.blue && e.blue === p.blue) &&
      (e.red && e.red === p.red || e.blue && e.blue === p.blue) &&
      (!e.red || !p.red || e.red === p.red) && (!e.blue || !p.blue || e.blue === p.blue));
    if (same) { same.red ||= e.red; same.blue ||= e.blue; continue; }

    const busy = f => list.some(p => Math.hypot(p.x - f.x, p.z - f.z) < 0.35);
    let front = e.front, dMin = 14;
    if (!e.entrance) for (const d of doors.get(e.b) ?? []) {
      if (d.front.edge !== e.front.edge || d.front.street !== e.front.street || busy(d.front)) continue;
      const dist = Math.hypot(d.x - e.front.x, d.z - e.front.z);
      if (dist < dMin) { front = d.front; dMin = dist; }
    }
    if (busy(front)) continue; // při neodlišitelných polohách nevrstvíme čísla přes sebe
    list.push({ red: e.red, blue: e.blue, street: front.street, namedStreet: !!e.street,
      edge: front.edge, u: front.u, y: 2.15, x: front.x, z: front.z });
    result.set(e.b, list);
  }
  return result;
}

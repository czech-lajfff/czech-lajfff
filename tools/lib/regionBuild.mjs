// Čistá logika stavby dat okolí Prahy (bez IO): sdílí ji tools/build-region.mjs a unit testy nad fixture.
// Souřadnice jsou lokální metry (lib/proj.mjs), mřížky jsou řádky po z (index iz * nx + ix).

// ---------- linie (silnice, železnice, řeky) ----------
/** Douglas–Peucker na plochém poli [x0, z0, ...] */
export function simplifyLine(p, tol) {
  const n = p.length / 2;
  if (n <= 2) return p.slice();
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const ax = p[a * 2], az = p[a * 2 + 1], bx = p[b * 2], bz = p[b * 2 + 1];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    let best = -1, bd = tol * tol;
    for (let i = a + 1; i < b; i++) {
      const px = p[i * 2], pz = p[i * 2 + 1];
      let t = l2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
      t = Math.max(0, Math.min(1, t));
      const ex = ax + dx * t - px, ez = az + dz * t - pz;
      const d2 = ex * ex + ez * ez;
      if (d2 > bd) { bd = d2; best = i; }
    }
    if (best >= 0) { keep[best] = 1; stack.push([a, best], [best, b]); }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(p[i * 2], p[i * 2 + 1]);
  return out;
}

/** druh linie z OSM tagů (nebo null) */
export function lineKind(t) {
  if (!t || t.tunnel === 'yes' || t.tunnel === 'building_passage') return null;
  const hw = t.highway;
  if (hw === 'motorway' || hw === 'trunk' || hw === 'primary' || hw === 'secondary') return hw;
  if (hw === 'motorway_link' || hw === 'trunk_link') return 'link';
  if (t.railway === 'rail' && !t.service) return 'rail';
  if (t.waterway === 'river') return 'river';
  return null;
}

/**
 * OSM elementy (out geom) → linie okolí. Linie celé uvnitř `skipRect` (vnitřek herní oblasti, kde je detailní
 * mapa) se vynechají. Výstup je seřazený (deterministický).
 */
export function buildLines(elements, toLocal, { tol = 6, skipRect = null } = {}) {
  const out = [];
  for (const el of elements) {
    if (el.type !== 'way' || !el.geometry) continue;
    const k = lineKind(el.tags);
    if (!k) continue;
    const p = [];
    for (const g of el.geometry) { const [x, z] = toLocal(g.lat, g.lon); p.push(x, z); }
    if (skipRect) {
      let inside = true;
      for (let i = 0; i < p.length && inside; i += 2) {
        if (p[i] < skipRect.minX || p[i] > skipRect.maxX || p[i + 1] < skipRect.minZ || p[i + 1] > skipRect.maxZ) inside = false;
      }
      if (inside) continue;
    }
    out.push({ id: el.id, k, p: simplifyLine(p, tol) });
  }
  out.sort((a, b) => a.id - b.id);
  return out.map(({ k, p }) => ({ k, p }));
}

// ---------- polygony ----------
/** spojí otevřené úseky (pole bodů {lat, lon}) do uzavřených prstenců */
export function joinRings(ways) {
  const segs = ways.filter((w) => w && w.length >= 2).map((w) => w.slice());
  const rings = [];
  const same = (a, b) => a.lat === b.lat && a.lon === b.lon;
  while (segs.length) {
    let ring = segs.shift();
    let grown = true;
    while (!same(ring[0], ring[ring.length - 1]) && grown) {
      grown = false;
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        const end = ring[ring.length - 1];
        if (same(s[0], end)) ring = ring.concat(s.slice(1));
        else if (same(s[s.length - 1], end)) ring = ring.concat(s.slice(0, -1).reverse());
        else if (same(s[s.length - 1], ring[0])) ring = s.concat(ring.slice(1));
        else if (same(s[0], ring[0])) ring = s.slice(1).reverse().concat(ring);
        else continue;
        segs.splice(i, 1);
        grown = true;
        break;
      }
    }
    if (ring.length >= 4 && same(ring[0], ring[ring.length - 1])) rings.push(ring);
  }
  return rings;
}

/** vnější a vnitřní prstence elementu (uzavřená cesta nebo multipolygon) v lokálních m (bez opakovaného bodu) */
export function elementRings(el, toLocal) {
  const conv = (ring) => {
    const p = [];
    for (let i = 0; i < ring.length - 1; i++) { const [x, z] = toLocal(ring[i].lat, ring[i].lon); p.push(round1(x), round1(z)); }
    return p;
  };
  if (el.type === 'way') {
    const g = el.geometry;
    if (!g || g.length < 4 || g[0].lat !== g[g.length - 1].lat || g[0].lon !== g[g.length - 1].lon) return null;
    return { outer: [conv(g)], inner: [] };
  }
  if (el.type === 'relation' && el.members) {
    const outer = joinRings(el.members.filter((m) => m.type === 'way' && m.role !== 'inner').map((m) => m.geometry)).map(conv);
    const inner = joinRings(el.members.filter((m) => m.type === 'way' && m.role === 'inner').map((m) => m.geometry)).map(conv);
    return outer.length ? { outer, inner } : null;
  }
  return null;
}

export const round1 = (v) => Math.round(v * 10) / 10;

export function pointInRing(x, z, r) {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const zi = r[i + 1], zj = r[j + 1];
    if ((zi > z) !== (zj > z) && x < ((r[j] - r[i]) * (z - zi)) / (zj - zi) + r[i]) inside = !inside;
  }
  return inside;
}

export function ringArea(r) {
  let a = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += (r[j] + r[i]) * (r[j + 1] - r[i + 1]);
  return Math.abs(a / 2);
}

// ---------- letiště ----------
const DESIGNATOR = /^(\d{2})([LRC]?)\/(\d{2})([LRC]?)$/;

/**
 * Prvky letiště z OSM: obrys areálu, dráhy (spojené podle ref), pojezdové dráhy, odbavovací plochy, budovy
 * uvnitř areálu, stání. Bez jmen provozoven a značek (jen terminály a hangáry podle typu).
 */
export function extractAirport(elements, toLocal) {
  const aero = elements.find((e) => e.tags?.aeroway === 'aerodrome');
  const aeroRings = aero ? elementRings(aero, toLocal) : null;
  if (!aeroRings) throw new Error('letiště: chybí aeroway=aerodrome');
  const aerodrome = aeroRings.outer.slice().sort((a, b) => ringArea(b) - ringArea(a))[0];
  const inside = (x, z) => pointInRing(x, z, aerodrome);

  // dráhy: spojit kusy se stejným ref, betonové (travnatou 05/23 pro ultralighty vynechat)
  const byRef = new Map();
  for (const e of elements) {
    const t = e.tags;
    if (e.type !== 'way' || t?.aeroway !== 'runway' || !t.ref || t.surface === 'grass' || !e.geometry) continue;
    const pts = e.geometry.map((g) => toLocal(g.lat, g.lon));
    if (!byRef.has(t.ref)) byRef.set(t.ref, { w: Number(t.width) || 45, pts: [] });
    byRef.get(t.ref).pts.push(...pts);
  }
  const runways = [];
  for (const [ref, r] of [...byRef.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const m = DESIGNATOR.exec(ref);
    if (!m) continue;
    // nejvzdálenější dvojice bodů = konce dráhy
    let best = [r.pts[0], r.pts[0]], bd = -1;
    for (const a of r.pts) for (const b of r.pts) { const d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (d > bd) { bd = d; best = [a, b]; } }
    let [a, b] = best;
    // kurz z a do b (0 = sever = −z, π/2 = východ = +x)
    const course = (p, q) => { let c = Math.atan2(q[0] - p[0], -(q[1] - p[1])); if (c < 0) c += Math.PI * 2; return c; };
    // konec s nižším označením (např. 06) leží tam, odkud se letí kurzem ~060°
    const low = Number(m[1]) * 10 * (Math.PI / 180);
    const diff = (x, y) => Math.abs(((x - y + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
    if (diff(course(a, b), low) > diff(course(b, a), low)) [a, b] = [b, a];
    runways.push({
      ref, w: r.w, length: Math.round(bd),
      ends: [
        { id: m[1] + m[2], x: round1(a[0]), z: round1(a[1]), course: Math.round(course(a, b) * 1e4) / 1e4 },
        { id: m[3] + m[4], x: round1(b[0]), z: round1(b[1]), course: Math.round(course(b, a) * 1e4) / 1e4 },
      ],
    });
  }

  const taxiways = [];
  const aprons = [];
  const buildings = [];
  const stands = [];
  for (const e of elements) {
    const t = e.tags ?? {};
    if (e.type === 'way' && (t.aeroway === 'taxiway' || t.aeroway === 'taxilane') && e.geometry) {
      const p = [];
      for (const g of e.geometry) { const [x, z] = toLocal(g.lat, g.lon); p.push(round1(x), round1(z)); }
      if (!inside(p[0], p[1]) && !inside(p[p.length - 2], p[p.length - 1])) continue;
      taxiways.push({ id: e.id, w: Number(t.width) || (t.aeroway === 'taxilane' ? 15 : 23), p: simplifyLine(p, 0.8).map(round1) });
    } else if ((t.aeroway === 'apron' || t.aeroway === 'blast_pad') && !t.building) {
      if (t.aeroway === 'blast_pad' && e.type === 'way' && e.geometry && e.geometry[0].lat !== e.geometry[e.geometry.length - 1].lat) continue;
      const r = elementRings(e, toLocal);
      if (!r) continue;
      for (const o of r.outer) if (inside(o[0], o[1])) aprons.push({ id: e.id, p: o, ...(r.inner.length ? { holes: r.inner } : {}) });
    } else if (t.building || t.aeroway === 'terminal' || t.aeroway === 'hangar' || t.aeroway === 'tower') {
      const r = elementRings(e, toLocal);
      if (!r) continue;
      const k = t.aeroway === 'terminal' ? 'terminal' : t.aeroway === 'hangar' || t.building === 'hangar' ? 'hangar' : t.aeroway === 'tower' || t['tower:type'] === 'airport_control' ? 'tower' : 'building';
      const lv = Number(t['building:levels']);
      const h = Number.parseFloat(t.height) || (lv ? lv * 3.5 : { terminal: 15, hangar: 18, tower: 30, building: 8 }[k]);
      for (const o of r.outer) {
        let cx = 0, cz = 0;
        for (let i = 0; i < o.length; i += 2) { cx += o[i]; cz += o[i + 1]; }
        cx /= o.length / 2; cz /= o.length / 2;
        if (!inside(cx, cz)) continue;
        const name = k === 'terminal' && /^Termin[aá]l \d$/.test(t.name ?? '') ? t.name.replace('Terminal', 'Terminál') : undefined;
        buildings.push({ id: e.id, p: o, ...(r.inner.length ? { holes: r.inner } : {}), h: round1(h), k, ...(name ? { name } : {}) });
      }
    } else if (e.type === 'way' && t.aeroway === 'parking_position' && e.geometry?.length >= 2) {
      // poslední bod = zastavení nosu u terminálu, směr ven = od posledního k prvnímu bodu
      const g = e.geometry;
      const [x1, z1] = toLocal(g[g.length - 1].lat, g[g.length - 1].lon);
      const [x0, z0] = toLocal(g[0].lat, g[0].lon);
      if (!inside(x1, z1)) continue;
      stands.push({ id: e.id, x: round1(x1), z: round1(z1), h: Math.round(Math.atan2(x0 - x1, z0 - z1) * 1e4) / 1e4 });
    }
  }
  const byId = (a, b) => a.id - b.id;
  const strip = (arr) => arr.sort(byId).map(({ id, ...rest }) => rest);
  return { aerodrome, runways, taxiways: strip(taxiways), aprons: strip(aprons), buildings: strip(buildings), stands: strip(stands) };
}

// ---------- mřížky ----------
/** maska polygonů (sudá–lichá pravidla, díry) na mřížce s počátkem (x0, z0) a buňkou cell */
export function rasterRings(rings, g) {
  const mask = new Uint8Array(g.nx * g.nz);
  for (let iz = 0; iz < g.nz; iz++) {
    const z = g.z0 + iz * g.cell;
    const xs = [];
    for (const r of rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const zi = r[i + 1], zj = r[j + 1];
      if ((zi > z) !== (zj > z)) xs.push(r[i] + ((z - zi) / (zj - zi)) * (r[j] - r[i]));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const a = Math.max(0, Math.ceil((xs[k] - g.x0) / g.cell)), b = Math.min(g.nx - 1, Math.floor((xs[k + 1] - g.x0) / g.cell));
      for (let ix = a; ix <= b; ix++) mask[iz * g.nx + ix] = 1;
    }
  }
  return mask;
}

/** vzdálenost (m) od masky, chamfer 3–4 */
export function distanceField(mask, nx, nz, cell) {
  const INF = 1e9, d = new Float32Array(nx * nz);
  for (let i = 0; i < d.length; i++) d[i] = mask[i] ? 0 : INF;
  const a = cell, b = cell * Math.SQRT2;
  for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
    const i = z * nx + x;
    let v = d[i];
    if (x > 0) v = Math.min(v, d[i - 1] + a);
    if (z > 0) { v = Math.min(v, d[i - nx] + a); if (x > 0) v = Math.min(v, d[i - nx - 1] + b); if (x < nx - 1) v = Math.min(v, d[i - nx + 1] + b); }
    d[i] = v;
  }
  for (let z = nz - 1; z >= 0; z--) for (let x = nx - 1; x >= 0; x--) {
    const i = z * nx + x;
    let v = d[i];
    if (x < nx - 1) v = Math.min(v, d[i + 1] + a);
    if (z < nz - 1) { v = Math.min(v, d[i + nx] + a); if (x < nx - 1) v = Math.min(v, d[i + nx + 1] + b); if (x > 0) v = Math.min(v, d[i + nx - 1] + b); }
    d[i] = v;
  }
  return d;
}

/** min/max filtr ve čtverci (2r+1)² (separabilně) */
export function rankFilter(src, nx, nz, r, isMin) {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  const pick = isMin ? Math.min : Math.max;
  for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
    let v = src[z * nx + x];
    for (let k = Math.max(0, x - r); k <= Math.min(nx - 1, x + r); k++) v = pick(v, src[z * nx + k]);
    tmp[z * nx + x] = v;
  }
  for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
    let v = tmp[z * nx + x];
    for (let k = Math.max(0, z - r); k <= Math.min(nz - 1, z + r); k++) v = pick(v, tmp[k * nx + x]);
    out[z * nx + x] = v;
  }
  return out;
}

/** Gaussovo rozmazání (sigma v buňkách), okraje se drží */
export function blur(src, nx, nz, sigma) {
  if (sigma <= 0) return src.slice();
  const R = Math.ceil(sigma * 3), w = [];
  let s = 0;
  for (let k = -R; k <= R; k++) { const v = Math.exp(-(k * k) / (2 * sigma * sigma)); w.push(v); s += v; }
  for (let k = 0; k < w.length; k++) w[k] /= s;
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
    let v = 0;
    for (let k = -R; k <= R; k++) v += src[z * nx + Math.min(nx - 1, Math.max(0, x + k))] * w[k + R];
    tmp[z * nx + x] = v;
  }
  for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
    let v = 0;
    for (let k = -R; k <= R; k++) v += tmp[Math.min(nz - 1, Math.max(0, z + k)) * nx + x] * w[k + R];
    out[z * nx + x] = v;
  }
  return out;
}

/** bilineární vzorek mřížky {x0, z0, cell, nx, nz, heights} (okraje se drží) */
export function sampleGrid(g, x, z) {
  const fx = (x - g.x0) / g.cell, fz = (z - g.z0) / g.cell;
  const ix = Math.max(0, Math.min(g.nx - 2, Math.floor(fx))), iz = Math.max(0, Math.min(g.nz - 2, Math.floor(fz)));
  const tx = Math.max(0, Math.min(1, fx - ix)), tz = Math.max(0, Math.min(1, fz - iz));
  const h = g.heights, n = g.nx;
  return (h[iz * n + ix] * (1 - tx) + h[iz * n + ix + 1] * tx) * (1 - tz) + (h[(iz + 1) * n + ix] * (1 - tx) + h[(iz + 1) * n + ix + 1] * tx) * tz;
}

export const smoothstep = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

/**
 * Napojí výšky okolí na městský terén: uvnitř městské mřížky převezme její výšky, venku přičte rozdíl
 * (město − okolí) na nejbližším bodě okraje, který slábne do vzdálenosti `band` m. Výsledek nemá schod.
 */
export function blendToCity(grid, city, band = 2000) {
  const cx0 = city.x0, cz0 = city.z0, cx1 = city.x0 + (city.nx - 1) * city.cell, cz1 = city.z0 + (city.nz - 1) * city.cell;
  const src = { ...grid, heights: grid.heights.slice() };
  const out = grid.heights;
  for (let iz = 0; iz < grid.nz; iz++) for (let ix = 0; ix < grid.nx; ix++) {
    const x = grid.x0 + ix * grid.cell, z = grid.z0 + iz * grid.cell;
    const qx = Math.max(cx0, Math.min(cx1, x)), qz = Math.max(cz0, Math.min(cz1, z));
    const d = Math.hypot(x - qx, z - qz);
    const i = iz * grid.nx + ix;
    if (d === 0) { out[i] = sampleGrid(city, x, z); continue; }
    if (d >= band) continue;
    const delta = sampleGrid(city, qx, qz) - sampleGrid(src, qx, qz);
    out[i] = src.heights[i] + delta * (1 - smoothstep(0, band, d));
  }
}

/** rovina y = y0 + gx (x − x0) + gz (z − z0) metodou nejmenších čtverců ze vzorků [x, z, y] */
export function fitPlane(samples) {
  let n = 0, sx = 0, sz = 0, sy = 0;
  for (const [x, z, y] of samples) { n++; sx += x; sz += z; sy += y; }
  const x0 = sx / n, z0 = sz / n, y0 = sy / n;
  let xx = 0, xz = 0, zz = 0, xy = 0, zy = 0;
  for (const [x, z, y] of samples) {
    const a = x - x0, b = z - z0, c = y - y0;
    xx += a * a; xz += a * b; zz += b * b; xy += a * c; zy += b * c;
  }
  const det = xx * zz - xz * xz;
  const gx = det ? (xy * zz - zy * xz) / det : 0, gz = det ? (zy * xx - xy * xz) / det : 0;
  return { x0, z0, y0, gx, gz };
}
export const planeAt = (pl, x, z) => pl.y0 + pl.gx * (x - pl.x0) + pl.gz * (z - pl.z0);

/** zarovná výšky uvnitř masky do roviny a plynule přejde do okolí v pásu `band` m */
export function flattenToPlane(grid, mask, plane, band = 400) {
  const dist = distanceField(mask, grid.nx, grid.nz, grid.cell);
  for (let iz = 0; iz < grid.nz; iz++) for (let ix = 0; ix < grid.nx; ix++) {
    const i = iz * grid.nx + ix;
    if (dist[i] >= band) continue;
    const y = planeAt(plane, grid.x0 + ix * grid.cell, grid.z0 + iz * grid.cell);
    grid.heights[i] = y + (grid.heights[i] - y) * smoothstep(0, band, dist[i]);
  }
}

// ---------- krajinný pokryv ----------
/** paleta textury okolí (index = hodnota pixelu) a převod tříd ESA WorldCover */
export const LANDCOVER_PALETTE = [
  [164, 156, 144], // 0 zástavba (50)
  [78, 118, 55],   // 1 les (10)
  [107, 136, 70],  // 2 křoviny (20)
  [124, 160, 84],  // 3 louky (30)
  [158, 152, 96],  // 4 pole (40)
  [184, 172, 146], // 5 holá půda (60)
  [236, 238, 240], // 6 sníh (70)
  [47, 93, 112],   // 7 voda (80)
  [96, 136, 92],   // 8 mokřad (90)
  [125, 150, 105], // 9 mech, lišejník (100)
  [139, 135, 85],  // 10 pole tmavší (střídání lánů)
  [170, 164, 110], // 11 pole světlejší
];
const WC_TO_IDX = new Map([[10, 1], [20, 2], [30, 3], [40, 4], [50, 0], [60, 5], [70, 6], [80, 7], [90, 8], [95, 8], [100, 9]]);
export const wcIndex = (v) => WC_TO_IDX.get(v) ?? 3;

/**
 * Rastr krajinného pokryvu S × S pro obdélník rect: nejbližší pixel WorldCover (meta: lon0, lat0, dLon, dLat,
 * width, height), převod na index palety, většinový filtr 3 × 3 proti šumu a střídání odstínu polí po lánech.
 */
export function landcoverRaster(wc, meta, rect, S, toLatLon) {
  const out = new Uint8Array(S * S);
  const W = rect.maxX - rect.minX, H = rect.maxZ - rect.minZ;
  for (let py = 0; py < S; py++) {
    const z = rect.minZ + ((py + 0.5) * H) / S;
    for (let px = 0; px < S; px++) {
      const x = rect.minX + ((px + 0.5) * W) / S;
      const [lat, lon] = toLatLon(x, z);
      const ix = Math.floor((lon - meta.lon0) / meta.dLon), iy = Math.floor((lat - meta.lat0) / meta.dLat);
      const v = ix >= 0 && iy >= 0 && ix < meta.width && iy < meta.height ? wc[iy * meta.width + ix] : 40;
      out[py * S + px] = wcIndex(v);
    }
  }
  const f = majority3(out, S);
  // pole: odstín podle „lánu“ (hash buňky ~300 m natočené mřížky), aby krajina nebyla jednolitá
  for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
    const i = py * S + px;
    if (f[i] !== 4) continue;
    const x = rect.minX + ((px + 0.5) * W) / S, z = rect.minZ + ((py + 0.5) * H) / S;
    const u = Math.floor((x * 0.94 + z * 0.34) / 310), v = Math.floor((z * 0.94 - x * 0.34) / 190);
    const hsh = ((u * 73856093) ^ (v * 19349663)) >>> 0;
    const m = hsh % 5;
    f[i] = m === 0 ? 10 : m === 1 ? 11 : 4;
  }
  return f;
}

function majority3(src, S) {
  const out = new Uint8Array(src.length);
  const cnt = new Uint8Array(16);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    cnt.fill(0);
    let best = src[y * S + x], bc = 0;
    for (let dy = -1; dy <= 1; dy++) {
      const yy = Math.max(0, Math.min(S - 1, y + dy));
      for (let dx = -1; dx <= 1; dx++) {
        const v = src[yy * S + Math.max(0, Math.min(S - 1, x + dx))];
        const c = ++cnt[v];
        if (c > bc) { bc = c; best = v; }
      }
    }
    out[y * S + x] = bc >= 4 ? best : src[y * S + x];
  }
  return out;
}

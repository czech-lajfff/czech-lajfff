// Rozmístění bez závislosti na rendereru. Souřadnice jsou v lokálních metrech.
import { pointInRing, ringArea } from './outline.mjs';
import { FUEL_POST, FUEL_PUMP } from '../../src/data/fuelDims.mjs';

const round = (n) => Math.round(n * 100) / 100;
const edges = (p) => Array.from({ length: p.length / 2 }, (_, i) =>
  [p[i * 2], p[i * 2 + 1], p[(i * 2 + 2) % p.length], p[(i * 2 + 3) % p.length]]);
const bounds = (p) => edges(p).reduce(([x0, z0, x1, z1], [x, z]) =>
  [Math.min(x0, x), Math.min(z0, z), Math.max(x1, x), Math.max(z1, z)], [Infinity, Infinity, -Infinity, -Infinity]);
const intersects = ([a,b,c,d], [e,f,g,h], margin = 0) => a <= g + margin && c >= e - margin && b <= h + margin && d >= f - margin;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
function pointDist(x, z, [ax, az, bx, bz]) {
  const dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
  return Math.hypot(x - ax - t * dx, z - az - t * dz);
}
const cross = (ax, az, bx, bz, x, z) => (bx - ax) * (z - az) - (bz - az) * (x - ax);
function segmentDist(a, b) {
  const [ax, az, bx, bz] = a, [cx, cz, dx, dz] = b;
  if (cross(...a, cx, cz) * cross(...a, dx, dz) < 0 && cross(...b, ax, az) * cross(...b, bx, bz) < 0) return 0;
  return Math.min(pointDist(ax, az, b), pointDist(bx, bz, b), pointDist(cx, cz, a), pointDist(dx, dz, a));
}
const ringDist = (x, z, p) => Math.min(...edges(p).map((e) => pointDist(x, z, e)));
const polyDist = (x, z, p) => pointInRing(x, z, p) ? 0 : ringDist(x, z, p);
function overlaps(p, q, margin) {
  return pointInRing(p[0], p[1], q) || pointInRing(q[0], q[1], p)
    || edges(p).some((a) => edges(q).some((b) => segmentDist(a, b) <= margin));
}
function contained(p, q, holes = []) {
  const verts = edges(p), boundary = [q, ...holes].flatMap(edges);
  return verts.every((a) => pointInRing(a[0], a[1], q) && !holes.some((h) => pointInRing(a[0], a[1], h))
    && !boundary.some((b) => segmentDist(a, b) < 0.02))
    && !holes.some((h) => pointInRing(h[0], h[1], p));
}
function rect(x, z, yaw, hx, hz) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [[-hx,-hz],[hx,-hz],[hx,hz],[-hx,hz]].flatMap(([u,v]) => [x + c*u + s*v, z - s*u + c*v]);
}
function frame(p) {
  const [ax, az, bx, bz] = edges(p).reduce((a, b) => length(b) > length(a) ? b : a);
  const yaw = Math.atan2(az - bz, bx - ax), c = Math.cos(yaw), s = Math.sin(yaw);
  const local = edges(p).flatMap(([x,z]) => [x*c-z*s, x*s+z*c]);
  const [u0,v0,u1,v1] = bounds(local);
  return { yaw, du: u1-u0, dv: v1-v0, at: (u,v) => {
    u = u0 + u*(u1-u0); v = v0 + v*(v1-v0);
    return [u*c+v*s, -u*s+v*c];
  } };
}
export const fuelSiteContains = (site, x, z) => pointInRing(x, z, site.p)
  && !site.holes?.some((h) => pointInRing(x, z, h));

const length = ([ax,az,bx,bz]) => Math.hypot(bx-ax,bz-az);
const SHOP = new Set(['retail', 'kiosk', 'commercial', 'service']);

/** Jeden objekt na mapovaný přístřešek; bez obrysu zůstává pouze POI. */
export function layoutFuelStations(pois, buildings, roads, noBuild = [], isShop = () => false, onPlacement = () => {}, isRoof = () => true) {
  const blocks = buildings.map((b) => ({ ...b, source: b, box: bounds(b.p) }));
  const excluded = noBuild.map((a) => ({ p: a.p, box: bounds(a.p) }));
  const roofs = blocks.filter((b) => b.id != null && b.t === 'roof' && isRoof(b.source) && Math.abs(ringArea(b.p)) >= 35 && Math.abs(ringArea(b.p)) <= 1500);
  // U městských ulic počítáme konzervativně s nejširším generovaným chodníkem (2,6 m).
  // Vnitřní obslužná komunikace smí vést pod mapovanou střechou, nikoli skrz stojan nebo sloup.
  const withSidewalk = new Set(['primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street']);
  const ways = roads.filter((r) => !r.bridge && !r.tunnel && r.p.length >= 4).map((r) => ({
    box: bounds(r.p), w: (r.w ?? 5) / 2 + 0.6 + (withSidewalk.has(r.t?.replace('_link', '')) ? 2.6 : 0),
    service: r.t === 'service', e: edges(r.p).slice(0, -1),
  }));
  const sites = pois.filter((p) => p.p);
  const used = new Set(), result = [];
  for (const poi of [...sites, ...pois.filter((p) => !p.p)]) {
    const { x, z } = poi;
    if (!poi.p && sites.some((a) => fuelSiteContains(a, x, z))) continue;
    const search = poi.p ? bounds(poi.p) : [x-21, z-21, x+21, z+21];
    const candidates = roofs.filter((b) => intersects(search, b.box)).map((b) => ({ b, d: polyDist(x,z,b.p) }))
      .filter(({ b,d }) => {
        if (!poi.p) return d <= 21;
        const [cx, cz] = frame(b.p).at(0.5, 0.5);
        return fuelSiteContains(poi, cx, cz);
      })
      .sort((a,b) => a.d-b.d || a.b.id-b.b.id);
    // Jeden bod obvykle reprezentuje celý areál, plocha může vymezovat několik skutečných střech.
    const mapped = (poi.p ? candidates : candidates.slice(0,1)).map(({ b }) => b);
    for (const b of mapped) {
      if (used.has(b.source)) continue;
      const nearby = blocks.filter((other) => intersects(b.box, other.box, 30));
      const road = ways.filter((w) => intersects(b.box, w.box, w.w)).flatMap((w) => w.e.map((e) => ({ e, w: w.w, service: w.service })));
      const hitsRoad = (p, { e, w }) => pointInRing(e[0], e[1], p) || edges(p).some((a) => segmentDist(a, e) <= w);
      if (road.some((r) => !r.service && hitsRoad(b.p, r))
        || excluded.some((a) => intersects(b.box, a.box) && overlaps(b.p, a.p, 0))) continue;
      const free = (p) => !nearby.some((other) => other !== b && overlaps(p, other.p, 0.35))
        && !road.some((r) => hitsRoad(p, r));
      if (result.some((other) => overlaps(b.p, other.p, 0))) continue;
      const f = frame(b.p);
      const [cx, cz] = f.at(0.5, 0.5);
      const solids = [];
      const add = (kind,u,v) => {
        const [px,pz] = f.at(u,v), dim = kind === 'post' ? FUEL_POST : FUEL_PUMP;
        const footprint = rect(px,pz,f.yaw,...dim);
        if (contained(footprint,b.p,b.holes) && free(footprint)
          && !solids.some((s) => overlaps(footprint,rect(s.x,s.z,f.yaw,...(s.kind === 'post' ? FUEL_POST : FUEL_PUMP)),0.3))) {
          solids.push({ kind, x: round(px), z: round(pz) });
        }
      };
      for (const v of [0.5,0.22,0.78]) {
        add('post',0.15,v); add('post',0.85,v);
        if (solids.length >= 2) break;
      }
      for (const u of f.du > 21 ? [0.28,0.5,0.72] : [0.34,0.66]) {
        const count = solids.length;
        for (const v of [0.5,0.28,0.72]) { add('pump',u,v); if (solids.length > count) break; }
      }
      if (!solids.some((s) => s.kind === 'pump') || !solids.some((s) => s.kind === 'post')) continue;
      const shop = nearby.filter((s) => s !== b && polyDist(cx,cz,s.p) < 28
        && (isShop(s.source) || (poi.p && SHOP.has(s.t) && s.h <= 13 && Math.abs(ringArea(s.p)) <= 500
          && edges(s.p).every(([x,z]) => fuelSiteContains(poi, x, z)))))
        .sort((a,b) => polyDist(cx,cz,a.p)-polyDist(cx,cz,b.p))[0];
      result.push({ x: round(cx), z: round(cz), yaw: round(f.yaw * 1000) / 1000, p: Array.from(b.p, round), ...(b.holes?.length && { holes: b.holes.map((h) => Array.from(h, round)) }),
        roof: b.id, ...(shop && { shop: shop.id }),
        clearance: clamp(b.minH ?? (b.h ? b.h - 0.55 : 4.1), 3.4, 6), solids });
      used.add(b.source);
      onPlacement(b.source, shop?.source);
    }
  }
  return result;
}

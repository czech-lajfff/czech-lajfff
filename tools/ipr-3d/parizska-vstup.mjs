// Jediný případ z docs/PARIZSKA-VSTUP.md. Metry x/z, plný obrys, nikoli LOD1.
// Obrysy a POI © přispěvatelé OpenStreetMap (ODbL 1.0).
import assert from 'node:assert/strict';
import clipping from 'polygon-clipping';
import { inRing } from './geometry.mjs';

export const side = 3414032174, front = 3413996990;
export const radius = .35, reach = 2.2;
const sub = ([x,z], [a,b]) => [x-a, z-b];
const dot = ([x,z], [a,b]) => x*a + z*b;
const length = v => Math.hypot(...v);
const shift = ([x,z], [dx,dz], t) => [x+t*dx, z+t*dz];
const same = (a,b) => a[0] === b[0] && a[1] === b[1];
const edges = ring => ring.map((a,i) => [a, ring[(i+1) % ring.length]]);

function one(list, id) {
  const found = list.filter(b => b.id === id);
  assert.equal(found.length, 1, 'Nejednoznačné ID ' + id);
  return found[0];
}

export function project(p, a, b) {
  const d = sub(b,a);
  assert.ok(length(d) > 0);
  const t = Math.max(0, Math.min(1, dot(sub(p,a),d) / dot(d,d)));
  const foot = shift(a,d,t);
  return { t, foot, distance: length(sub(p,foot)) };
}

export function analyse({ buildings, pois }) {
  const [house, next] = [37086978, 37086980].map(id => {
    const b = one(buildings,id);
    assert.ok(!b.holes?.length && !b.minH && b.h >= 2.2);
    return Array.from({ length: b.p.length/2 }, (_,i) => [b.p[2*i], b.p[2*i+1]]);
  });
  const u = house[9], v = next[0], p = house[8], corner = house[0];
  assert.deepEqual(house.slice(6,9).reverse(), next.slice(1,4));
  const walls = [...edges(house), ...edges(next)];
  // Nezávislá předpověď Places.snap. Ověřit i proti skutečným dveřím:
  // další dům, jiný výběr při shodě nebo zvláštní vchod by výsledek změnily.
  function snap(id, x, z, edge) {
    const poi = one(pois,id);
    assert.deepEqual([poi.k,poi.x,poi.z], ['shop',x,z]);
    assert.ok(inRing([x,z],house));
    const hits = walls.map(([a,b],i) => ({ i, ...project([x,z],a,b) })).sort((a,b) => a.distance-b.distance);
    const { i, t, foot, distance } = hits[0];
    assert.ok(i === edge && distance < hits[1].distance && t > 0 && t < 1);
    const marker = shift(foot,sub([x,z],foot),.9/distance);
    assert.ok(inRing(marker,house));
    return { id, edge, foot, distance, second: hits[1].distance, marker };
  }
  const shop = snap(side,-111.5,-197.2,8), control = snap(front,-119,-206.6,9);
  const m = shop.marker;
  // Jen pro důkaz: trojúhelník PUV celý leží do |UV| od skutečné zdi PU.
  const gap = sub(v,u), width = length(gap);
  assert.ok(width < radius && width > 0);
  const merged = clipping.union([house],[next],[[p,u,v]]);
  assert.ok(merged.length === 1 && merged[0].length === 1);
  const outer = edges(merged[0][0].slice(0,-1));
  const real = outer.filter(([a,b]) => !(same(a,u) && same(b,v) || same(a,v) && same(b,u)));
  assert.equal(real.length, outer.length-1);
  for (const [a,b] of real) {
    assert.ok(walls.some(([c,d]) => same(a,c) && same(b,d) || same(a,d) && same(b,c)));
  }
  const nearest = project(m,u,corner);
  assert.ok(nearest.t > 0 && nearest.t < 1);
  assert.equal(Math.min(...real.map(([a,b]) => project(m,a,b).distance)), nearest.distance);
  // I při přechodu přes pomocnou hranu UV zůstane prvních r metrů
  // v disku kolem V: cos úhlu mezi paprskem a UV je všude > 1/2.
  const ends = [sub(u,m),sub(v,m)];
  const cosMin = Math.min(...ends.map(e => dot(e,gap))) / (width*Math.max(...ends.map(length)));
  assert.ok(cosMin > .5 && project(m,u,v).distance > nearest.distance);
  const normal = sub(nearest.foot,m).map(n => n/nearest.distance);
  const minimum = nearest.distance + radius;
  // Dvě strany tečny, nikoli tolerance kolize. Horní mez ověřuje běžící hra.
  const at = r => shift(nearest.foot,normal,r);
  const threshold = shift(u,sub(corner,u),.3);
  return { shop, control, width, cosMin, nearest, minimum, deficit: minimum-reach,
    insideContact: at(radius-1e-6), outsideContact: at(radius+1e-6), sidewalk: at(3.1),
    threshold, trial: shift(threshold,normal,.9), approach: shift(threshold,normal,2.4) };
}

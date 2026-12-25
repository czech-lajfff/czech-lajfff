// #550 · pouze offline, OSM 142216485. Původ a meze: docs/IPR-ANEZSKY-NAHRADA.md.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import polygon from 'polygon-clipping';
import { asPolygon, cross } from './geometry.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const projected = t => t.map(([x, , z]) => [x, z]);

function plane(t, sign) {
  const [nx, ny, nz] = cross(t), [[x, y, z]] = t;
  assert.ok(ny * sign > 0, 'Chybné pořadí líce');
  return { x, y, z, dx: -nx / ny, dz: -nz / ny };
}

// Podhled a horní plocha mají OPAČNÉ úhlopříčky. Po zaokrouhlení Float32
// ani čtveřice vrcholů nemusí ležet v jedné rovině. Nevyplňovat prostor pod římsou.
export function cornice(lower, upper) {
  const parts = [];
  for (const a of lower) for (const b of upper) {
    const overlap = polygon.intersection(asPolygon(projected(a)), asPolygon(projected(b)));
    assert.equal(overlap.length, 1);
    const [ring] = overlap[0];
    assert.equal(ring.length, 4);
    const bottom = plane(a, -1), top = plane(b, 1);
    const y = (p, x, z) => p.y + p.dx * (x - p.x) + p.dz * (z - p.z);
    for (const [x, z] of ring) assert.ok(y(top, x, z) > y(bottom, x, z), 'Obrácená římsa');
    parts.push({ p: ring.slice(0, -1).flat(), bottom, top });
  }
  assert.equal(parts.length, 4);
  return parts;
}

// Jednorázově z indexovaných pozic. Rozsahy platí jen pro tento přesný
// výstup buildTileQuadrants / buildLodGeometry včetně pořadí a orientace.
export function compileFallback(near, far) {
  assert.equal(sha(JSON.stringify(near)), '465fbb0b7129770d907029f0ca6cf26a76b1317c7d4fae8441527365707eb5a4', 'Jiný plášť LOD0');
  assert.equal(sha(JSON.stringify(far)), '7d1a38475fb77c65a29700898f8314ab287b009d2f960d912ffc785c349757af', 'Jiný plášť LOD1');
  const foot = ts => Math.min(...ts.flat().map(p => p[1]));
  const caps = (ts, bottom) => ts.map(t => ({ p: projected(t).flat(), bottom, top: plane(t, 1) }));
  const body = [...near.slice(0, 4), ...near.slice(44, 56)]; // plošina a sklony
  const core = [
    ...caps(body, foot(near)),
    ...caps(near.slice(34, 42), foot(body)), // čtyři pásy štítu od okapu
  ];
  const detail = [];
  for (let i = 56; i < near.length; i += 6) {
    detail.push(...cornice(near.slice(i, i + 2), near.slice(i + 4, i + 6)));
  }
  return { core, detail, far: caps(far.slice(12), foot(far)) };
}

// Při dotazu není třeba mít k dispozici žádný z meshů.
export function readFallback(bytes) {
  assert.equal(sha(bytes), 'ed268b0f47786c272c974f8aeadf52feff798517a1ee826b973cb303ed61e646', 'Změněný profil náhrady');
  return JSON.parse(bytes);
}

// Otisky skutečných vstupních bajtů, nikoliv tvrzení odpovědi o jejím obsahu.
const matches = (bytes, hash) => bytes instanceof Uint8Array && sha(bytes) === hash;
const tileHash = 'a98741cf723164770f27e58493e45525a3fbcc263bdd7b201c2707a28c33332b';
const lodHash = '9a948cc35ea42da12128cf04db2e239377a2803853164bb560b375d35ca40a12';
const terrainHash = '28cd4e79eb3b1e2b94d27489acc3e5be5d102af0cf97a1253a3314e2a1694f02';
const roofHash = 'e23d61f193bf91496e0f5c529c11bcdd76dab03f1f0995f2ddd1bd3c5a51e21d';

// Jediná publikace pro obraz i dotaz. Dvě kladné váhy = sjednocení,
// ne volba většiny pixelů. Neznámý prostor není volné rameno.
export function layers(near, far, steps) {
  assert.ok(Number.isInteger(steps) && steps >= 0 && steps <= 16, 'Neplatná váha');
  return Object.freeze([...(steps < 16 ? [near] : []), ...(steps > 0 ? [far] : [])]);
}

export function cameraTile() {
  let near = false, far = false, ipr = false, pending = null;
  return {
    // Nová generace i při návratu na stejný klíč. Bez blízké dlaždice
    // může stále stát vzdálený blok s vlastním ověřeným obrysem.
    mount({ tile, lod, terrain } = {}) {
      pending = null;
      ipr = false;
      const ground = matches(terrain, terrainHash);
      near = ground && matches(tile, tileHash);
      far = ground && matches(lod, lodHash);
    },
    request() {
      assert.ok(near && far, 'Chybí ověřený obrys');
      pending = Symbol();
      return pending;
    },
    reply(ticket, bytes) {
      if (!pending || ticket !== pending) return 'stale';
      pending = null;
      ipr = matches(bytes, roofHash);
      return ipr ? 'ipr' : bytes == null ? '404' : 'hash';
    },
    frame(steps, detail = false) {
      assert.ok(near || far, 'Neznámý prostor');
      if (!near) return layers(null, 'far', 16);
      if (!far) return layers(detail ? 'full' : 'core', null, 0);
      return ipr ? layers('ipr0', 'ipr1', steps) : layers(detail ? 'full' : 'core', 'far', steps);
    },
  };
}

export function requireMatch(r) {
  assert.ok(Array.isArray(r.visible) && r.visible.length >= 1 && r.visible.length <= 2 &&
    new Set(r.visible).size === r.visible.length &&
    r.visible.every(id => ['full', 'core', 'far', 'ipr0', 'ipr1'].includes(id)), 'Neznámý plášť');
  assert.equal(r.rays, 1362);
  assert.deepEqual([r.tooShort, r.missed, r.displaced, r.through], [0, 0, 0, 0], 'Neshoda ramene');
  assert.ok(Number.isFinite(r.maxError) && r.maxError >= 0 && r.maxError < .001, 'Odchylka zásahu');
  // I stejný výsledek všech paprsků může skrýt špatně načasovanou výměnu.
  assert.deepEqual(r.profiles, r.visible, 'Chybné pořadí výměny plášťů a profilů');
}

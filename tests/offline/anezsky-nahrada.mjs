// #550 · pouze dočasná kombinace s #662, #666 a #673. Příprava a otisky:
// docs/IPR-ANEZSKY-NAHRADA.md. Obě původní kontroly proběhnou celé před měřením.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { bboxOf, GridIndex } from '../../src/city/spatial.ts';
import { cameraBuildingRay } from '../../src/player/cameraBuildingRay.ts';
import { cameraTile, compileFallback, layers, readFallback, requireMatch } from '../../tools/ipr-3d/anezsky-fallback.mjs';
import { checkCover, readProfile, sha } from '../../tools/ipr-3d/anezsky-volume.mjs';
import { ringArea } from '../../tools/ipr-3d/geometry.mjs';
import { result } from './anezsky-vysky.mjs';
import { profile, fitted, fallback, triangles, rays, faceHit, reports, ring, height } from './anezsky-objem.mjs';

const [full, far] = fallback, [ipr0, ipr1] = fitted;
const core = full.clone();
core.geometry = full.geometry.clone();
core.geometry.setDrawRange(0, 56 * 3); // bez říms, #662
const meshes = { full, core, far, ipr0, ipr1 };
const positions = mesh => triangles(mesh).map(t => t.map(p => p.toArray()));
const [a, b] = [positions(full), positions(far)];
const encoded = JSON.stringify(compileFallback(a, b));
const compiled = readFallback(encoded);
assert.throws(() => readFallback(encoded + ' '), /Změněný profil/);
assert.throws(() => compileFallback(a.slice(0, 56), b), /Jiný plášť LOD0/);
assert.throws(() => compileFallback(a, b.slice().reverse()), /Jiný plášť LOD1/);
checkCover(ring, [...a.slice(0, 4), ...a.slice(44, 56)]);
checkCover(ring, b.slice(12));
const ipr = readProfile(profile);
const parts = { core: compiled.core, full: [...compiled.core, ...compiled.detail], far: compiled.far, ipr0: ipr, ipr1: ipr };
console.log('Náhrada: bajty JSON, SHA-256', Buffer.byteLength(encoded), sha(encoded));

function indexFor(profiles) {
  const index = new GridIndex(16);
  for (const part of new Set(profiles.flatMap(id => parts[id]))) index.add('0,-2', part, ...bboxOf(part.p));
  return index;
}

// Reference se odvozuje jen z nakreslených líců. Žádné průměrování
// hloubek ani odhad výšky domu z maxima. Délka se kontroluje i při minutí.
function measure(visible, profiles) {
  const index = indexFor(profiles);
  const hits = [], results = [];
  let tooShort = 0, missed = 0, displaced = 0, through = 0, maxError = 0, total = 0, peak = 0;
  for (const [eye, end] of rays) {
    const ref = Math.min(...visible.map(id => faceHit(meshes[id], eye, end) ?? Infinity));
    const { hit, distance, candidates } = cameraBuildingRay(eye, end, index);
    total += candidates;
    peak = Math.max(peak, candidates);
    hits.push(ref === Infinity ? null : Math.round(ref * 1e5));
    results.push([hit, distance]);
    assert.ok(Math.abs(distance - (hit === null ? eye.distanceTo(end) : Math.max(0, hit - .4))) < .001);
    if (distance > ref + .001) through++;
    if (ref === Infinity) {
      if (hit !== null) tooShort++;
    } else if (hit === null) missed++;
    else {
      const error = Math.abs(hit - ref);
      if (error > .001) displaced++;
      maxError = Math.max(maxError, error);
    }
  }
  return {
    visible, profiles, rays: hits.length, free: hits.filter(h => h === null).length,
    tooShort, missed, displaced, through, maxError, total, peak,
    reference: sha(JSON.stringify(hits)), result: sha(JSON.stringify(results)),
  };
}

function check(visible, profiles) {
  const report = measure(visible, profiles);
  requireMatch(report);
  return report;
}

// Ověřit i záporné kontroly, ne jen úspěšnou větev. Při záměně v opačném
// směru může být průniků nula a přesto zůstane kamera pod nesprávnou střechou.
for (const [i, id] of ['full', 'far'].entries()) {
  const low = ['ipr' + i];
  const old = measure([id], low);
  assert.equal(old.reference, reports[i + 2].reference);
  assert.equal(old.through, [460, 506][i]);
  assert.throws(() => requireMatch(old), /Neshoda ramene/);
  const early = measure(low, [id]);
  assert.ok(early.tooShort > 0);
  assert.throws(() => requireMatch(early), /Neshoda ramene/);
  console.log('Pozdní / předčasná výměna', id, old.through, early.tooShort, early.displaced);
}
assert.throws(() => check(['ipr0'], ['ipr1']), /Chybné pořadí/);
for (const [visible, dominant] of [[['core', 'far'], 'core'], [['full', 'far'], 'far']]) {
  const wrong = measure(visible, [dominant]);
  assert.throws(() => requireMatch(wrong), /Neshoda ramene/);
  console.log('Jen většinový plášť', dominant, wrong.missed, wrong.displaced, wrong.through);
}

// Volitelná demonstrace skutečného pádu přísné kontroly (nikoliv výjimka pro výpadek).
const fault = process.argv.find(s => s.startsWith('--fault='))?.slice(8);
if (fault !== undefined) {
  const cases = { lod0: [['full'], ['ipr0']], lod1: [['far'], ['ipr1']], order: [['ipr0'], ['ipr1']] };
  assert.ok(Object.hasOwn(cases, fault));
  const bad = measure(...cases[fault]);
  console.log('Vložená chyba', bad);
  requireMatch(bad);
}

const data = file => readFileSync('public/data/' + file);
const inputs = { tile: data('world/t_0_-2.bin'), terrain: data('terrain.bin'), lod: data('world/lod.bin') };
const tile = cameraTile();
const summaries = new Map();
function frame(visible, profiles) {
  const report = check(visible, profiles);
  const key = visible.join('+');
  if (summaries.has(key)) assert.deepEqual(report, summaries.get(key));
  else summaries.set(key, report);
}

// Předpis pro referenci je nezávislý na výběru profilu. Celé pole Bayer 4×4,
// oba směry přechodu, navíc zátěžová kombinace s římsami i při prolnutí.
function sweep(near, far, select) {
  for (let i = 0; i <= 32; i++) {
    const n = Math.min(i, 32 - i);
    const visible = n === 0 ? [near] : n === 16 ? [far] : [near, far];
    frame(visible, select(n));
  }
}

tile.mount(inputs);
const old = tile.request();
frame(['full'], tile.frame(0, true));
assert.equal(tile.reply(tile.request(), null), '404');
assert.equal(tile.reply(old, result.bytes), 'stale');
sweep('core', 'far', n => tile.frame(n));
sweep('full', 'far', n => tile.frame(n, true));
assert.equal(tile.reply(tile.request(), result.bytes), 'ipr');
sweep('ipr0', 'ipr1', n => tile.frame(n));
const broken = Uint8Array.from(result.bytes);
broken[broken.length - 1] ^= 1;
assert.equal(tile.reply(tile.request(), broken), 'hash');
frame(['full', 'far'], tile.frame(1, true));
assert.equal(tile.reply(tile.request(), result.bytes), 'ipr');
assert.equal(tile.reply(tile.request(), null), '404');
frame(['core', 'far'], tile.frame(15));
assert.equal(tile.reply(tile.request(), result.bytes), 'ipr');
const late = tile.request();
tile.mount({ ...inputs, tile: null });
frame(['far'], tile.frame(0));
tile.mount();
assert.throws(() => tile.frame(0), /Neznámý prostor/);
tile.mount(inputs);
const current = tile.request();
assert.equal(tile.reply(late, result.bytes), 'stale');
frame(['full'], tile.frame(0, true));
assert.equal(tile.reply(current, result.bytes), 'ipr');
frame(['ipr0', 'ipr1'], tile.frame(8));
assert.equal(tile.reply(current, null), 'stale');
frame(['ipr0'], tile.frame(0));

// Kdyby se obě LOD obnovily v různou dobu nebo prolnul i zdroj.
for (const [near, far] of [['ipr0', 'far'], ['core', 'ipr1'], ['full', 'ipr1'], ['full', 'ipr0'], ['far', 'ipr1']]) {
  sweep(near, far, n => layers(near, far, n));
}
for (const [i, key] of ['ipr0', 'ipr1', 'full', 'far'].entries()) {
  const r = summaries.get(key);
  assert.equal(r.reference, reports[i].reference);
  if (i < 2) assert.equal(r.result, reports[i].result);
}
assert.equal(summaries.size, 13);
console.log('Přepínání: počet stavů', summaries.size);
for (const r of summaries.values()) console.log(r);

// Přesný dotyk bereme jako vstup do uzavřeného objemu. U souběhu se
// stěnou není jednostranný Raycaster rozhodčí: polohu hrany ověříme napříč.
function probes(ids) {
  const index = indexFor(ids);
  function cast(start, end, expected) {
    const { hit, distance } = cameraBuildingRay(start, end, index);
    if (expected === null) assert.equal(hit, null);
    else assert.ok(hit !== null && Math.abs(hit - expected) < .001, ids + ': ' + hit + ' ≠ ' + expected);
    assert.ok(Math.abs(distance - (expected === null ? start.distanceTo(end) : Math.max(0, expected - .4))) < .001);
  }
  function compare(start, end, free) {
    const ref = Math.min(...ids.map(id => faceHit(meshes[id], start, end) ?? Infinity));
    assert.equal(ref === Infinity, free);
    cast(start, end, free ? null : ref);
  }

  const eye = (x, z) => new Vector3(x, height(x, z) + 1.7, z);
  const corner = eye(131.6, -570.3);
  const path = [eye(141, -570.3), corner, eye(132.6, -561)];
  for (const route of [path, path.slice().reverse()]) {
    for (let i = 0; i < 2; i++) {
      const start = route[i], end = route[i + 1];
      for (let j = 0; j < 20; j++) {
        const p = start.clone().lerp(end, j / 20);
        compare(p, end, true);
        compare(p, p.clone().add(new Vector3(0, 20, 0)), true);
      }
    }
  }

  for (const [i, [x, z]] of ring.entries()) {
    const [u, w] = ring[(i + 1) % ring.length];
    const normal = new Vector3(w - z, 0, x - u).normalize().multiplyScalar(Math.sign(ringArea(ring)));
    const at = (t, d = 0) => new Vector3(x + (u - x) * t, 4, z + (w - z) * t).addScaledVector(normal, d);
    for (const t of [.1, .5, .9]) {
      compare(at(t, 1), at(t, -1), false);
      cast(at(t, 1), at(t), 1);
      cast(at(t), at(t, 1), 0);
      cast(at(t, -.002), at(t, 1), 0);
      compare(at(t, 1), at(t, .002), true);
    }
    for (const [s, t] of [[.25, .75], [.75, .25]]) {
      cast(at(s), at(t), 0);
      compare(at(s, .002), at(t, .002), true);
    }
    cast(at(0), at(0), 0);
    // Jediný bod dotyku mimo konce úsečky. Vrchol 1 je konkávní.
    if (i !== 1) {
      const [v, r] = ring[(i + ring.length - 1) % ring.length];
      const tangent = new Vector3(x - v, 0, z - r).normalize()
        .add(new Vector3(u - x, 0, w - z).normalize()).normalize();
      const p = at(0).sub(tangent), q = at(0).add(tangent);
      cast(p, q, 1);
      cast(q, p, 1);
      const shift = new Vector3(tangent.z, 0, -tangent.x).multiplyScalar(.002 * Math.sign(ringArea(ring)));
      compare(p.add(shift), q.add(shift), true);
    }
  }

  // Také mimo řez x = 135: svislé vstupy přes plošinu, valbu, štít
  // a shora i zespodu přes římsy; při překryvu bere reference nejbližší líc.
  for (const [i, tri] of triangles(full).entries()) {
    const center = tri[0].clone().add(tri[1]).add(tri[2]).divideScalar(3);
    const at = y => center.clone().setY(y);
    if (i < 4 || i >= 34 && i < 42 || i >= 44 && i < 56) compare(at(23), at(4), false);
    if (i >= 56 && (i - 56) % 6 < 2) {
      compare(at(23), at(14), !ids.includes('full'));
      compare(at(14), at(23), !ids.includes('full'));
    }
  }
}
for (const { visible } of summaries.values()) probes(visible);
console.log('Dvůr, doteky hran a svislé sondy: shoda.');

// Skok po jednorázové výměně. Měříme požadavek na délku, nikoli pohyb v čase.
function lengths(ids) {
  const index = indexFor(ids);
  return rays.map(([eye, end]) => cameraBuildingRay(eye, end, index).distance);
}
for (const [from, to] of [['ipr0', 'full'], ['ipr1', 'far'], ['full', 'core'], ['core', 'far']]) {
  const before = lengths([from]), after = lengths([to]);
  const changes = before.map((d, i) => Math.abs(d - after[i]));
  console.log('Změna nad 1 mm / maximum v m', from, to, changes.filter(d => d > .001).length, Math.max(...changes));
}

// Jen na vyžádání, mimo deterministický výstup. Stejné počty sérií jako #666.
if (process.argv.includes('--cost')) {
  for (const { profiles } of summaries.values()) {
    const index = indexFor(profiles);
    const times = [];
    let sum = 0;
    for (let n = -2; n < 7; n++) {
      const start = performance.now();
      for (let i = 0; i < 4; i++) for (const [eye, end] of rays) sum += cameraBuildingRay(eye, end, index).distance;
      if (n >= 0) times.push((performance.now() - start) * 1000 / (4 * rays.length));
    }
    assert.ok(sum > 0);
    console.error('Medián µs/dotaz', profiles.join('+'), times.sort((a, b) => a - b)[3].toFixed(2));
  }
}

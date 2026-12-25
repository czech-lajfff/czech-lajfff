// #550 · pouze offline. Datový podklad © IPR Praha, © ČÚZK (CC BY 4.0),
// © přispěvatelé OpenStreetMap (ODbL 1.0). Původ a meze: docs/IPR-ANEZSKY-OBJEM.md.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import polygon from 'polygon-clipping';
import { asPolygon, cross, multiArea, ringArea } from './geometry.mjs';

export const sha = bytes => createHash('sha256').update(bytes).digest('hex');
export const inputs = Object.freeze({
  archive: '27d3a01358d346523d7884b7d11063a923ab10f6445baf9ce5dae1c27a7c682f',
  tile: 'af34d316389be6933ff496fcfbb510ac0ab1c55c15cbf86ff8440e6cf55942c5',
  zps: '919a9e7128f98ed92dcc9f928737755bd531dfc9d2409da026b6405e49f38c3f',
  terrain: '28cd4e79eb3b1e2b94d27489acc3e5be5d102af0cf97a1253a3314e2a1694f02',
  roof: 'e23d61f193bf91496e0f5c529c11bcdd76dab03f1f0995f2ddd1bd3c5a51e21d',
  dmr5g: '93eca9f89a4d7eada6c2ccffbc9627e558b7ae990c6c57fb7bd15eadf4f53659',
  dmp: 'a844c31b1fcd0f9646267087c01c0c0ae4143b017bc8cb6ab59319761fa14120',
  dmp1g: '7a1be9a3c814e234175203cec1d4d150a903ccc552a36396c20b41726fbe29e3',
});

// V původním PolygonZ (E,N,Bpv), nikoli až v souboru IPR3: převod zahodí
// základ i stěny. Ověřit každou svislici a společné hrany včetně úžlabí.
export function sourceShell(records) {
  const rings = type => records.filter(r => r.type === type).map(r => r.rings[0]);
  const [base] = rings('Zakladova deska'), walls = rings('Stena'), roofs = rings('Strecha');
  assert.ok(records.every(r => r.id === 71038 && r.date === '200908' && r.sheet === 'Prah71' && r.rings.length === 1));
  assert.deepEqual([records.length, base?.length, walls.length, roofs.length], [14, 6, 6, 7]);
  const levels = [...new Set(records.flatMap(r => r.rings[0].map(p => p[2])))].sort((a, b) => a - b);
  assert.deepEqual(levels.map(v => Math.round(v * 1000)), [186961, 193000, 197448]);
  const [foot, eave, peak] = levels;
  const edge = (a, b) => [a.join(), b.join()].sort().join('/');
  const seams = new Map(), ridge = new Map();
  for (const ring of roofs) for (const [i, a] of ring.entries()) {
    const b = ring[(i + 1) % ring.length], k = edge(a, b);
    assert.ok(a[2] >= eave);
    seams.set(k, (seams.get(k) ?? 0) + 1);
    if (a[2] === peak && b[2] === peak) ridge.set(k, [a, b]);
  }
  assert.equal(ridge.size, 2, 'Chybí rameno hřebene');
  const top = ([e, n]) => [e, n, eave];
  for (const [i, a] of base.entries()) {
    const b = base[(i + 1) % base.length];
    assert.equal(a[2], foot);
    const matches = walls.filter(w => w.length === 4 && edge(w[0], w[3]) === edge(a, b));
    assert.equal(matches.length, 1, 'Chybí stěna nad hranou desky');
    const [[p, q, r, s]] = matches;
    assert.deepEqual([q, r], [top(p), top(s)]);
    const k = edge(q, r);
    assert.equal(seams.get(k), 1, 'Nedoložený okap');
    seams.delete(k);
  }
  assert.ok([...seams.values()].every(n => n === 2), 'Nespojité desky nebo stupeň');
  return { base, foot, eave, peak, roofs, ridge: [...ridge.values()] };
}

const xz = ([x, , z]) => [x, z];

// Každý sloupec právě jednou. Dvě plochy mohou mít stejný průmět
// i při rozdílných výškách; zkoušíme také konce dílčích hran v T-spojích.
export function checkCover(ring, caps) {
  assert.ok(caps.length, 'Chybí krytina');
  let area = 0;
  const vertices = caps.flat();
  const shapes = caps.map(t => {
    assert.ok(t.length === 3 && t.every(p => p.length === 3 && p.every(Number.isFinite)));
    const a = -ringArea(t.map(xz));
    assert.ok(a > 1e-8, 'Svislá, obrácená nebo zhroucená plocha');
    area += a;
    for (const [i, [x, y, z]] of t.entries()) {
      const [u, v, w] = t[(i + 1) % 3], dx = u - x, dz = w - z;
      for (const [px, py, pz] of vertices) {
        const s = ((px - x) * dx + (pz - z) * dz) / (dx * dx + dz * dz);
        if (s < -1e-8 || s > 1 + 1e-8 || Math.hypot(x + s * dx - px, z + s * dz - pz) > 1e-7) continue;
        assert.ok(Math.abs(y + s * (v - y) - py) < 1e-6, 'Nedoložený výškový stupeň');
      }
    }
    return asPolygon(t.map(xz));
  });
  const union = polygon.union(...shapes);
  assert.ok(Math.abs(area - multiArea(union)) < 1e-6, 'Dvojí krytina');
  assert.ok(multiArea(polygon.xor(union, asPolygon(ring))) < 1e-6, 'Mezera nebo vyplněný dvůr');
}

// Nezávisle na pořadí trojúhelníků a cyklickém posunu, nikoli na orientaci.
// Úmyslně přísné: i jiná triangulace musí projít novou kontrolou.
export function canonical(triangles) {
  return triangles.map(t => {
    const [a, b, c] = t;
    return [[a, b, c], [b, c, a], [c, a, b]].sort()[0];
  }).sort();
}

export function compileProfile({ id, ring, feet, roof, evidence }) {
  assert.deepEqual(evidence, inputs, 'Nedoložené vstupy');
  assert.equal(id, 142216485);
  assert.ok(ring.length === 6 && feet.length === 6 && feet.every(Number.isFinite));
  assert.ok(!roof.risers.length && !roof.farRisers.length && !roof.details.length, 'Neověřené stupně nebo detaily');
  checkCover(ring, roof.near);
  checkCover(ring, roof.far);
  const caps = canonical(roof.near);
  assert.deepEqual(caps, canonical(roof.far), 'Odlišné objemy LOD');
  const heights = caps.flat().map(p => p[1]);
  assert.ok(Math.abs(Math.min(...heights) - roof.eave) < 1e-8);
  assert.ok(Math.abs(Math.max(...heights) - 12.3) < 1e-8);
  assert.ok(Math.max(...feet) < roof.eave);
  // Zapuštění stěn ve hře, nikoli Bpv základové desky IPR.
  const bottom = Math.min(...feet) - 3;
  const bytes = JSON.stringify({ version: 1, id, iprId: 71038, evidence: inputs, ring, feet, bottom, caps });
  readProfile(bytes);
  return bytes;
}

export function volumeParts({ bottom, caps }) {
  return caps.map(t => {
    const [nx, ny, nz] = cross(t), [[x, y, z]] = t;
    assert.ok(ny > 0 && t.every(p => p[1] > bottom), 'Neplatný horní líc');
    return { p: t.flatMap(xz), bottom, top: { x, y, z, dx: -nx / ny, dz: -nz / ny } };
  });
}

// Vstupem je pouze trvalý záznam. Žádné LOD, síť, dekodér IPR3 ani mesh.
// Otisk patří k auditu, nikoliv k volajícímu či přijatému souboru.
export function readProfile(bytes) {
  assert.equal(sha(bytes), '7ff5e8cb40cbe27e27b4e1df818fde2fff19522544d3f6740500afbdcaa2e13c', 'Nedoložený nebo změněný profil');
  return volumeParts(JSON.parse(bytes));
}

// Nestačí vrchol a 1 362 paprsků: mimo řez x = 135 by mohlo chybět celé
// západní křídlo. Otisk orientovaného pláště zahrnuje i stěny a výplně.
export function checkFitted(r) {
  assert.equal(r.skin, 'ee33c9a49c8869faa7d821f0f62bf085cf3f3f2910943f34537ec6ccc03cb03d', 'Rozdílný plášť');
  assert.match(r.result, /^[0-9a-f]{64}$/);
  assert.deepEqual([r.count, r.rays, r.free, r.tooShort, r.missed, r.displaced, r.through], [52, 1362, 1006, 0, 0, 0, 0]);
  assert.ok(Number.isFinite(r.maxError) && r.maxError >= 0 && r.maxError < .001);
}

export function requireAgreement(reports) {
  assert.ok(reports.length === 4 && Array.from(reports).every(Boolean), 'Chybí LOD nebo náhrada');
  for (const r of reports) {
    checkFitted(r);
    assert.equal(r.result, reports[0].result, 'Nestálý výsledek profilu');
  }
}

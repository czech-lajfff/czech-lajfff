// npx vite-node tests/offline/petrin-pet-os.mjs — pouze čtení, bez sítě a bez pokusné střechy.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { checkProfile, lengthM, unmeasuredProfile, wallPoint } from '../../tools/ipr-3d/petrin-pet-os.mjs';
import { krovakToWgs } from '../../tools/ipr-3d/projection.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { worldPipelineHash } from '../../tools/lib/pipelineHash.mjs';

const data = file => readFileSync(new URL('../../public/data/' + file, import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const pipeline = worldPipelineHash();
assert.deepEqual(pipeline, JSON.parse(data('world/pipeline.json')), '#509');
const tile = data('world/' + tileFile(-4, 0)), dem = data('terrain.bin');
assert.equal(sha(tile), '2e2fde95cc6be19cdf1ecf91021e561879165f2774c20a71a625eec5ec5d779f');
assert.equal(sha(dem), '28cd4e79eb3b1e2b94d27489acc3e5be5d102af0cf97a1253a3314e2a1694f02');
const terrain = decodeTerrain(dem);
const ground = (x, z) => sampleHeight(terrain, x, z) + terrain.waterLevelAsl;
const matches = decodeTile(tile).buildings.filter(b => b.id === 27580898);
assert.equal(matches.length, 1);
const { p } = matches[0];
assert.equal(p.length, 8);
const north = wallPoint(0), south = wallPoint(lengthM);
assert.deepEqual(Array.from(p.slice(4)), [...north, ...south]);
assert.ok(north[0] > p[2] && south[0] > p[0] && north[1] < south[1]);

// Dva východní rohy SO 21664935 a adresní bod AM 21698619, © ČÚZK, CC BY 4.0.
// EPSG:5514, E/N. Nejde o zaměřené ostění. Zdroj a otisky: docs/IPR-PETRIN-PET-OS.md.
const local = (e, n) => toLocal(...krovakToWgs(e, n));
const ruianN = local(-744472.53, -1043187.70), ruianS = local(-744475.29, -1043209.22);
const address = local(-744481.43, -1043206.91);
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const residuals = [distance(north, ruianN), distance(south, ruianS)];
assert.ok(Math.max(...residuals) < 0.05);
const tx = (south[0] - north[0]) / lengthM, tz = (south[1] - north[1]) / lengthM;
const addressOffsetM = (address[0] - north[0]) * tz - (address[1] - north[1]) * tx;
assert.ok(addressOffsetM < -5, 'Adresní bod není kontrolním bodem vstupu.');

// Řezy na hranách buněk odhalí i odchylku od spojnice rohů. Nejsou to osy otvorů.
const cuts = [0, ...[410, 420].map(z => (z - north[1]) / tz), lengthM];
const drop = ground(...north) - ground(...south);
assert.ok(drop > 0.43 && drop < 0.44);
const sections = cuts.map(s => {
  const xz = wallPoint(s), bpv = ground(...xz);
  return { s, xz, bpv, aboveChordM: bpv - (ground(...north) - drop * s / lengthM) };
});
const profile = unmeasuredProfile();
const result = checkProfile(profile, ground);
assert.equal(result.ready, false, 'Bez zaměření nesmí vzniknout použitelný profil.');
console.log(JSON.stringify({
  pipeline, lengthM, normalXZ: [tz, -tx], ruianN, ruianS, ruianLengthM: distance(ruianN, ruianS),
  residuals, address, addressOffsetM, drop, grade: -drop / lengthM, sections, profile, result,
}, (_, v) => typeof v === 'number' ? +v.toFixed(6) : v, 2));

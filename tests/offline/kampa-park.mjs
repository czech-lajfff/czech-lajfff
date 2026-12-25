// Po přípravě výřezů dle docs/IPR-KAMPA-PARK.md, bez sítě a bez generování herních dat.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const raw = process.argv[2];
assert.match(raw ?? '', /^--raw=.+/, 'Zadejte --raw=adresář s výřezy CSV');
const tool = fileURLToPath(new URL('../../tools/ipr-3d/kampa-park.mjs', import.meta.url));
const run = () => execFileSync(process.execPath, [tool, raw], { encoding: 'utf8' });
const first = run(), second = run();
const hash = text => createHash('sha256').update(text).digest('hex');
console.error('SHA-256 obou běhů:', hash(first), hash(second));
assert.ok(first === second, 'Běhy se liší');
const { route, sections } = JSON.parse(first);
assert.equal(route.osm, 28702063);
const at = s => sections.find(p => Math.abs(p.s - s) < 0.001);
const b = route.length, mid = at(b / 2);
assert.equal(at(-6).edges.width, 6.6113);
assert.equal(at(-1).pairs.count, 2);
assert.equal(at(-1).laser, null);
assert.equal(at(0).ok.min, 184.79); // ani třída 17 nevyloučí úroveň vody
assert.deepEqual(at(0).ok.classes, [17]);
assert.equal(mid.laser.count, 2);
assert.equal(mid.ok.count, 38);
assert.equal(mid.coincident[0].delta, 0.1016);
assert.ok(mid.left.median.h > mid.ok.max);
assert.equal(at(b).edges.width, 3.6231);
assert.equal(at(b + 1).ok.neutral, null);
assert.equal(at(b + 2).coincident[0].cls, 5);
assert.equal(at(b + 3).ok.neutral.count, 1);
assert.equal(at(b + 4).terrain.median.h, 189.08);
assert.equal(at(b + 6).edges.right, null);
assert.equal(at(b + 6).edges.width, null);
assert.equal(hash(first), 'a46e33726b0b35b7dc8cd5e0ed8121e8e55baa6b0c7dbd5f32dfdc6a0d20d509');
process.stdout.write(first);

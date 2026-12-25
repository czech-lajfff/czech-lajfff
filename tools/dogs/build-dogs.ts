// Spočítá podrobné psy pro Ultra do `public/people-ultra/dogs.bin`: `npx vite-node tools/dogs/build-dogs.ts`.
// Klouby a rozměry zapíše i do `src/data/dogForm.json`. Formát: délka hlavičky (u32), hlavička JSON, pole vrcholů; čte `src/city/ultraDogData.ts`.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DOG_TYPES } from '../../src/city/dogRig';
import { coatZones } from './coat';
import { DogField, type DogMesh } from './mesh';
import { dogShape } from './shapes';

/** základní síť a jedna slupka srsti (hra kreslí dvě) */
export const BASE = 2800, SHELL = 1300;
const out = process.argv[2] ?? 'public/people-ultra/dogs.bin';
const chunks: Buffer[] = [];
let at = 0;
const put = (a: ArrayBufferView) => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength), pad = Buffer.alloc((4 - (b.length % 4)) % 4), from = at; chunks.push(b, pad); at += b.length + pad.length; return from; };
const s8 = (v: Float32Array) => Int8Array.from(v, (x) => Math.round(Math.max(-1, Math.min(1, x)) * 127));
const head: unknown[] = [];
for (const type of DOG_TYPES) {
  const shape = dogShape(type), field = new DogField(shape), h = shape.bones[0][1];
  // hlava, uši a tlapky potřebují hustší síť než boky
  const [, ey, ez] = shape.eye.at, detail = (x: number, y: number, z: number) => (Math.hypot(x, y - ey, z - ez) < h * 0.34 || y < h * 0.13 ? 2.6 : 1);
  const step = h > 0.3 ? 0.0065 : 0.0036, pack = (m: DogMesh) => {
    const q = new Uint16Array(m.position.length), lo = field.min, span = field.max.map((v, i) => v - lo[i]);
    m.position.forEach((v, i) => { q[i] = Math.round(((v - lo[i % 3]) / span[i % 3]) * 65535); });
    const n = m.fur.length, look = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) { const z = coatZones(type, shape, m.position[i * 3], m.position[i * 3 + 1], m.position[i * 3 + 2]); look.set([Math.min(255, m.fur[i] * 10000), m.ao[i] * 255, z[0] * 255, z[1] * 255], i * 4); }
    return { n, tris: m.index.length / 3, position: put(q), normal: put(s8(m.normal)), flow: put(s8(m.flow)), skinIndex: put(m.skinIndex), skinWeight: put(m.skinWeight), look: put(look), index: put(Uint16Array.from(m.index)) };
  };
  const base = await field.mesh(BASE, step, detail), shell = await field.mesh(SHELL, step, detail);
  // krátká srst (tlama, tlapky) slupku nepotřebuje
  shell.index = shell.index.filter((_, i) => { const t = i - (i % 3); return [0, 1, 2].some((k) => shell.fur[shell.index[t + k]] > 0.0026); });
  head.push({ type, min: field.min, max: field.max, base: pack(base), shell: pack(shell) });
  console.log(type, base.index.length / 3, shell.index.length / 3);
}
// stejné klouby a rozměry potřebuje i jednoduchý pes, který podrobná data nestahuje
const near = (v: unknown): unknown => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : Array.isArray(v) ? v.map(near) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, near(x)])) : v);
const forms = Object.fromEntries(DOG_TYPES.map((type) => { const { bones, eye, nose, collar, size } = dogShape(type); return [type, near({ bones, eye, nose, collar, size })]; }));
if (!process.argv[2]) writeFileSync('src/data/dogForm.json', JSON.stringify(forms) + '\n');
const json = Buffer.from(JSON.stringify(head)), pad = Buffer.alloc((4 - (json.length % 4)) % 4, 32), size = Buffer.alloc(4);
size.writeUInt32LE(json.length + pad.length);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, Buffer.concat([size, json, pad, ...chunks]));
console.log(out, 4 + json.length + pad.length + at, 'B');

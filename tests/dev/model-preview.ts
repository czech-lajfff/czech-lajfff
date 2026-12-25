// Náhled modelu památky bez prohlížeče a bez grafické karty: malý softwarový rasterizér se Sluncem a stínem.
// Slouží ke kontrole tvaru a členění proti fotografii; povrchy, noc, sníh ani okolí neukazuje (na to jsou snímky ze hry).
//   npx vite-node tests/dev/model-preview.ts <klíč z TOWERS> <0|1|2|ultra|výřez-IPR.json> <výstup.png> x,y,z cílX,cílY,cílZ [fov] [šířka] [výška] [slunceX,Y,Z]
// Souřadnice jsou v rámci památky (landmarkRules.TOWERS): x podél osy, y nad patou, z kolmo.
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync, inflateSync } from 'node:zlib';
import * as THREE from 'three';
import { TOWER_MODELS, TowerKit } from '../../src/world/towerModels';
import { KIND, Mason } from '../../src/world/ultra/landmarks/mason';
import { MODELS } from '../../src/world/ultra/landmarks/models';
import { parseStatues, type Statues } from '../../src/world/ultra/landmarks/statues';

const [key, level, out, eyeArg, aimArg, fov = '35', width = '1280', height = '800', sunArg = '-0.55,0.75,-0.4'] = process.argv.slice(2);
if (!aimArg) throw new Error('použití: model-preview.ts klíč úroveň výstup.png x,y,z cílX,cílY,cílZ [fov] [šířka] [výška] [slunce]');
const vec = (s: string) => new THREE.Vector3(...(s.split(',').map(Number) as [number, number, number]));

const pos: number[] = [], col: number[] = [];
function add(g: THREE.BufferGeometry, m: THREE.Matrix4 | null, colour: (i: number) => [number, number, number]): void {
  const p = g.getAttribute('position'), idx = g.getIndex(), n = idx ? idx.count : p.count, v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const e = idx ? idx.getX(i) : i;
    v.fromBufferAttribute(p, e); if (m) v.applyMatrix4(m);
    pos.push(v.x, v.y, v.z); col.push(...colour(e));
  }
}
if (level === 'ultra') {
  const model = MODELS[key]; let st: Statues = new Map();
  if (model.statues) { const raw = inflateSync(readFileSync(`public/models/ultra/sochy-${model.statues}.bin`)); st = parseStatues(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer); }
  const m = new Mason(3); model.build(m, st);
  const p = m.pack(), c = new THREE.Color();
  const pieces: [typeof p.base, THREE.Matrix4 | null][] = [[p.base, null], [p.fine, null], ...p.parts.map((q): [typeof p.base, THREE.Matrix4] => [q.geometry, new THREE.Matrix4().fromArray(q.matrix)])];
  for (const [g, w] of pieces) if (g) {
    const b = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(g.position, 3)).setIndex(new THREE.BufferAttribute(g.index, 1));
    add(b, w, (i) => {
      c.setRGB(g.color[i * 4] / 255, g.color[i * 4 + 1] / 255, g.color[i * 4 + 2] / 255, THREE.SRGBColorSpace);
      const ao = 0.45 + 0.55 * g.aSurf[i * 4 + 3] / 255, k = g.aKind[i * 4] === KIND.glass ? 0.6 : ao;
      return [c.r * k, c.g * k, c.b * k];
    });
  }
  console.log(key, 'ultra', { hmota: (p.base?.index.length ?? 0) / 3, vyzdoba: (p.fine?.index.length ?? 0) / 3 });
} else if (level.endsWith('.json')) {
  // výřez modelu IPR z tools/ultra-landmarks/ipr-ram.ts
  for (const f of JSON.parse(readFileSync(level, 'utf8')) as { type: string; tris: number[][][] }[]) {
    const c: [number, number, number] = f.type === 'Strecha' ? [0.45, 0.2, 0.14] : f.type === 'Stena' ? [0.6, 0.52, 0.4] : [0.35, 0.4, 0.5];
    for (const t of f.tris) for (const q of [t, [t[0], t[2], t[1]]]) for (const v of q) { pos.push(...v); col.push(...c); }
  }
} else {
  const k = new TowerKit(); k.lod = Number(level); TOWER_MODELS[key](k); k.group.updateMatrixWorld(true);
  k.group.traverse((o) => { if (o instanceof THREE.Mesh) { const c = (o.material as THREE.MeshStandardMaterial).color; add(o.geometry, o.matrixWorld, () => [c.r, c.g, c.b]); } });
  console.log(key, `LOD${level}`, pos.length / 9);
}

const SS = 2, W = Number(width) * SS, H = Number(height) * SS;
/** hloubková mapa: `project` vrací x, y v pixelech a hloubku lineární na obrazovce (větší = blíž); `hit` dostane index trojúhelníku */
function raster(w: number, h: number, project: (x: number, y: number, z: number) => [number, number, number] | null, z: Float32Array, id: Int32Array | null, cullBack: boolean): void {
  for (let t = 0; t < pos.length; t += 9) {
    const a = project(pos[t], pos[t + 1], pos[t + 2]), b = project(pos[t + 3], pos[t + 4], pos[t + 5]), c = project(pos[t + 6], pos[t + 7], pos[t + 8]);
    if (!a || !b || !c) continue;
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (area === 0 || (cullBack && area > 0)) continue;
    const x0 = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0]) - 0.5)), x1 = Math.min(w - 1, Math.floor(Math.max(a[0], b[0], c[0]) - 0.5));
    const y0 = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]) - 0.5)), y1 = Math.min(h - 1, Math.floor(Math.max(a[1], b[1], c[1]) - 0.5));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5;
      const u = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / area, v = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / area, s = 1 - u - v;
      if (u < 0 || v < 0 || s < 0) continue;
      const d = u * a[2] + v * b[2] + s * c[2], i = y * w + x;
      if (d > z[i]) { z[i] = d; if (id) id[i] = t; }
    }
  }
}
const eye = vec(eyeArg), aim = vec(aimArg), sun = vec(sunArg).normalize();
const cam = new THREE.PerspectiveCamera(Number(fov), W / H, 0.5, 2000); cam.position.copy(eye); cam.lookAt(aim); cam.updateMatrixWorld(true);
const view = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse), e = view.elements;
const zb = new Float32Array(W * H).fill(0), id = new Int32Array(W * H).fill(-1);
raster(W, H, (x, y, z) => { const w = e[3] * x + e[7] * y + e[11] * z + e[15]; return w < 0.5 ? null : [(0.5 + 0.5 * (e[0] * x + e[4] * y + e[8] * z + e[12]) / w) * W, (0.5 - 0.5 * (e[1] * x + e[5] * y + e[9] * z + e[13]) / w) * H, 1 / w]; }, zb, id, true);
// stín: rovnoběžný průmět podél slunce
const right = new THREE.Vector3(0, 1, 0).cross(sun).normalize(), up = sun.clone().cross(right), S = 3072, lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
for (let i = 0; i < pos.length; i += 3) { const a = pos[i] * right.x + pos[i + 1] * right.y + pos[i + 2] * right.z, b = pos[i] * up.x + pos[i + 1] * up.y + pos[i + 2] * up.z; lo[0] = Math.min(lo[0], a); hi[0] = Math.max(hi[0], a); lo[1] = Math.min(lo[1], b); hi[1] = Math.max(hi[1], b); }
const scale = (S - 2) / Math.max(hi[0] - lo[0], hi[1] - lo[1]), shadow = new Float32Array(S * S).fill(-Infinity);
const toSun = (x: number, y: number, z: number): [number, number, number] => [(x * right.x + y * right.y + z * right.z - lo[0]) * scale + 1, (x * up.x + y * up.y + z * up.z - lo[1]) * scale + 1, x * sun.x + y * sun.y + z * sun.z];
raster(S, S, toSun, shadow, null, true); // jako ve hře (výchozí shadowSide) jen odvrácené plochy, takže desky přisazené ke zdi stín nevrhají

const img = new Float32Array(W * H * 3), inv = view.clone().invert(), p = new THREE.Vector4(), a = new THREE.Vector3(), b = new THREE.Vector3(), n = new THREE.Vector3();
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = y * W + x, t = id[i];
  if (t < 0) { const g = y / H; img.set([0.36 + 0.3 * g, 0.5 + 0.22 * g, 0.72 + 0.08 * g], i * 3); continue; }
  a.set(pos[t + 3] - pos[t], pos[t + 4] - pos[t + 1], pos[t + 5] - pos[t + 2]); b.set(pos[t + 6] - pos[t], pos[t + 7] - pos[t + 1], pos[t + 8] - pos[t + 2]); n.crossVectors(a, b).normalize();
  // bod plochy z hloubky: w = 1 / z
  const w = 1 / zb[i], f = cam.far, near = cam.near, ndc = (f + near) / (f - near) - (2 * f * near) / ((f - near) * w);
  p.set((x + 0.5) / W * 2 - 1, 1 - (y + 0.5) / H * 2, ndc, 1).applyMatrix4(inv).divideScalar(p.w);
  const lam = Math.max(0, n.dot(sun)); let lit = 0;
  if (lam > 0) for (const [dx, dy] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) { const [sx, sy, sd] = toSun(p.x + n.x * 0.06, p.y + n.y * 0.06, p.z + n.z * 0.06), q = Math.round(sy + dy) * S + Math.round(sx + dx); if (!(shadow[q] > sd + 0.12)) lit += 0.25; }
  const sky = 0.36 + 0.2 * n.y, k = 1.05 * lam * lit;
  for (let c = 0; c < 3; c++) img[i * 3 + c] = col[t + c] * (k * [1, 0.95, 0.86][c] + sky * [0.9, 0.97, 1.08][c]);
}
const ow = W / SS, oh = H / SS, raw = Buffer.alloc(oh * (ow * 3 + 1));
for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) for (let c = 0; c < 3; c++) {
  let s = 0; for (let j = 0; j < SS; j++) for (let k = 0; k < SS; k++) { const v = img[((y * SS + j) * W + x * SS + k) * 3 + c]; s += Math.min(1, v); }
  s /= SS * SS; raw[y * (ow * 3 + 1) + 1 + x * 3 + c] = Math.round(255 * (s <= 0.0031308 ? s * 12.92 : 1.055 * s ** (1 / 2.4) - 0.055));
}
const crcTable = Array.from({ length: 256 }, (_, k) => { let c = k; for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const chunk = (type: string, data: Buffer) => { const body = Buffer.concat([Buffer.from(type), data]), r = Buffer.alloc(body.length + 8); r.writeUInt32BE(data.length, 0); body.copy(r, 4); let c = 0xffffffff; for (const v of body) c = crcTable[(c ^ v) & 255] ^ (c >>> 8); r.writeUInt32BE((c ^ 0xffffffff) >>> 0, body.length + 4); return r; };
const head = Buffer.alloc(13); head.writeUInt32BE(ow, 0); head.writeUInt32BE(oh, 4); head[8] = 8; head[9] = 2;
writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));

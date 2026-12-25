// Gotické sochy Anežského kláštera v Ultra: npx vite-node tools/ultra-convent/scans.ts <složka s KAS*.stl> → public/models/ultra/sochy-klaster.bin
// Skeny odlitků ze sbírky Statens Museum for Kunst (CC0 1.0), odkazy jsou v public/data/LICENSE-DATA.md. Soubory STL se jen čtou.
// Formát je stejný jako u soch památek (src/world/ultra/landmarks/statues.ts): deflate(u32 délka JSON, JSON hlavička, data).
import { MeshoptSimplifier } from 'meshoptimizer';
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

/** `up` a `front` jsou osy skenu (znaménko + index), `height` výška v simulaci v metrech; hlavy mají skutečnou velikost */
interface Scan { file: string; up: [1 | -1, 0 | 1 | 2]; /** otočení kolem svislé osy ve stupních, čelem k +z */ turn: number; height: number; tris: number }
export const SCANS: Record<string, Scan> = {
  ecclesia: { file: 'KAS396', up: [1, 1], turn: 45, height: 1.95, tris: 30000 },
  kunhuta: { file: 'KAS862', up: [1, 2], turn: 90, height: 1.85, tris: 28000 },
  gabriel: { file: 'KAS1221', up: [1, 2], turn: 90, height: 1.75, tris: 28000 },
  panna: { file: 'KAS1456', up: [1, 2], turn: 90, height: 0.42, tris: 12000 },
  panna2: { file: 'KAS1459', up: [1, 1], turn: 0, height: 0.42, tris: 12000 },
};

export interface Mesh { pos: Float32Array; nor: Float32Array; idx: Uint32Array }

/** binární STL: totožné body se sloučí, normála je průměr sousedních ploch vážený jejich velikostí */
export function readStl(file: Buffer): Mesh {
  const n = file.readUInt32LE(80), data = new DataView(file.buffer, file.byteOffset + 84), size = 1 << Math.ceil(Math.log2(n * 1.5 + 16)), table = new Int32Array(size).fill(-1), bits = new Int32Array(n * 9 / 2 + 9 | 0), idx = new Uint32Array(n * 3);
  if (file.length < 84 + n * 50) throw new Error('neúplné STL');
  let count = 0;
  for (let t = 0; t < n; t++) for (let c = 0; c < 3; c++) {
    const o = t * 50 + 12 + c * 12, x = data.getInt32(o, true), y = data.getInt32(o + 4, true), z = data.getInt32(o + 8, true);
    let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) >>> 0; h = (h ^ (h >>> 15)) & (size - 1);
    for (;;) {
      const k = table[h];
      if (k < 0) { if (count * 3 + 3 > bits.length) throw new Error('síť bez sdílených bodů'); table[h] = count; bits.set([x, y, z], count * 3); idx[t * 3 + c] = count++; break; }
      if (bits[k * 3] === x && bits[k * 3 + 1] === y && bits[k * 3 + 2] === z) { idx[t * 3 + c] = k; break; }
      h = (h + 1) & (size - 1);
    }
  }
  const pos = new Float32Array(bits.buffer, 0, count * 3).slice(), nor = new Float32Array(count * 3);
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3], ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const q of [a, b, c]) { nor[q] += x; nor[q + 1] += y; nor[q + 2] += z; }
  }
  return { pos, nor, idx };
}

/** postaví sken na výšku, čelem k +z, patou na y = 0 a středem paty do počátku */
function stand(m: Mesh, s: Scan): void {
  const [sign, u] = s.up, a = (u + 1) % 3, b = (u + 2) % 3, turn = s.turn * Math.PI / 180, cs = Math.cos(turn), sn = Math.sin(turn);
  for (const v of [m.pos, m.nor]) for (let i = 0; i < v.length; i += 3) { const y = v[i + u] * sign, z = v[i + a], x = v[i + b] * sign; v[i] = cs * x + sn * z; v[i + 1] = y; v[i + 2] = cs * z - sn * x; }
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.pos.length; i++) { lo[i % 3] = Math.min(lo[i % 3], m.pos[i]); hi[i % 3] = Math.max(hi[i % 3], m.pos[i]); }
  // střed podle paty: křídla a natažené ruce sochu z podstavce neposunou
  const k = s.height / (hi[1] - lo[1]), foot = lo[1] + (hi[1] - lo[1]) * 0.08, near = [Infinity, Infinity], far = [-Infinity, -Infinity];
  for (let i = 0; i < m.pos.length; i += 3) if (m.pos[i + 1] < foot) for (const j of [0, 1]) { near[j] = Math.min(near[j], m.pos[i + j * 2]); far[j] = Math.max(far[j], m.pos[i + j * 2]); }
  const c = [(near[0] + far[0]) / 2, lo[1], (near[1] + far[1]) / 2];
  for (let i = 0; i < m.pos.length; i++) m.pos[i] = (m.pos[i] - c[i % 3]) * k;
}

/** zjednoduší síť; normály zůstanou z plného skenu, takže záhyby drží kresbu */
async function reduce(m: Mesh, tris: number): Promise<Mesh> {
  await MeshoptSimplifier.ready;
  const kept = MeshoptSimplifier.simplify(m.idx, m.pos, 3, tris * 3, 0.05, ['Prune'])[0], map = new Map<number, number>(), idx = Uint32Array.from(kept, (v) => { let k = map.get(v); if (k === undefined) map.set(v, (k = map.size)); return k; });
  const pos = new Float32Array(map.size * 3), nor = new Float32Array(map.size * 3);
  for (const [v, k] of map) { const l = Math.hypot(m.nor[v * 3], m.nor[v * 3 + 1], m.nor[v * 3 + 2]) || 1; for (let j = 0; j < 3; j++) { pos[k * 3 + j] = m.pos[v * 3 + j]; nor[k * 3 + j] = m.nor[v * 3 + j] / l; } }
  return { pos, nor, idx };
}

/** světlost koutů 0–1: podíl oblohy viditelný z bodu, z hloubkových map ve `dirs` směrech */
export function occlusion(m: Mesh, dirs = 160, size = 320): Float32Array {
  const n = m.pos.length / 3, open = new Float32Array(n), total = new Float32Array(n), depth = new Float32Array(size * size), sx = new Float32Array(n), sy = new Float32Array(n), sz = new Float32Array(n);
  let r = 0; const mid = [0, 0, 0], lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.pos.length; i++) { lo[i % 3] = Math.min(lo[i % 3], m.pos[i]); hi[i % 3] = Math.max(hi[i % 3], m.pos[i]); }
  for (let j = 0; j < 3; j++) { mid[j] = (lo[j] + hi[j]) / 2; r += (hi[j] - lo[j]) ** 2; } r = Math.sqrt(r) / 2 * 1.02;
  const k = size / (2 * r), bias = r * 0.012;
  for (let q = 0; q < dirs; q++) {
    // směry po zlaté spirále; zespodu světlo nejde, pod patu se nedívá
    const y = 1 - (q + 0.5) / dirs * 1.5, w = Math.sqrt(1 - y * y), a = q * 2.399963, d = [Math.cos(a) * w, y, Math.sin(a) * w], ux = Math.abs(y) < 0.95 ? [d[2] / w, 0, -d[0] / w] : [1, 0, 0], l = ux[0] * d[0] + ux[2] * d[2];
    ux[0] -= l * d[0]; ux[1] -= l * d[1]; ux[2] -= l * d[2]; const ul = Math.hypot(...ux); for (let j = 0; j < 3; j++) ux[j] /= ul;
    const uy = [d[1] * ux[2] - d[2] * ux[1], d[2] * ux[0] - d[0] * ux[2], d[0] * ux[1] - d[1] * ux[0]];
    for (let i = 0; i < n; i++) { const x = m.pos[i * 3] - mid[0], v = m.pos[i * 3 + 1] - mid[1], z = m.pos[i * 3 + 2] - mid[2]; sx[i] = (x * ux[0] + v * ux[1] + z * ux[2] + r) * k; sy[i] = (x * uy[0] + v * uy[1] + z * uy[2] + r) * k; sz[i] = x * d[0] + v * d[1] + z * d[2]; }
    depth.fill(-1e9);
    for (let t = 0; t < m.idx.length; t += 3) {
      const A = m.idx[t], B = m.idx[t + 1], C = m.idx[t + 2], area = (sx[B] - sx[A]) * (sy[C] - sy[A]) - (sy[B] - sy[A]) * (sx[C] - sx[A]); if (Math.abs(area) < 1e-9) continue;
      const x0 = Math.max(0, Math.ceil(Math.min(sx[A], sx[B], sx[C]) - 0.5)), x1 = Math.min(size - 1, Math.floor(Math.max(sx[A], sx[B], sx[C]) - 0.5)), y0 = Math.max(0, Math.ceil(Math.min(sy[A], sy[B], sy[C]) - 0.5)), y1 = Math.min(size - 1, Math.floor(Math.max(sy[A], sy[B], sy[C]) - 0.5));
      for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
        const u = ((px + 0.5 - sx[A]) * (sy[C] - sy[A]) - (py + 0.5 - sy[A]) * (sx[C] - sx[A])) / area, v = ((sx[B] - sx[A]) * (py + 0.5 - sy[A]) - (sy[B] - sy[A]) * (px + 0.5 - sx[A])) / area;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const z = sz[A] + (sz[B] - sz[A]) * u + (sz[C] - sz[A]) * v, o = py * size + px; if (z > depth[o]) depth[o] = z;
      }
    }
    for (let i = 0; i < n; i++) {
      const c = m.nor[i * 3] * d[0] + m.nor[i * 3 + 1] * d[1] + m.nor[i * 3 + 2] * d[2]; if (c <= 0.02) continue;
      const px = Math.min(size - 1, Math.max(0, sx[i] | 0)), py = Math.min(size - 1, Math.max(0, sy[i] | 0));
      total[i] += c; if (sz[i] + bias + (1 - c) * bias * 2 >= depth[py * size + px]) open[i] += c;
    }
  }
  return open.map((v, i) => total[i] ? v / total[i] : 1);
}

async function main(folder: string, only?: string): Promise<void> {
  const head: Record<string, object> = {}, out: Buffer[] = []; let offset = 0;
  const push = (a: ArrayBufferView) => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength), pad = Buffer.alloc((4 - b.length % 4) % 4), o = offset; out.push(b, pad); offset += b.length + pad.length; return o; };
  for (const [id, s] of Object.entries(SCANS)) {
    if (only && !only.split(',').includes(id)) continue;
    const full = readStl(readFileSync(`${folder}/${s.file}.stl`)); stand(full, s);
    const m = await reduce(full, s.tris), light = occlusion(m), n = m.pos.length / 3, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < m.pos.length; i++) { lo[i % 3] = Math.min(lo[i % 3], m.pos[i]); hi[i % 3] = Math.max(hi[i % 3], m.pos[i]); }
    const q = Uint16Array.from(m.pos, (v, i) => Math.round((v - lo[i % 3]) / (hi[i % 3] - lo[i % 3]) * 65535)), na = new Int8Array(n * 4);
    for (let i = 0; i < n; i++) { for (let j = 0; j < 3; j++) na[i * 4 + j] = Math.round(m.nor[i * 3 + j] * 127); na[i * 4 + 3] = Math.round(light[i] * 127); }
    head[id] = { n, t: m.idx.length / 3, lo: lo.map((v) => +v.toFixed(4)), hi: hi.map((v) => +v.toFixed(4)), pos: push(q), nor: push(na), idx: push(n < 65536 ? Uint16Array.from(m.idx) : m.idx) };
    console.log(id, full.idx.length / 3, '→', m.idx.length / 3, 'půdorys', lo.map((v) => v.toFixed(2)).join(' '), hi.map((v) => v.toFixed(2)).join(' '));
  }
  let json = Buffer.from(JSON.stringify(head)); json = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 32)]);
  const len = Buffer.alloc(4); len.writeUInt32LE(json.length);
  const file = deflateSync(Buffer.concat([len, json, ...out]), { level: 9 });
  writeFileSync(only ? `${folder}/zkouska.bin` : 'public/models/ultra/sochy-klaster.bin', file); console.log('bajtů', file.length);
}
const args = process.argv.slice(2); if (args[0]) await main(args[0], args[1]);

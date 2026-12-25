// Sochy Karlova mostu pro běžné kvality: skladba z Ultra (src/world/ultra/landmarks/charles.ts) zjednodušená pro každou sochu
// a úroveň nejvýš na počet trojúhelníků, který tam měly postavy z generátoru lidí (TRIANGLES). Výstup public/models/sochy-most.bin.
// Spuštění: npx vite-node tools/ultra-landmarks/charles-medium.ts
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { deflateSync, inflateSync } from 'node:zlib';
import * as THREE from 'three';
import { MeshoptSimplifier } from 'meshoptimizer';
import { CHARLES_STATUES, type CharlesStatue } from '../../src/data/charlesBridge';
import { PEDESTAL_DEPTH, pedestalWidth } from '../../src/world/charlesLayout';
import { TRIANGLES, pedestalTriangles, type PedestalBox } from '../../src/world/charlesFigures';
import { BUILD, Scene } from '../../src/world/ultra/landmarks/charles';
import { GOLD } from '../../src/world/ultra/landmarks/gothic';
import { Mason, type P2, type Stone } from '../../src/world/ultra/landmarks/mason';
import { parseStatues, type Statues } from '../../src/world/ultra/landmarks/statues';

type Group = 'stone' | 'gold' | 'bronze';
interface Item { group: Group; color: string; /** postava, tvrdá hmota (přesně), drobnost (z dálky odpadá) */ kind: 'fig' | 'hard' | 'soft'; pos: Float32Array; nor: Float32Array; ao: Float32Array; idx: Uint32Array; size: number; /** váha v rozpočtu */ share: number; /** hlava a ruce: střed a poloměr, kde má zůstat víc trojúhelníků */ detail: [THREE.Vector3, number, number][] }
interface Mesh { pos: number[]; nor: number[]; ao: number[]; idx: number[] }

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const LINE = '#3a342c', BRONZE = '#4f7263', BLACK = '#5f574c', PALE = '#a2957e', STEP = 1.16;

/** stavebnice, která místo podrobné sítě zapisuje jednotlivé díly */
class Recorder extends Mason {
  readonly items: Item[] = [];
  private depth = 0;
  constructor(under: number, private readonly names: Map<THREE.BufferGeometry, string>, private readonly st: Statues) { super(under); }
  private keep(g: THREE.BufferGeometry, m: THREE.Matrix4 | null, s: Stone, kind: Item['kind'], id = ''): void {
    if (s.color === LINE || s.color === '#a4553f') return;
    const c = g.clone(); if (m) c.applyMatrix4(m);
    const flip = m ? m.determinant() < 0 : false, n = c.getAttribute('position').count, idx = c.index ? Uint32Array.from(c.index.array) : Uint32Array.from({ length: n }, (_, i) => i);
    if (flip) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
    const p = c.getAttribute('position'), q = c.getAttribute('normal'), pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), ao = new Float32Array(n).fill(1), v = V(0, 0, 0);
    if (kind === 'fig') for (let i = 0; i < n; i++) ao[i] = g.getAttribute('normal').getW(i);
    for (let i = 0; i < n; i++) { v.fromBufferAttribute(p, i).toArray(pos, i * 3); v.fromBufferAttribute(q, i).normalize().toArray(nor, i * 3); }
    c.computeBoundingBox();
    const e = c.boundingBox!.getSize(v), group: Group = s.color === GOLD.color ? 'gold' : s.color === BRONZE ? 'bronze' : 'stone';
    this.items.push({ group, color: s.color, kind, pos, nor, ao, idx, size: Math.max(e.x, e.y, e.z), share: /^(skala|oblaka)/.test(id) ? 0.35 : /^(nosic|putto|andel-stit)/.test(id) ? 1.3 : 1, detail: Object.entries(this.st.get(id)?.marks ?? {}).filter(([k]) => /^(head|l|r)$/.test(k)).map(([k, p]) => [V(...p).applyMatrix4(m!), (k === 'head' ? 0.22 : 0.16) * m!.getMaxScaleOnAxis(), k === 'head' ? 1.9 : 1.6]) });
  }
  override fine(f: () => void): void { f(); }
  override far(): void {}
  override trim(): void {}
  override course(): void {}
  override tri(): void {}
  override quad(): void {}
  override solid(g: THREE.BufferGeometry, m: THREE.Matrix4, s: Stone | ((p: THREE.Vector3) => Stone)): void {
    const id = this.names.get(g) ?? '';
    const stone = typeof s === 'function' ? s(V(0, 0, 0)) : s;
    if (id.endsWith('~')) return;
    this.keep(g, m, stone, 'fig', id);
    // zdvižené paže nosičů jsou na zjednodušení příliš tenké: rovný díl od ramene k dlani
    const marks = this.st.get(id)?.marks;
    if (id === 'nosic' && marks) for (const k of ['l', 'r']) {
      const h = V(...marks[k]), c = V(...marks.head), side = Math.sign(h.x - c.x);
      this.rod(V(c.x + side * 0.17, c.y - 0.2, c.z).applyMatrix4(m), h.applyMatrix4(m), 0.062, stone, 4, 0.045);
    } // hrubé podoby jsou jen v reliéfech podstavce
  }
  override mesh(g: THREE.BufferGeometry, m: THREE.Matrix4 | null, s: Stone): void {
    const p = (g as THREE.SphereGeometry).parameters as { thetaLength?: number; radius?: number } | undefined;
    if (g instanceof THREE.SphereGeometry && (p?.thetaLength ?? Math.PI) < 3) return; // kartuše
    if (!this.depth) this.keep(g, m, s, 'soft');
  }
  override box(cx: number, cz: number, w: number, d: number, y0: number, y1: number, s: Stone, yaw = 0): void {
    if (Math.max(w, d, y1 - y0) < 0.3) return; // patky a hlavice točených sloupků
    this.keep(new THREE.BoxGeometry(w, y1 - y0, d), new THREE.Matrix4().makeRotationY(yaw).setPosition(cx, (y0 + y1) / 2, cz), s, 'hard');
  }
  override prism(plan: P2[], y0: number, y1: number, s: Stone): void {
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(plan.map(([x, z]) => new THREE.Vector2(x, -z))), { depth: y1 - y0, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, y0, 0);
    this.keep(g, null, s, 'hard');
  }
  override loft(cx: number, cz: number, rings: P2[], sides: number, s: Stone, rot = Math.PI / sides): void {
    this.keep(new THREE.LatheGeometry(rings.map(([r, y]) => new THREE.Vector2(r, y)), Math.min(sides, 10), rot).translate(cx, 0, cz), null, s, 'soft');
  }
  override rod(a: THREE.Vector3, b: THREE.Vector3, r: number, s: Stone, _sides = 4, rTop = r): void {
    const d = b.clone().sub(a), l = d.length();
    if (l < 0.25 || r < 0.011) return; // tahy písma a prsty svatozáří
    const k = Math.max(r, 0.024), g = new THREE.CylinderGeometry(Math.max(rTop, 0.016), k, l, 4, 1, true);
    this.keep(g, new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()), V(1, 1, 1)), s, 'hard');
  }
  override ball(x: number, y: number, z: number, r: number, s: Stone, _seg = 6, sy = 1): void {
    this.keep(new THREE.SphereGeometry(r, 6, 4).scale(1, sy, 1).translate(x, y, z), null, s, 'soft');
  }
  /** tenká plocha viditelná z obou stran */
  sheet(p: THREE.Vector3[], s: Stone): void {
    const g = new THREE.BufferGeometry().setFromPoints(p), idx: number[] = [];
    for (let i = 1; i + 1 < p.length; i++) idx.push(0, i, i + 1, 0, i + 1, i);
    const flat = g.setIndex(idx).toNonIndexed(); flat.computeVertexNormals();
    this.keep(flat, null, s, 'hard');
  }
}

/** skladba bez profilovaných podstavců: ty se zapíší jako kvádry a ve hře dostanou spáry mostu */
class MediumScene extends Scene {
  readonly boxes: PedestalBox[] = [];
  constructor(readonly r: Recorder, st: Statues, w: number) { super(r, st, w); }
  override step(w = this.w): void { this.boxes.push([0, 0, w, PEDESTAL_DEPTH, -1, STEP]); }
  override ped(x: number, z: number, w: number, d: number, y0: number, y1: number, s: Stone, o: { taper?: number } = {}): number {
    const q = (o.taper ?? 0) / 2; this.boxes.push([x, z, w - q, d - q, y0, y1, s.color === BLACK ? 1 : s.color === PALE ? 2 : 0]); return y1;
  }
  override crozier(foot: THREE.Vector3, hand: THREE.Vector3, len: number, s: Stone = GOLD): void {
    const d = hand.clone().sub(foot).normalize(), top = foot.clone().addScaledVector(d, len); this.r.rod(foot, top, 0.028, s);
    const P = (i: number, k: number) => { const a = Math.PI - i / 7 * Math.PI * 2.2, r = 0.17 * (1 - 0.06 * i) + k; return V(top.x + 0.17 + Math.cos(a) * r, top.y + 0.05 + Math.sin(a) * r, top.z); };
    for (let i = 0; i < 7; i++) this.r.sheet([P(i, -0.028), P(i + 1, -0.028), P(i + 1, 0.028), P(i, 0.028)], s);
  }
  override halo(c: THREE.Vector3, r: number, _rays: number, s: Stone = GOLD): void {
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2, P = (t: number, k: number) => V(c.x + Math.sin(t) * k, c.y + Math.cos(t) * k, c.z); this.r.sheet([P(a - 0.16, r * 0.5), P(a, r), P(a + 0.16, r * 0.5)], s); }
  }
  override palm(a: THREE.Vector3, b: THREE.Vector3, s: Stone): void {
    const d = b.clone().sub(a), e = V(d.y, -d.x, 0).normalize(); this.r.rod(a, b, 0.02, s);
    this.r.sheet([a.clone().addScaledVector(d, 0.3), a.clone().addScaledVector(d, 0.7).addScaledVector(e, 0.09), b, a.clone().addScaledVector(d, 0.7).addScaledVector(e, -0.09)], s);
  }
}

/** svařené vrcholy podle polohy (normály zprůměruje) */
function weld(it: Item): { pos: Float32Array; nor: Float32Array; ao: Float32Array; idx: Uint32Array } {
  const map = new Map<string, number>(), to = new Uint32Array(it.pos.length / 3), pos: number[] = [], nor: number[] = [], ao: number[] = [], many: number[] = [];
  for (let i = 0; i < to.length; i++) {
    const key = `${Math.round(it.pos[i * 3] * 5e3)},${Math.round(it.pos[i * 3 + 1] * 5e3)},${Math.round(it.pos[i * 3 + 2] * 5e3)}`;
    let k = map.get(key);
    if (k === undefined) { map.set(key, k = pos.length / 3); ao.push(0); many.push(0); for (let j = 0; j < 3; j++) { pos.push(it.pos[i * 3 + j]); nor.push(0); } }
    for (let j = 0; j < 3; j++) nor[k * 3 + j] += it.nor[i * 3 + j];
    ao[k] += it.ao[i]; many[k]++; to[i] = k;
  }
  const idx: number[] = [];
  for (let i = 0; i < it.idx.length; i += 3) { const a = to[it.idx[i]], b = to[it.idx[i + 1]], c = to[it.idx[i + 2]]; if (a !== b && b !== c && a !== c) idx.push(a, b, c); }
  return { pos: Float32Array.from(pos), nor: Float32Array.from(nor), ao: Float32Array.from(ao, (v, i) => v / many[i]), idx: Uint32Array.from(idx) };
}

/** nejvýš `target` trojúhelníků; když to spojitost sítě nedovolí, sloučí i blízké povrchy */
function reduce(it: Item, target: number): Mesh {
  const w = weld(it), small = it.kind === 'fig' && target < 260;
  // tenké paže a nohy menších postav o kousek zesílí, aby je zjednodušení nepřetrhlo
  if (small) for (let i = 0, n = V(0, 0, 0); i < w.pos.length; i += 3) { n.fromArray(w.nor, i).normalize().multiplyScalar(0.026); w.pos[i] += n.x; w.pos[i + 1] += n.y; w.pos[i + 2] += n.z; }
  let idx = w.idx;
  // hlava a ruce se pro výpočet chyby zvětší, takže si nechají víc vrcholů; výsledek má původní polohy
  const pos = Float32Array.from(w.pos), d = V(0, 0, 0);
  for (let i = 0; i < pos.length; i += 3) for (const [c, r, k] of small ? it.detail.filter((v) => v[2] > 1.8) : it.detail) { d.fromArray(w.pos, i).sub(c); const l = d.length(); if (l < r * 2) d.multiplyScalar(1 + (k - 1) * Math.min(1, 2 - l / r)).add(c).toArray(pos, i); }
  if (idx.length / 3 > target) idx = MeshoptSimplifier.simplify(w.idx, pos, 3, target * 3, 1, ['Prune'])[0];
  for (let t = target; idx.length / 3 > target && t > 3; t = Math.floor(t * 0.85)) idx = MeshoptSimplifier.simplifySloppy(w.idx, pos, 3, null, t * 3, 1)[0];
  idx = whole(idx, w.pos);
  const out: Mesh = { pos: [], nor: [], ao: [], idx: [] }, map = new Map<number, number>(), sum: number[] = [], a = V(0, 0, 0), b = V(0, 0, 0), c = V(0, 0, 0);
  for (const v of idx) { let k = map.get(v); if (k === undefined) { map.set(v, k = map.size); out.pos.push(w.pos[v * 3], w.pos[v * 3 + 1], w.pos[v * 3 + 2]); sum.push(0, 0, 0); } out.idx.push(k); }
  for (let i = 0; i < out.idx.length; i += 3) {
    a.fromArray(out.pos, out.idx[i] * 3); b.fromArray(out.pos, out.idx[i + 1] * 3).sub(a); c.fromArray(out.pos, out.idx[i + 2] * 3).sub(a); b.cross(c);
    for (let j = 0; j < 3; j++) { const k = out.idx[i + j] * 3; sum[k] += b.x; sum[k + 1] += b.y; sum[k + 2] += b.z; }
  }
  // normála hrubé plochy zjemněná původním povrchem: záhyby zůstanou čitelné, stín neskáče
  for (const [v, k] of map) { a.fromArray(sum, k * 3).normalize(); b.fromArray(w.nor, v * 3).normalize(); if (b.dot(a) > 0 || a.lengthSq() < 0.5) a.addScaledVector(b, 1.4).normalize(); if (a.lengthSq() < 0.5) a.set(0, 1, 0); out.nor.push(a.x, a.y, a.z); out.ao.push(w.ao[v]); }
  return out;
}

/** zahodí střepy, které zjednodušení odtrhlo od postavy (části s méně než osminou trojúhelníků největší) */
function whole(idx: Uint32Array, pos: Float32Array): Uint32Array {
  const up = new Map<string, string>(), key = (v: number) => `${pos[v * 3]},${pos[v * 3 + 1]},${pos[v * 3 + 2]}`, root = (k: string): string => { let r = k; while (up.get(r) !== undefined && up.get(r) !== r) r = up.get(r)!; up.set(k, r); return r; };
  for (let i = 0; i < idx.length; i += 3) { const a = root(key(idx[i])); up.set(root(key(idx[i + 1])), a); up.set(root(key(idx[i + 2])), root(key(idx[i]))); }
  const count = new Map<string, number>(); for (let i = 0; i < idx.length; i += 3) { const r = root(key(idx[i])); count.set(r, (count.get(r) ?? 0) + 1); }
  const least = Math.max(...count.values()) / 8;
  return idx.filter((_, i) => count.get(root(key(idx[i - i % 3])))! >= least);
}

function levels(items: Item[], total: number, lod: number): { group: Group; mesh: Mesh }[] {
  const use = items.filter((i) => lod === 0 || i.kind === 'fig' || (i.kind === 'hard' ? i.size > (lod === 1 ? 0.8 : 1.6) : i.size > 0.9));
  const hard = use.filter((i) => i.kind === 'hard'), rest = use.filter((i) => i.kind !== 'hard');
  const left = total - hard.reduce((s, i) => s + i.idx.length / 3, 0), main = Math.max(...rest.filter((i) => i.kind === 'fig').map((i) => i.size));
  const weight = rest.map((i) => i.kind === 'fig' ? i.share * Math.sqrt(i.size) * (i.size > main * 0.93 ? 1.45 : 1) : i.size * 0.35), sum = weight.reduce((s, v) => s + v, 0);
  if (left < rest.length * 6) throw new Error(`málo trojúhelníků: ${left} na ${rest.length} dílů`);
  return [...hard.map((i) => ({ group: i.group, mesh: { pos: [...i.pos], nor: [...i.nor], ao: [...i.ao], idx: [...i.idx] } })), ...rest.map((i, k) => ({ group: i.group, mesh: reduce(i, Math.max(6, Math.floor(left * weight[k] / sum))) }))];
}

const raw = inflateSync(readFileSync('public/models/ultra/sochy-most.bin')), st = parseStatues(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
const names = new Map([...st].map(([id, s]) => [s.geometry, id]));
await MeshoptSimplifier.ready;

/** díly, které skladba v Ultra kreslí po jednotlivých plochách */
function extra(s: CharlesStatue, r: Recorder): void {
  if (s.id === 1326713041 || s.id === 1326752829) { // korouhev sv. Václava visí z nejdelší žerdi
    const pole = r.items.filter((i) => i.kind === 'hard' && i.idx.length === 24).sort((a, b) => b.size - a.size)[0]; let top = -9, x = 0, z = 0;
    for (let i = 0; i < pole.pos.length; i += 3) if (pole.pos[i + 1] > top) { top = pole.pos[i + 1]; x = pole.pos[i]; z = pole.pos[i + 2]; }
    r.sheet([V(x, top - 0.12, z), V(x + 0.34, top - 0.14, z + 0.06), V(x + 0.32, top - 0.8, z + 0.02), V(x, top - 1.05, z)], { color: pole.color });
  }
  if (s.kind === 'calvary') { // zlacený nápis v oblouku kolem ramen kříže
    const P = (i: number, k: number) => { const a = 1.25 + i / 12 * (Math.PI * 2 - 2.5); return V(Math.sin(a) * k, 4.72 + Math.cos(a) * k, -0.05); };
    for (let i = 0; i < 12; i++) r.sheet([P(i + 0.14, 1.1), P(i + 0.86, 1.1), P(i + 0.86, 1.2), P(i + 0.14, 1.2)], GOLD);
  }
  if (s.kind === 'nepomuk') {
    const gold = r.items.filter((i) => i.group === 'bronze' && i.kind === 'fig')[0]; let top = -9, x = 0, z = 0;
    for (let i = 0; i < gold.pos.length; i += 3) if (gold.pos[i + 1] > top) { top = gold.pos[i + 1]; x = gold.pos[i]; z = gold.pos[i + 2]; }
    for (let i = 0; i < 5; i++) { const a = (i - 2) * 1.15, c = V(x + Math.sin(a) * 0.46, top - 0.16 + Math.cos(a) * 0.46, z - 0.04), Q = (k: number, q: number) => V(c.x + Math.sin(k) * q, c.y + Math.cos(k) * q, c.z); for (const o of [0, Math.PI]) r.sheet([Q(o, 0.13), Q(o + 2.09, 0.13), Q(o + 4.19, 0.13)], GOLD); }
  }
}

const head: Record<string, unknown> = {}, blobs: Buffer[] = []; let at = 0;
const put = (a: ArrayBufferView) => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength), pad = Buffer.alloc((4 - b.length % 4) % 4), o = at; blobs.push(b, pad); at += b.length + pad.length; return o; };
for (const s of CHARLES_STATUES) {
  const r = new Recorder(1.5, names, st), q = new MediumScene(r, st, pedestalWidth(s));
  BUILD[s.id](q); extra(s, r);
  // Bruncvík a sv. Jan Nepomucký mají ve hře vlastní podstavec (oživlá socha z něj sestupuje)
  const own = s.kind === 'bruncvik' || s.kind === 'nepomuk', items = own ? r.items.filter((i) => { let lo = 9; for (let k = 1; k < i.pos.length; k += 3) lo = Math.min(lo, i.pos[k]); return lo > (s.kind === 'bruncvik' ? 0.3 : 2.9); }) : r.items;
  if (s.kind === 'bruncvik') for (const i of items) for (let k = 1; k < i.pos.length; k += 3) i.pos[k] += 0.05;
  const tone = new Map<string, number>(); for (const i of items) if (i.kind === 'fig') tone.set(i.color, (tone.get(i.color) ?? 0) + i.size);
  const boxes = own ? [] : q.boxes, log: string[] = [];
  const out = [0, 1, 2].map((lod) => {
    const parts = levels(items, TRIANGLES[s.id][lod] - pedestalTriangles(s, boxes, lod), lod);
    return (['stone', 'gold', 'bronze'] as const).flatMap((g) => {
      const pos: number[] = [], nor: number[] = [], ao: number[] = [], idx: number[] = [];
      for (const p of parts) if (p.group === g) { const o = pos.length / 3; for (const v of p.mesh.pos) pos.push(v); for (const v of p.mesh.nor) nor.push(v); for (const v of p.mesh.ao) ao.push(v); for (const v of p.mesh.idx) idx.push(v + o); }
      if (!idx.length) return [];
      log.push(`${g} ${idx.length / 3}`);
      const lo = [0, 1, 2].map((a) => { let m = Infinity; for (let i = a; i < pos.length; i += 3) m = Math.min(m, pos[i]); return Number(m.toFixed(4)); }), hi = [0, 1, 2].map((a) => { let m = -Infinity; for (let i = a; i < pos.length; i += 3) m = Math.max(m, pos[i]); return Number(m.toFixed(4)); });
      return [{ g, n: pos.length / 3, t: idx.length / 3, lo, hi, pos: put(Uint16Array.from(pos, (v, i) => Math.max(0, Math.min(65535, Math.round((v - lo[i % 3]) / (hi[i % 3] - lo[i % 3] || 1) * 65535))))), nor: put(Int8Array.from(nor, (v) => Math.round(v * 127))), ao: put(Uint8Array.from(ao, (v) => Math.round(Math.max(0, Math.min(1, v)) * 255))), idx: put(Uint16Array.from(idx)) }];
    });
  });
  head[s.id] = { tone: [...tone].sort((a, b) => b[1] - a[1])[0][0], boxes: boxes.map((b) => b.map((v) => Number(v.toFixed(3)))), levels: out };
  console.log(s.id, s.name, 'postav', items.filter((i) => i.kind === 'fig').length, 'dílů', items.length, log.join(', '), 'strop', TRIANGLES[s.id].join('/'));
}
const json = Buffer.from(JSON.stringify(head)), pad = Buffer.alloc((4 - json.length % 4) % 4, 32), len = Buffer.alloc(4); len.writeUInt32LE(json.length + pad.length);
mkdirSync('public/models', { recursive: true });
const file = deflateSync(Buffer.concat([len, json, pad, ...blobs]), { level: 9 });
writeFileSync('public/models/sochy-most.bin', file); console.log('sochy-most.bin', (file.length / 1024).toFixed(0), 'kB');

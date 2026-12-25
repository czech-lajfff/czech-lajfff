// Mikina pro Ultra: síť košile se srovnaným lemem a kapucí spuštěnou na záda, všechno v jedné síti a jednom volání.
// Kapuce se klade na povrch košile změřený paprsky, takže sedí každému tělu, zakryje límec i rozhalenku a pohybuje se
// s krkem a rameny. Úplety, kapsu a zip kreslí shader (`SWEAT` v ultraMaterials.ts).
import * as THREE from 'three';
import { BONE } from '../../player/avatarPose';
import { PART } from '../rig';
import type { UltraBodyData, UltraPart } from './ultraAssets';
import { Surface } from './ultraGuard';
import { borrowWeights } from './ultraCollar';
import { HEM_BAND, HOODIE_ROWS } from './ultraLook';
import { atOnce } from './ultraPace';

const TAU = Math.PI * 2, DEG = Math.PI / 180, smooth = THREE.MathUtils.smoothstep, lerp = THREE.MathUtils.lerp;
/** sloupce kolem krku a řádky od vnitřního okraje dolů */
const AROUND = 56, ROWS = HOODIE_ROWS;

/** díly v `aMeta.w`: košile, kapuce, šňůrky */
export const HOODIE = { cloth: 0, hood: 1, cord: 2 } as const;

const made = new WeakMap<UltraPart, UltraPart>();
/** mikina z košile těla; sdílená pro všechny postavy téhož těla */
export const hoodiePart = (body: UltraBodyData): UltraPart => atOnce(hoodieSteps(body));

/** spodní lem košile */
function hemOf(p: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, index: ArrayLike<number>, k: number): THREE.Vector3[] {
  const own = new Map<string, number>(), at: number[] = [], first: number[] = [], edges = new Map<string, [number, number, number]>();
  for (let i = 0; i < p.count; i++) {
    const key = `${Math.round(p.getX(i) * 2e4)},${Math.round(p.getY(i) * 2e4)},${Math.round(p.getZ(i) * 2e4)}`;
    let n = own.get(key);
    if (n === undefined) { own.set(key, n = first.length); first.push(i); }
    at.push(n);
  }
  for (let t = 0; t < index.length; t += 3) for (let c = 0; c < 3; c++) {
    const a = at[index[t + c]], b = at[index[t + (c + 1) % 3]], key = a < b ? `${a},${b}` : `${b},${a}`, e = edges.get(key);
    if (e) e[2]++; else edges.set(key, [a, b, 1]);
  }
  const rim = new Set<number>();
  for (const [a, b, n] of edges.values()) if (n === 1) { rim.add(a); rim.add(b); }
  const hem: THREE.Vector3[] = [];
  let low = Infinity;
  for (const n of rim) low = Math.min(low, p.getY(first[n]));
  for (const n of rim) {
    const v = new THREE.Vector3().fromBufferAttribute(p, first[n]);
    if (v.y < low + 0.07 * k && Math.hypot(v.x, v.z) > 0.03) hem.push(v);
  }
  return hem;
}
/** hodnota podle úhlu, mezi body lineárně */
function around(points: THREE.Vector3[], z: number, value: (v: THREE.Vector3) => number): (az: number) => number {
  const list = points.map((v) => [Math.atan2(v.x, v.z - z), value(v)] as const).sort((a, b) => a[0] - b[0]);
  return (az) => {
    const a = Math.atan2(Math.sin(az), Math.cos(az));
    let i = list.findIndex((q) => q[0] > a);
    if (i < 0) i = list.length;
    const [x1, y1] = i < list.length ? list[i] : [list[0][0] + TAU, list[0][1]], [x0, y0] = i > 0 ? list[i - 1] : [list[list.length - 1][0] - TAU, list[list.length - 1][1]];
    return x1 - x0 < 1e-6 ? y0 : lerp(y0, y1, (a - x0) / (x1 - x0));
  };
}

export function* hoodieSteps(body: UltraBodyData): Generator<void, UltraPart> {
  const shirt = body.parts.get('shirt')!, known = made.get(shirt);
  if (known) return known;
  const src = shirt.geometry, p = src.getAttribute('position'), n = src.getAttribute('normal'), uv = src.getAttribute('uv'), meta = src.getAttribute('aMeta'), si = src.getAttribute('skinIndex'), sw = src.getAttribute('skinWeight');
  const shoulder = body.bones[BONE.L_UPPER_ARM][1], k = shoulder / 1.459, skin = body.parts.get('skin')!, sp = skin.geometry.getAttribute('position');
  const hem = hemOf(p, shirt.index, k);
  yield;
  const hemY = around(hem, 0, (v) => v.y);
  const level = hem.reduce((s, v) => s + v.y, 0) / hem.length;

  // košile: lem do roviny a nad pružným okrajem mírně nabraná látka; oba kraje bývalé légy do jedné plochy
  const base = p.count, pos: number[] = [], nor: number[] = [], front = new Map<number, number>();
  for (let i = 0; i < base; i++) if (Math.abs(p.getX(i)) < 0.03 * k && p.getZ(i) > 0.05 * k && p.getY(i) < shoulder - 0.02 * k) { const row = Math.round(p.getY(i) / (0.02 * k)); front.set(row, Math.max(front.get(row) ?? 0, p.getZ(i))); }
  for (let i = 0; i < base; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i), nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
    if (Math.round(meta.getX(i)) !== PART.SLEEVE) {
      const az = Math.atan2(x, z), low = hemY(az);
      y += (level - low) * (1 - smooth(y, low, low + 0.16 * k));
      const up = (y - level) / k, puff = 0.007 * k * smooth(up, HEM_BAND - 0.004, HEM_BAND + 0.018) * (1 - smooth(up, HEM_BAND + 0.02, 0.17));
      x += nx * puff; z += nz * puff;
      const middle = Math.abs(p.getX(i)) < 0.03 * k && p.getZ(i) > 0.05 * k ? front.get(Math.round(p.getY(i) / (0.02 * k))) : undefined;
      if (middle !== undefined) { z = Math.max(z, middle); nx *= 0.4; ny *= 0.6; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l; }
    }
    pos.push(x, y, z); nor.push(nx, ny, nz);
  }
  yield;

  // kapuce: paprsky ze středu pod krkem na povrch košile, v rozhalence na kůži
  const flat = new THREE.BufferGeometry();
  flat.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); flat.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  const high: number[] = [];
  for (let t = 0; t < shirt.index.length; t += 3) if (pos[shirt.index[t] * 3 + 1] > shoulder - 0.26 * k && Math.abs(pos[shirt.index[t] * 3]) < 0.24 * k) high.push(shirt.index[t], shirt.index[t + 1], shirt.index[t + 2]);
  const zc = 0.012 * k, cloth = new Surface().add({ geometry: flat, index: high }, 0), near: number[] = [];
  for (let t = 0; t < skin.index.length; t += 3) { const y = sp.getY(skin.index[t]); if (y > shoulder - 0.06 * k && y < shoulder + 0.09 * k && Math.abs(sp.getX(skin.index[t])) < 0.09 * k && sp.getZ(skin.index[t]) > 0) near.push(skin.index[t], skin.index[t + 1], skin.index[t + 2]); }
  const throat = new Surface().add({ geometry: skin.geometry, index: near }, 0), cy = shoulder - 0.1 * k;
  const hp: number[] = [], hi: number[] = [], v = new THREE.Vector3();
  const wave = (t: number, a: number, b: number) => (t <= a || t >= b ? 0 : Math.sin(Math.PI * (t - a) / (b - a)));
  // horní hrana límce: první zásah od svislice dolů; v rozhalence chybí a doplní se z okolí
  const fold: ([number, number] | null)[] = [];
  for (let q = 0; q < AROUND; q++) {
    const az = q / AROUND * TAU;
    let hit: [number, number] | null = null;
    for (let a = 12 * DEG; a < 50 * DEG && !hit; a += DEG) { const d = cloth.far(0, cy, zc, Math.sin(az) * Math.sin(a), Math.cos(a), Math.cos(az) * Math.sin(a), 0.4 * k); if (d > 0) hit = [d * Math.sin(a), cy + d * Math.cos(a)]; }
    fold.push(hit && hit[1] > shoulder + 0.055 * k && Math.cos(az) < 0.8 ? hit : null);
    if (q % 4 === 3) yield;
  }
  const whole = fold.map((f, q): [number, number] => {
    if (f) return f;
    let a = 1, b = 1;
    while (!fold[(q + AROUND - a) % AROUND]) a++;
    while (!fold[(q + b) % AROUND]) b++;
    const l = fold[(q + AROUND - a) % AROUND]!, m = fold[(q + b) % AROUND]!;
    return [lerp(l[0], m[0], a / (a + b)), lerp(l[1], m[1], a / (a + b))];
  });
  const rimAt = (q: number, i: 0 | 1): number => { let s = 0; for (let j = -2; j <= 2; j++) s += whole[(q + j + AROUND) % AROUND][i]; return s / 5; };
  for (let q = 0; q < AROUND; q++) {
    if (q % 4 === 3) yield;
    const az = q / AROUND * TAU, c = Math.cos(az), ahead = Math.max(0, c), behind = Math.max(0, -c), sx = Math.sin(az);
    const ry = rimAt(q, 1) + (0.006 - 0.034 * ahead ** 5) * k, r0 = Math.max(rimAt(q, 0) + 0.006 * k, throat.far(0, ry, zc, sx, 0, c, 0.2) + 0.012 * k);
    const from = Math.atan2(r0, ry - cy), to = (52 + 12 * ahead ** 2 + 44 * behind ** 1.5) * DEG;
    // vnitřní strana kapuce mizí za krkem
    for (const [dr, dy] of [[-0.016, -0.03], [-0.01, -0.008]]) hp.push(sx * (r0 + dr * k), ry + dy * k, zc + c * (r0 + dr * k));
    const rim = Math.hypot(r0, ry - cy);
    let last = rim;
    for (let r = 2; r < ROWS; r++) {
      const t = (r - 2) / (ROWS - 3), a = lerp(from, to, t), dx = sx * Math.sin(a), dy = Math.cos(a), dz = c * Math.sin(a);
      const hit = Math.max(cloth.far(0, cy, zc, dx, dy, dz, 0.4 * k), throat.far(0, cy, zc, dx, dy, dz, 0.4 * k) + 0.008 * k);
      if (hit > 0) last = hit;
      const under = lerp(Math.max(rim, last), last, smooth(t, 0, 0.3));
      const lift = (0.005 + (0.009 + 0.007 * behind) * wave(t, -0.25, 0.62) + 0.043 * behind ** 1.3 * wave(t, 0.22, 1.02) ** 0.8 + 0.006 * (1 - behind) * wave(t, 0.3, 1.02)) * k * (1 - smooth(t, 0.9, 1)) - 0.002 * k * smooth(t, 0.95, 1);
      v.set(dx, dy, dz).multiplyScalar(under + lift);
      hp.push(v.x, cy + v.y, zc + v.z);
    }
  }
  for (let q = 0; q < AROUND; q++) for (let r = 0; r < ROWS - 1; r++) { const a = q * ROWS + r, b = (q + 1) % AROUND * ROWS + r; hi.push(a, a + 1, b, b, a + 1, b + 1); }
  // šňůrky visí zpod kapuce po předku
  const cords = hp.length / 3, SIDES = 6, STEPS = 10;
  for (const m of [1, -1]) {
    const start = hp.length / 3;
    for (let s = 0; s <= STEPS; s++) {
      const u = s / STEPS, x = m * (0.03 + 0.006 * u) * k, y = shoulder + (0.012 - (m > 0 ? 0.15 : 0.135) * u) * k, d = Math.max(cloth.far(x, y, 0, 0, 0, 1, 0.4), 0.05), r = (u > 0.88 ? 0.0036 : 0.0026) * k * (s === STEPS ? 0.3 : 1);
      for (let e = 0; e < SIDES; e++) { const a = e / SIDES * TAU; hp.push(x + Math.cos(a) * r, y, d + 0.0045 * k + Math.sin(a) * r); }
    }
    for (let s = 0; s < STEPS; s++) for (let e = 0; e < SIDES; e++) { const a = start + s * SIDES + e, b = start + s * SIDES + (e + 1) % SIDES; hi.push(a, b, a + SIDES, b, b + SIDES, a + SIDES); }
  }
  const hood = new THREE.BufferGeometry();
  hood.setAttribute('position', new THREE.Float32BufferAttribute(hp, 3)); hood.setIndex(hi); hood.computeVertexNormals();
  yield* borrowWeights(hood, src, shoulder - 0.3 * k, shoulder + 0.12 * k);

  const total = base + hp.length / 3, hn = hood.getAttribute('normal'), hb = hood.getAttribute('skinIndex'), hw = hood.getAttribute('skinWeight');
  const uvs = new Float32Array(total * 2), bones = new Uint8Array(total * 4), weights = new Float32Array(total * 4), marks = new Uint8Array(total * 4);
  for (let i = 0; i < total; i++) {
    const h = i - base;
    if (h < 0) { uvs[i * 2] = uv.getX(i); uvs[i * 2 + 1] = uv.getY(i); marks[i * 4] = meta.getX(i); marks[i * 4 + 1] = meta.getY(i); marks[i * 4 + 2] = meta.getZ(i); marks[i * 4 + 3] = HOODIE.cloth; }
    else { uvs[i * 2] = Math.floor(h / ROWS) / AROUND; uvs[i * 2 + 1] = h % ROWS / ROWS * 0.2; marks[i * 4] = PART.TOP; marks[i * 4 + 3] = h < cords ? HOODIE.hood : HOODIE.cord; }
    for (let c = 0; c < 4; c++) { bones[i * 4 + c] = h < 0 ? si.getComponent(i, c) : hb.getComponent(h, c); weights[i * 4 + c] = h < 0 ? sw.getComponent(i, c) : hw.getComponent(h, c); }
  }
  for (let i = 0; i < hn.count; i++) nor.push(hn.getX(i), hn.getY(i), hn.getZ(i));
  const other = made.get(shirt); // mezitím ho mohl dopočítat někdo jiný
  if (other) return other;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...pos, ...hp], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(bones, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
  g.setAttribute('aMeta', new THREE.BufferAttribute(marks, 4));
  const index = [...Array.from(shirt.index), ...hi.map((i) => i + base)];
  g.setIndex(index);
  g.userData.shared = true; g.userData.hem = level;
  const part = { geometry: g, index };
  made.set(shirt, part);
  return part;
}

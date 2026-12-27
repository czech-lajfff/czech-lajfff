// Mikina pro Ultra: síť košile se srovnaným lemem a kapucí spuštěnou na záda, všechno v jedné síti a jednom volání.
// Kapuce se klade na povrch košile změřený paprsky, takže sedí každému tělu, zakryje límec i rozhalenku a pohybuje se
// s krkem a rameny. Úplety, kapsu a zip kreslí shader (`SWEAT` v ultraMaterials.ts).
import * as THREE from 'three';
import { BONE } from '../../player/avatarPose';
import { PART } from '../rig';
import type { UltraBodyData, UltraPart } from './ultraAssets';
import { Surface } from './ultraGuard';
import { borrowWeights } from './ultraCollar';
import { Nearest } from './ultraNearest';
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

/** odkud a kam (m nad lemem) přechází lem z vah kalhot do vah košile */
const HOLD = [0.13, 0.22] as const;
/** Lem srovnaný do roviny leží na bocích níž než lem košile, a u širších postav by jím kalhoty prošly: odsadí se kousek nad ně. */
function* clearLegs(pos: number[], meta: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, body: UltraBodyData, level: number, k: number): Generator<void> {
  const legs = new Surface(), top = level + 0.17 * k;
  for (const name of ['jeans', 'skirt', 'shorts']) {
    const part = body.parts.get(name);
    if (!part) continue;
    const p = part.geometry.getAttribute('position'), near: number[] = [];
    for (let t = 0; t < part.index.length; t += 3) if (p.getY(part.index[t]) > level - 0.06 * k && p.getY(part.index[t]) < top + 0.05 * k) near.push(part.index[t], part.index[t + 1], part.index[t + 2]);
    legs.add({ geometry: part.geometry, index: near }, 0);
  }
  yield;
  for (let i = 0, n = 0; i < meta.count; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], r = Math.hypot(x, z);
    if (Math.round(meta.getX(i)) === PART.SLEEVE || y > top || r < 0.03) continue;
    if (++n % 24 === 0) yield;
    const d = legs.far(0, y, 0, x / r, 0, z / r, 0.6), want = d + (0.008 + 0.017 * smooth(z / r, 0, 0.6)) * k * (1 - smooth(y, level + 0.12 * k, top));
    if (d > 0 && r < want) { pos[i * 3] = x / r * want; pos[i * 3 + 2] = z / r * want; }
  }
}
/** Vsedě se lem musí ohnout stejně jako látka pod ním: u lemu převezme váhy kostí z kalhot a sukně, výš plynule přejde do vah košile. */
function* followLegs(pos: number[], meta: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, bones: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, weights: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, body: UltraBodyData, level: number, k: number): Generator<void> {
  const top = level + HOLD[1] * k, under: { si: typeof bones; sw: typeof bones; grid: Nearest }[] = [];
  for (const name of ['jeans', 'skirt']) {
    const part = body.parts.get(name);
    if (!part) continue;
    const p = part.geometry.getAttribute('position'), near: number[] = [];
    for (const i of new Set(Array.from(part.index))) if (p.getY(i) > level - 0.06 * k && p.getY(i) < top + 0.04 * k) near.push(i);
    under.push({ si: part.geometry.getAttribute('skinIndex'), sw: part.geometry.getAttribute('skinWeight'), grid: new Nearest(p, near) });
    yield;
  }
  for (let i = 0, n = 0; i < meta.count; i++) {
    const y = pos[i * 3 + 1], legs = under.length && 1 - smooth(y, level + HOLD[0] * k, top);
    if (legs === 0 || Math.round(meta.getX(i)) === PART.SLEEVE) continue;
    if (++n % 6 === 0) yield;
    const sum = new Map<number, number>(), add = (bone: number, w: number) => { if (w > 0) sum.set(bone, (sum.get(bone) ?? 0) + w); };
    for (const { si, sw, grid } of under) {
      grid.find(pos[i * 3], y, pos[i * 3 + 2], 16);
      let near = 0;
      for (let j = 0; j < grid.count; j++) near += 1 / (grid.square[j] + 1e-5);
      for (let j = 0; j < grid.count; j++) for (let c = 0; c < 4; c++) add(si.getComponent(grid.index[j], c), legs / under.length * sw.getComponent(grid.index[j], c) / (grid.square[j] + 1e-5) / near);
    }
    for (let c = 0; c < 4; c++) add(bones.getComponent(i, c), (1 - legs) * weights.getComponent(i, c));
    const best = [...sum].sort((a, b) => b[1] - a[1]).slice(0, 4), all = best.reduce((t, e) => t + e[1], 0);
    for (let c = 0; c < 4; c++) { bones.setComponent(i, c, best[c]?.[0] ?? 0); weights.setComponent(i, c, (best[c]?.[1] ?? 0) / all); }
  }
}
/** Vrcholy košile po složkách; k nim se přidávají body řezu a nová látka. */
interface Cloth { pos: number[]; nor: number[]; uv: number[]; meta: number[]; bones: number[]; weights: number[] }
/** kraje řezu od středu předku (m): vně nich má košile jen jednu vrstvu */
const CUT = [-0.022, 0.036] as const;
/** sloupce nové látky mezi kraji řezu a výška jejích řádků (m) */
const INNER = [0.25, 0.5, 0.75] as const, STEP = 0.016;
/**
 * Léga košile má několik vrstev, které mají každá jiné váhy kostí: v klidu by dělala schod a rub, vsedě by jedna prošla druhou.
 * Vyřízne se celá od lemu k ramenům a mezi kraje řezu přijde jedna látka na týchž bodech, takže nevznikne spára. Vrací nový index.
 */
function* onePiece(c: Cloth, index: ArrayLike<number>, high: number, k: number): Generator<void, number[]> {
  const { pos, nor, uv, meta, bones, weights } = c, [left, right] = CUT.map((x) => x * k), cuts = new Map<string, number>(), kept: number[] = [];
  const blend = (a: number, b: number, t: number): [number, number][] => {
    const sum = new Map<number, number>();
    for (const [v, w] of [[a, 1 - t], [b, t]]) for (let j = 0; j < 4; j++) if (weights[v * 4 + j] > 0) sum.set(bones[v * 4 + j], (sum.get(bones[v * 4 + j]) ?? 0) + w * weights[v * 4 + j]);
    const best = [...sum].sort((x, y) => y[1] - x[1]).slice(0, 4), all = best.reduce((n, e) => n + e[1], 0) || 1;
    return [0, 1, 2, 3].map((j) => [best[j]?.[0] ?? 0, (best[j]?.[1] ?? 0) / all]);
  };
  const add = (a: number, b: number, t: number): number => {
    for (const [list, size] of [[pos, 3], [nor, 3], [uv, 2]] as const) for (let j = 0; j < size; j++) list.push(lerp(list[a * size + j], list[b * size + j], t));
    for (let j = 0; j < 4; j++) meta.push(meta[a * 4 + j]);
    for (const [bone, w] of blend(a, b, t)) { bones.push(bone); weights.push(w); }
    return pos.length / 3 - 1;
  };
  /** část mnohoúhelníku, kde je `sign * (souřadnice − at)` kladné; bod řezu je pro oba sousedy týž */
  const side = (poly: number[], axis: 0 | 1, at: number, sign: 1 | -1): number[] => {
    const out: number[] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length], da = sign * (pos[a * 3 + axis] - at), db = sign * (pos[b * 3 + axis] - at);
      if (da >= 0) out.push(a);
      if (da < 0 !== db < 0 && da !== 0 && db !== 0) {
        const [e, f] = a < b ? [a, b] : [b, a], key = `${axis},${at},${e},${f}`;
        let m = cuts.get(key);
        if (m === undefined) { cuts.set(key, m = add(e, f, (at - pos[e * 3 + axis]) / (pos[f * 3 + axis] - pos[e * 3 + axis]))); pos[m * 3 + axis] = at; }
        out.push(m);
      }
    }
    return out;
  };
  const fan = (poly: number[]) => { for (let i = 2; i < poly.length; i++) kept.push(poly[0], poly[i - 1], poly[i]); };
  // body těsně u řezu se na něj přisunou, jinak by po řezu zbyly třísky široké desetiny milimetru
  for (let i = 0; i < pos.length / 3; i++) if (pos[i * 3 + 2] > 0.05 * k && pos[i * 3 + 1] < high && Math.round(meta[i * 4]) !== PART.SLEEVE) for (const x of [left, right]) if (Math.abs(pos[i * 3] - x) < 0.002 * k) pos[i * 3] = x;
  let cloth = 0, print = 0;
  for (let t = 0; t < index.length; t += 3) {
    const v = [index[t], index[t + 1], index[t + 2]], xs = v.map((i) => pos[i * 3]), ys = v.map((i) => pos[i * 3 + 1]);
    if (t % 1500 === 0) yield;
    if (v.some((i) => pos[i * 3 + 2] < 0.05 * k || Math.round(meta[i * 4]) === PART.SLEEVE) || Math.max(...xs) <= left || Math.min(...xs) >= right || Math.min(...ys) >= high) { kept.push(...v); continue; }
    const area = (list: number[], size: number) => Math.abs((list[v[1] * size] - list[v[0] * size]) * (list[v[2] * size + 1] - list[v[0] * size + 1]) - (list[v[2] * size] - list[v[0] * size]) * (list[v[1] * size + 1] - list[v[0] * size + 1]));
    cloth += area(pos, 3); print += area(uv, 2);
    fan(side(v, 0, left, -1)); fan(side(v, 0, right, 1));
    fan(side(side(side(v, 0, left, 1), 0, right, -1), 1, high, 1));
  }
  yield;
  // kraje řezu odspodu; švy mají body dvakrát nebo těsně u sebe, někdy i s jinými vahami kostí: spojí se, aby se v pohybu nerozešly
  const edge = (x: number): number[] => {
    const all = [...new Set(kept)].filter((i) => pos[i * 3] === x && pos[i * 3 + 1] <= high && pos[i * 3 + 2] > 0.05 * k && Math.round(meta[i * 4]) !== PART.SLEEVE).sort((a, b) => pos[a * 3 + 1] - pos[b * 3 + 1]), rim: number[] = [];
    for (const i of all) {
      const one = rim[rim.length - 1];
      if (one === undefined || pos[i * 3 + 1] - pos[one * 3 + 1] > 0.0015 * k) { rim.push(i); continue; }
      for (let j = 0; j < 3; j++) pos[i * 3 + j] = pos[one * 3 + j];
      for (let j = 0; j < 4; j++) { bones[i * 4 + j] = bones[one * 4 + j]; weights[i * 4 + j] = weights[one * 4 + j]; }
    }
    return rim;
  };
  const rims = [edge(left)];
  yield;
  rims.push(edge(right));
  yield;
  const weave = Math.sqrt(print / cloth), first = pos.length / 3;
  /** bod na kraji ve výšce `y`: dvojice sousedních bodů a podíl mezi nimi */
  const on = (rim: number[], y: number): [number, number, number] => {
    let j = 1;
    while (j < rim.length - 1 && pos[rim[j] * 3 + 1] < y) j++;
    const [a, b] = [rim[j - 1], rim[j]];
    return [a, b, THREE.MathUtils.clamp((y - pos[a * 3 + 1]) / (pos[b * 3 + 1] - pos[a * 3 + 1]), 0, 1)];
  };
  const fresh = (i: number): number => { uv[i * 2] = 0.5 + pos[i * 3] * weave; uv[i * 2 + 1] = 0.5 + pos[i * 3 + 1] * weave; return i; };
  const own = rims.map((rim) => rim.map((i) => fresh(add(i, i, 0))));
  const low = Math.min(...rims.map((rim) => pos[rim[0] * 3 + 1])), tip = high + 0.012 * k, rows = Math.ceil((tip - low) / (STEP * k)), columns: number[][] = INNER.map(() => []);
  for (let q = 0; q <= rows; q++) {
    const y = lerp(low, tip, q / rows), ends = rims.map((rim) => add(...on(rim, y)));
    // mezi kraji se předek mírně klene
    for (const [n, t] of INNER.entries()) { const i = fresh(add(ends[0], ends[1], t)); pos[i * 3 + 1] = y; pos[i * 3 + 2] += 0.01 * k * t * (1 - t); uv[i * 2 + 1] = 0.5 + y * weave; columns[n].push(i); }
    if (q % 4 === 3) yield;
  }
  /** pás trojúhelníků mezi dvěma svislými řadami bodů, vlevo `a` */
  const sew = (a: number[], b: number[]) => {
    let i = 0, j = 0;
    while (i < a.length - 1 || j < b.length - 1) {
      if (j === b.length - 1 || i < a.length - 1 && pos[a[i + 1] * 3 + 1] <= pos[b[j + 1] * 3 + 1]) { kept.push(a[i], b[j], a[i + 1]); i++; } else { kept.push(a[i], b[j], b[j + 1]); j++; }
    }
  };
  const strips = [own[0], ...columns, own[1]];
  for (let n = 1; n < strips.length; n++) sew(strips[n - 1], strips[n]);
  yield;
  // světlo podle skutečného tvaru, na krajích řezu z obou stran stejné
  const key = (i: number) => `${Math.round(pos[i * 3] * 1e5)},${Math.round(pos[i * 3 + 1] * 1e5)},${Math.round(pos[i * 3 + 2] * 1e5)}`, sums = new Map<string, THREE.Vector3>();
  for (const i of [...rims.flat(), ...strips.flat()]) sums.set(key(i), new THREE.Vector3());
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
  for (let t = 0; t < kept.length; t += 3) {
    if (t % 3000 === 0) yield;
    if (kept[t] < first && Math.abs(pos[kept[t] * 3] - 0.007 * k) > 0.12 * k) continue;
    const to = [0, 1, 2].map((j) => sums.get(key(kept[t + j]))).filter((n) => n);
    if (!to.length) continue;
    a.fromArray(pos, kept[t] * 3); b.fromArray(pos, kept[t + 1] * 3).sub(a); d.fromArray(pos, kept[t + 2] * 3).sub(a); b.cross(d);
    for (const n of to) n!.add(b);
  }
  for (const i of [...rims.flat(), ...strips.flat()]) a.copy(sums.get(key(i))!).normalize().toArray(nor, i * 3);
  return kept;
}

export function* hoodieSteps(body: UltraBodyData): Generator<void, UltraPart> {
  const shirt = body.parts.get('shirt')!, known = made.get(shirt);
  if (known) return known;
  const height = body.bones[BONE.L_UPPER_ARM][1], src = shirt.geometry;
  yield;
  const  p = src.getAttribute('position'), n = src.getAttribute('normal'), uv = src.getAttribute('uv'), meta = src.getAttribute('aMeta'), si = src.getAttribute('skinIndex'), sw = src.getAttribute('skinWeight');
  const shoulder = height, k = shoulder / 1.459, skin = body.parts.get('skin')!, sp = skin.geometry.getAttribute('position');
  const hem = hemOf(p, shirt.index, k);
  yield;
  const hemY = around(hem, 0, (v) => v.y);
  const level = hem.reduce((s, v) => s + v.y, 0) / hem.length;

  // košile: lem do roviny a nad pružným okrajem mírně nabraná látka
  const pos: number[] = [], nor: number[] = [];
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
    if (Math.round(meta.getX(i)) !== PART.SLEEVE) {
      const az = Math.atan2(x, z), low = hemY(az);
      y += (level - low) * (1 - smooth(y, low, low + 0.16 * k));
      const up = (y - level) / k, puff = 0.007 * k * smooth(up, HEM_BAND - 0.004, HEM_BAND + 0.018) * (1 - smooth(up, HEM_BAND + 0.02, 0.17));
      x += nx * puff; z += nz * puff;
    }
    pos.push(x, y, z); nor.push(nx, ny, nz);
  }
  yield;
  yield* clearLegs(pos, meta, body, level, k);
  const sib = si.clone(), swb = sw.clone();
  yield* followLegs(pos, meta, sib, swb, body, level, k);
  const all = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, size: number): number[] => { const out: number[] = []; for (let i = 0; i < a.count; i++) for (let c = 0; c < size; c++) out.push(c < a.itemSize ? a.getComponent(i, c) : 0); return out; };
  const shirtUv = all(uv, 2), marks0 = all(meta, 4), bones0 = all(sib, 4), weights0 = all(swb, 4);
  // součet vah v předloze není všude přesně 1; body řezu ho mají srovnaný a vedle nesrovnaných by se rozešly
  for (let i = 0; i < weights0.length; i += 4) { const sum = weights0[i] + weights0[i + 1] + weights0[i + 2] + weights0[i + 3]; if (sum > 0) for (let c = 0; c < 4; c++) weights0[i + c] /= sum; }
  const front = yield* onePiece({ pos, nor, uv: shirtUv, meta: marks0, bones: bones0, weights: weights0 }, shirt.index, shoulder, k), base = pos.length / 3;

  // kapuce: paprsky ze středu pod krkem na povrch košile, v rozhalence na kůži
  const flat = new THREE.BufferGeometry();
  flat.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); flat.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  const high: number[] = [];
  for (let t = 0; t < front.length; t += 3) if (pos[front[t] * 3 + 1] > shoulder - 0.26 * k && Math.abs(pos[front[t] * 3]) < 0.24 * k) high.push(front[t], front[t + 1], front[t + 2]);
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
    if (h < 0) { uvs[i * 2] = shirtUv[i * 2]; uvs[i * 2 + 1] = shirtUv[i * 2 + 1]; for (let c = 0; c < 3; c++) marks[i * 4 + c] = marks0[i * 4 + c]; marks[i * 4 + 3] = HOODIE.cloth; }
    else { uvs[i * 2] = Math.floor(h / ROWS) / AROUND; uvs[i * 2 + 1] = h % ROWS / ROWS * 0.2; marks[i * 4] = PART.TOP; marks[i * 4 + 3] = h < cords ? HOODIE.hood : HOODIE.cord; }
    for (let c = 0; c < 4; c++) { bones[i * 4 + c] = h < 0 ? bones0[i * 4 + c] : hb.getComponent(h, c); weights[i * 4 + c] = h < 0 ? weights0[i * 4 + c] : hw.getComponent(h, c); }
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
  const index = [...Array.from(front), ...hi.map((i) => i + base)];
  g.setIndex(index);
  g.userData.shared = true; g.userData.hem = level;
  const part = { geometry: g, index };
  made.set(shirt, part);
  return part;
}

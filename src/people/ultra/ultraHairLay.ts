import * as THREE from 'three';
import { disposeWith } from './ultraBuild';
import { atOnce, paced } from './ultraPace';

/** věc, přes kterou dlouhé vlasy leží: počátek její geometrie v klidové póze a výška, nad kterou se nepočítá (m) */
export interface HairBed { geometry: THREE.BufferGeometry; origin?: readonly number[]; below?: number; /** taška: popruh leží pod vlasy, samotný batoh je přimáčkne k zádům */ bag?: boolean }

const laid = new WeakMap<THREE.BufferGeometry, Map<string, THREE.BufferGeometry>>();
/** pole mřížky, mezera nad oděvem a tloušťka, na kterou se smáčknou prameny zpod látky (m) */
const CELL = 0.01, CLEAR = 0.004, THICK = 0.016;
/** nejmenší vzdálenost vnitřní vrstvy vlasů od vnější (m) */
const LAYER = 0.003;
/** o kolik polí se posun rozšíří a pak vyhladí: přechod přes okraj límce nebo popruhu je pozvolný */
const SPREAD = 3;
/** z jak širokého okolí se bere střed trupu (polí) */
const AROUND = 9;
/** co z tašky vystupuje nad oděv víc, není popruh (m); tak silné zůstanou vlasy pod batohem */
const STRAP = 0.05, PRESSED = 0.005;
/** Jak daleko od středu trupu k zádům (0–1) se vlasy začnou a přestanou zvedat na rameno a místo toho ustupují před látku. */
const SIDE = [0.1, 0.4] as const;
/** nejnižší část rozpuštěných vlasů (m), kde jsou konce prořídlé a vnitřní prameny mezi nimi zůstávají */
const TIPS = 0.12;
/** po kolika trojúhelnících a řádcích mřížky se práce může přerušit */
const TRIANGLES = 128;

/** Rozpuštěné vlasy pod výškou `from` (m) zkrácené na `keep` původní délky. */
export interface HairFall { from: number; keep: number }
/** o kolik se rozpuštěné vlasy ke koncům zúží a kolik jim zbude ze sklonu normál k zemi */
const NARROW = 0.24, DROOP = 0.25;

const keyOf = (bed: readonly HairBed[], fall?: HairFall): string => `${fall?.keep ?? ''}|${bed.map((b) => `${b.geometry.uuid}:${b.below ?? ''}`).join()}`;

/**
 * Dlouhé vlasy položené na oděv: prameny, které v klidové póze vedou pod látkou, límcem, šálou nebo popruhem, se
 * vysunou před ně (vzadu dozadu, vpředu dopředu), vedle krku se zvednou na rameno. Pořadí vrstev se nemění, vnější obrys jen tam, kde by se vlasy
 * pod něj nevešly. Normály se nakloní s posunem, ostatní atributy zůstávají sdílené.
 * `k` = výška postavy / 1,78 m, `fall` = délka rozpuštěných vlasů.
 */
export function layHair(hair: THREE.BufferGeometry, bed: readonly HairBed[], k: number, fall?: HairFall): THREE.BufferGeometry {
  const ready = laid.get(hair)?.get(keyOf(bed, fall));
  if (ready) return ready;
  return atOnce(laySteps(hair, bed, k, fall));
}

/** Totéž předem po kouskách, aby první člověk s dlouhými vlasy nezdržel snímek; výsledek vrátí `layHair`. */
export async function prepareHair(hair: THREE.BufferGeometry, bed: readonly HairBed[], k: number, fall?: HairFall, order = 0): Promise<void> {
  const key = keyOf(bed, fall), done = () => laid.get(hair)?.has(key) ?? false;
  if (!done()) await paced(laySteps(hair, bed, k, fall), order, done);
}

/** rozšíří (největší hodnota v okolí) nebo vyhladí (průměr známých hodnot) pole po řádcích a sloupcích */
function filter(f: Float32Array<ArrayBuffer>, cols: number, rows: number, r: number, widen: boolean): Float32Array<ArrayBuffer> {
  let from = f;
  for (const [step, n, lines, stride] of [[1, cols, rows, cols], [cols, rows, cols, 1]] as const) {
    const to = new Float32Array(f.length).fill(-Infinity);
    for (let l = 0; l < lines; l++) for (let i = 0; i < n; i++) {
      let most = -Infinity, sum = 0, known = 0;
      for (let j = Math.max(0, i - r); j <= Math.min(n - 1, i + r); j++) {
        const v = from[l * stride + j * step];
        if (v === -Infinity) continue;
        most = Math.max(most, v); sum += v; known++;
      }
      if (known) to[l * stride + i * step] = widen ? most : sum / known;
    }
    from = to;
  }
  return from;
}

/** Zkrácené vlasy se ohýbají s tou částí zad, u které teď končí: vazbu na kosti vezmou z nejbližšího místa původního účesu. */
function* rebind(hair: THREE.BufferGeometry, out: Float32Array, used: readonly number[], from: number): Generator<void, Map<string, THREE.BufferAttribute>> {
  const p = hair.getAttribute('position'), grown = new Map<string, THREE.BufferAttribute>(), low = used.filter((i) => p.getY(i) < from + 0.02);
  for (const name of ['skinIndex', 'skinWeight']) {
    const a = hair.getAttribute(name), C = a.array.constructor as new (length: number) => THREE.TypedArray, to = new THREE.BufferAttribute(new C(a.count * a.itemSize), a.itemSize, a.normalized);
    for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) to.setComponent(i, c, a.getComponent(i, c));
    grown.set(name, to);
  }
  for (const [n, i] of low.entries()) {
    if (n % 64 === 63) yield;
    if (p.getY(i) >= from) continue;
    let best = i, near = Infinity;
    for (const j of low) { const d = (p.getY(j) - out[i * 3 + 1]) ** 2 + 0.25 * ((p.getX(j) - out[i * 3]) ** 2 + (p.getZ(j) - out[i * 3 + 2]) ** 2); if (d < near) { near = d; best = j; } }
    for (const [name, to] of grown) { const a = hair.getAttribute(name); for (let c = 0; c < a.itemSize; c++) to.setComponent(i, c, a.getComponent(best, c)); }
  }
  return grown;
}

/**
 * Vzadu mají vlasy pod vnější vrstvou ještě vnitřní, kreslenou naruby (trojúhelníky míří proti normálám). Na oděvu jsou
 * vrstvy jen pár milimetrů od sebe a vnitřní by místy vykoukla jako tmavá ploška. Kde ji vnější celou kryje, vynechá se.
 */
function* outerOnly(hair: THREE.BufferGeometry, out: Float32Array, cell: number, tips: number): Generator<void, THREE.BufferAttribute> {
  const index = hair.getIndex()!, p = hair.getAttribute('position'), nor = hair.getAttribute('normal'), covered = new Set<number>(), inner: number[] = [], keep: number[] = [];
  const e = new THREE.Vector3(), f = new THREE.Vector3(), a = new THREE.Vector3(), v = [0, 0, 0], key = (c: number, r: number) => r * 4096 + c + 2048;
  for (let t = 0; t < index.count; t += 3) {
    if (t % (TRIANGLES * 3) === 0) yield;
    for (let c = 0; c < 3; c++) v[c] = index.getX(t + c);
    a.fromBufferAttribute(p, v[0]); e.fromBufferAttribute(p, v[1]).sub(a); f.fromBufferAttribute(p, v[2]).sub(a); e.cross(f);
    let facing = 0, back = true, low = Infinity;
    for (const i of v) { facing += e.x * nor.getX(i) + e.y * nor.getY(i) + e.z * nor.getZ(i); back &&= out[i * 3 + 2] < 0; low = Math.min(low, out[i * 3 + 1]); }
    if (back && facing < 0 && low > tips) { inner.push(t); continue; }
    keep.push(...v);
    if (!back || facing < 0) continue;
    const [x0, y0, x1, y1, x2, y2] = v.flatMap((i) => [out[i * 3] / cell, out[i * 3 + 1] / cell]), d = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (Math.abs(d) < 1e-6) continue;
    for (let r = Math.floor(Math.min(y0, y1, y2)); r <= Math.max(y0, y1, y2); r++) for (let c = Math.floor(Math.min(x0, x1, x2)); c <= Math.max(x0, x1, x2); c++) {
      const px = c + 0.5 - x0, py = r + 0.5 - y0, u = (px * (y2 - y0) - (x2 - x0) * py) / d, w = ((x1 - x0) * py - px * (y1 - y0)) / d;
      if (u >= 0 && w >= 0 && u + w <= 1) covered.add(key(c, r));
    }
  }
  for (const t of inner) {
    const xs = [0, 1, 2].map((c) => out[index.getX(t + c) * 3] / cell), ys = [0, 1, 2].map((c) => out[index.getX(t + c) * 3 + 1] / cell);
    let hidden = true;
    for (let r = Math.floor(Math.min(...ys)); hidden && r <= Math.max(...ys); r++) for (let c = Math.floor(Math.min(...xs)); c <= Math.max(...xs); c++) if (!covered.has(key(c, r))) { hidden = false; break; }
    if (!hidden) keep.push(index.getX(t), index.getX(t + 1), index.getX(t + 2));
  }
  return new THREE.BufferAttribute(new (index.array.constructor as new (a: number[]) => THREE.TypedArray)(keep), 1);
}

function* laySteps(hair: THREE.BufferGeometry, bed: readonly HairBed[], k: number, fall?: HairFall): Generator<void, THREE.BufferGeometry> {
  const p = hair.getAttribute('position'), nor = hair.getAttribute('normal'), normal = new Float32Array(p.count * 3), used = new Set<number>(hair.getIndex()!.array), cell = CELL * k, out = new Float32Array(p.count * 3);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, bottom = Infinity;
  if (fall) for (const i of used) bottom = Math.min(bottom, p.getY(i));
  for (let i = 0; i < p.count; i++) {
    out[i * 3] = p.getX(i); out[i * 3 + 1] = p.getY(i); out[i * 3 + 2] = p.getZ(i);
    normal[i * 3] = nor.getX(i); normal[i * 3 + 1] = nor.getY(i); normal[i * 3 + 2] = nor.getZ(i);
    if (fall) {
      // splývající vlasy visí svisle, jejich normály v síti ale míří k zemi a dolní polovina by zčernala
      const hang = THREE.MathUtils.smoothstep(fall.from + 0.16 * k - out[i * 3 + 1], 0, 0.16 * k);
      if (normal[i * 3 + 1] < 0) normal[i * 3 + 1] *= 1 - hang * (1 - DROOP);
      const down = fall.from - out[i * 3 + 1];
      if (down > 0 && used.has(i)) { out[i * 3] *= 1 - NARROW * THREE.MathUtils.smoothstep(down / (fall.from - bottom), 0, 1); out[i * 3 + 1] = fall.from - down * fall.keep; }
    }
    if (used.has(i)) { x0 = Math.min(x0, out[i * 3]); x1 = Math.max(x1, out[i * 3]); y0 = Math.min(y0, out[i * 3 + 1]); y1 = Math.max(y1, out[i * 3 + 1]); }
  }
  const pad = (SPREAD + 1) * cell; x0 -= pad; y0 -= pad;
  const cols = Math.ceil((x1 + pad - x0) / cell), rows = Math.ceil((y1 + pad - y0) / cell), size = cols * rows, none = () => new Float32Array(size).fill(-Infinity);
  // nejzazší (0) a nejpřednější (1) místo oděvu v každém poli, měřené směrem ven
  const cloth = [none(), none()], bag = [none(), none()], sign = [-1, 1], x = [0, 0, 0], y = [0, 0, 0], z = [0, 0, 0];
  const depths = Math.ceil(0.5 * k / cell), z0 = -depths * cell / 2, roof = new Float32Array(cols * depths).fill(-Infinity);
  const mark = (to: Float32Array[], c: number, r: number, depth: number) => {
    if (c < 0 || r < 0 || c >= cols || r >= rows) return;
    // nejvyšší místo oděvu nad každým bodem půdorysu: na něm leží vlasy vedle krku
    const q = Math.floor((depth - z0) / cell) * cols + c;
    if (to === cloth && q >= 0 && q < roof.length) roof[q] = Math.max(roof[q], y0 + (r + 1) * cell);
    for (let s = 0; s < 2; s++) to[s][r * cols + c] = Math.max(to[s][r * cols + c], sign[s] * depth);
  };
  for (const { geometry, origin = [0, 0, 0], below = Infinity, bag: carried } of bed) {
    const to = carried ? bag : cloth;
    const q = geometry.getAttribute('position'), index = geometry.getIndex()?.array, n = index?.length ?? q.count;
    for (let t = 0; t < n; t += 3) {
      if (t % (TRIANGLES * 3) === 0) yield;
      for (let c = 0; c < 3; c++) { const i = index ? index[t + c] : t + c; x[c] = (q.getX(i) + origin[0] - x0) / cell; y[c] = (q.getY(i) + origin[1] - y0) / cell; z[c] = q.getZ(i) + origin[2]; }
      if (Math.max(y[0], y[1], y[2]) * cell + y0 > below) continue;
      const lo = Math.max(0, Math.floor(Math.min(x[0], x[1], x[2]))), hi = Math.min(cols - 1, Math.floor(Math.max(x[0], x[1], x[2]))), bottom = Math.max(0, Math.floor(Math.min(y[0], y[1], y[2]))), top = Math.min(rows - 1, Math.floor(Math.max(y[0], y[1], y[2])));
      if (lo > hi || bottom > top) continue;
      for (let c = 0; c < 3; c++) mark(to, Math.floor(x[c]), Math.floor(y[c]), z[c]);
      const d = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]);
      if (Math.abs(d) < 1e-6) continue;
      for (let r = bottom; r <= top; r++) for (let c = lo; c <= hi; c++) {
        const px = c + 0.5 - x[0], py = r + 0.5 - y[0], u = (px * (y[2] - y[0]) - (x[2] - x[0]) * py) / d, w = ((x[1] - x[0]) * py - px * (y[1] - y[0])) / d;
        if (u >= 0 && w >= 0 && u + w <= 1) mark(to, c, r, z[0] + (z[1] - z[0]) * u + (z[2] - z[0]) * w);
      }
    }
  }
  yield;
  const at = (i: number) => Math.floor((out[i * 3 + 1] - y0) / cell) * cols + Math.floor((out[i * 3] - x0) / cell);
  // u krku má límec v jedné výšce třeba jen zadní díl: střed trupu se bere z širšího okolí, jinak by týl patřil dopředu
  const torso = cloth.map((f) => filter(f, cols, rows, AROUND, true)), pack = [none(), none()];
  const floor = cloth.map((f, s) => f.map((v, c) => {
    if (bag[s][c] === -Infinity || v !== -Infinity && bag[s][c] <= v + STRAP * k) return Math.max(v, bag[s][c]);
    pack[s][c] = 1;
    return v;
  }));
  // vodorovné rameno zanechá v půdorysu mezery
  const above = filter(roof, cols, depths, 1, true), wide = floor.map((f) => filter(f, cols, rows, 1, true)), over = new Float32Array(p.count).fill(1), sides: number[][] = [[], []];
  /** vedle krku: co je pod povrchem ramene, zvedne se na něj */
  const lift = (i: number) => {
    const was = out[i * 3 + 1];
    const q = Math.floor((out[i * 3 + 2] - z0) / cell) * cols + Math.floor((out[i * 3] - x0) / cell), top = above[q] ?? -Infinity;
    out[i * 3 + 1] = Math.max(out[i * 3 + 1], Math.min(top + CLEAR * k, out[i * 3 + 1] + 0.05 * k));
    // co leží na rameni, má i světlo jako rameno
    normal[i * 3 + 1] += Math.min(2, (out[i * 3 + 1] - was) / (0.012 * k));
  };
  for (const i of used) {
    const c = at(i), back = torso[0][c], front = torso[1][c];
    if (back === -Infinity) continue;
    const mid = (front - back) / 2, s = out[i * 3 + 2] > mid ? 1 : 0;
    over[i] = THREE.MathUtils.smoothstep(Math.abs(out[i * 3 + 2] - mid) / Math.max(1e-3, (front + back) / 2), SIDE[0], SIDE[1]);
    if (over[i] > 0) sides[s].push(i);
    else lift(i);
  }
  for (let s = 0; s < 2; s++) {
    yield;
    // nejhlubší (se znaménkem minus, aby stačilo stejné rozšíření) a nejvyšší pramen v okolí
    let deep = none(), high = none();
    for (const i of sides[s]) { const c = at(i), d = sign[s] * out[i * 3 + 2]; deep[c] = Math.max(deep[c], -d); high[c] = Math.max(high[c], d); }
    deep = filter(deep, cols, rows, SPREAD, true); high = filter(high, cols, rows, SPREAD, true);
    const pressed = filter(pack[s], cols, rows, SPREAD * 2, true);
    let low = none(), top = none();
    for (let c = 0; c < size; c++) {
      if (deep[c] === -Infinity) continue;
      const from = -deep[c], lie = Math.max(from, wide[s][c] + CLEAR * k);
      low[c] = lie - from; top[c] = Math.max(0, lie + Math.min(high[c] - from, THICK * k) - high[c]);
      if (pressed[c] > 0 && wide[s][c] > -Infinity) { low[c] = wide[s][c] + 0.4 * CLEAR * k - from; top[c] = wide[s][c] + PRESSED * k - high[c]; }
    }
    yield;
    low = filter(filter(low, cols, rows, SPREAD, true), cols, rows, SPREAD, false); top = filter(filter(top, cols, rows, SPREAD, true), cols, rows, SPREAD, false);
    const sample = (f: Float32Array, i: number, du = 0, dv = 0): number => {
      const u = (out[i * 3] - x0) / cell - 0.5 + du, v = (out[i * 3 + 1] - y0) / cell - 0.5 + dv, c = Math.floor(u), r = Math.floor(v);
      let sum = 0, all = 0;
      for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
        const h = f[THREE.MathUtils.clamp(r + a, 0, rows - 1) * cols + THREE.MathUtils.clamp(c + b, 0, cols - 1)], w = (a ? v - r : 1 - v + r) * (b ? u - c : 1 - u + c);
        if (h > -Infinity) { sum += h * w; all += w; }
      }
      return all > 0 ? sum / all : 0;
    };
    for (const i of sides[s]) {
      const d = sign[s] * out[i * 3 + 2], from = -sample(deep, i), to = sample(high, i), t = to > from ? THREE.MathUtils.clamp((d - from) / (to - from), 0, 1) : 0;
      // posun měnící se od místa k místu plochu naklání, normály se nakloní s ní
      const push = (du: number, dv: number) => {
        // posun kvůli jedinému hlubokému pramenu se rozšíří i na okolní: vnitřní vlas nesmí předběhnout vnější a trčet z účesu
        const outer = sample(top, i, du, dv), room = to - from + outer;
        return THREE.MathUtils.lerp(Math.min(sample(low, i, du, dv), room - Math.min(LAYER * k, 0.2 * Math.max(0, room))), outer, t);
      }, nz = normal[i * 3 + 2] * sign[s] * over[i] / (2 * cell);
      const tilt = (d: number) => THREE.MathUtils.clamp(d * nz, -1, 1);
      normal[i * 3] -= tilt(push(1, 0) - push(-1, 0)); normal[i * 3 + 1] -= tilt(push(0, 1) - push(0, -1));
      const c = at(i), moved = d + over[i] * push(0, 0);
      // hladký posun může v ostrém rohu látky kousek chybět: vlas pod ní nezůstane nikdy
      out[i * 3 + 2] = sign[s] * (over[i] === 1 ? Math.max(moved, wide[s][c] + CLEAR * k * (pressed[c] > 0 ? 0.3 : 0.5 + t)) : moved);
      if (over[i] < 1) lift(i);
    }
  }
  const bound = fall && fall.keep < 1 ? yield* rebind(hair, out, [...used], fall.from) : null;
  for (let i = 0; i < p.count; i++) {
    const d = Math.hypot(normal[i * 3], normal[i * 3 + 1], normal[i * 3 + 2]) || 1;
    for (let c = 0; c < 3; c++) normal[i * 3 + c] /= d;
  }
  const index = fall ? yield* outerOnly(hair, out, cell, y0 + pad + TIPS * k) : hair.getIndex();
  const key = keyOf(bed, fall);
  let known = laid.get(hair);
  if (!known) laid.set(hair, known = new Map());
  const ready = known.get(key); // mezitím ho mohl dopočítat někdo jiný
  if (ready) return ready;
  const g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(hair.attributes)) g.setAttribute(name, bound?.get(name) ?? a);
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setAttribute('position', new THREE.BufferAttribute(out, 3));
  g.morphAttributes = hair.morphAttributes; g.morphTargetsRelative = hair.morphTargetsRelative;
  g.setIndex(index);
  g.userData.shared = true;
  known.set(key, g);
  disposeWith(hair, g);
  return g;
}

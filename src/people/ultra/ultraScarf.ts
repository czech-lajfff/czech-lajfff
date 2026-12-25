import type { UltraPart } from './ultraAssets';
import * as THREE from 'three';
import { disposeWith } from './ultraBuild';
import { atOnce, paced } from './ultraPace';

const laid = new WeakMap<THREE.BufferGeometry, WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>>();
/** jak vysoko nad oděvem šála leží (m) */
const CLEAR = 0.005;
/** okolí, ve kterém se hledá spodní strana šály a nejvyšší místo oděvu (m) */
const NEAR = 0.012;

/** po kolika trojúhelnících oděvu a po kolika bodech cípu se práce může přerušit */
const TRIANGLES = 256, POINTS = 8;

/**
 * Šála s atributem `aGap`: o kolik (m, dozadu v klidové póze) má každé místo cípu klesnout, aby vleže ležel na oděvu
 * `cloth`. Smyčka kolem krku se nehýbe. Ostatní atributy zůstávají sdílené. `shoulder` = výška ramene, `k` = výška postavy / 1,78 m.
 */
export function layScarf(scarf: THREE.BufferGeometry, cloth: THREE.BufferGeometry, shoulder: number, k: number): THREE.BufferGeometry {
  const ready = laid.get(scarf)?.get(cloth);
  if (ready) return ready;
  return atOnce(laySteps(scarf, cloth, shoulder, k));
}

/** Totéž předem po kouskách, aby první člověk se šálou nezdržel snímek; výsledek vrátí `layScarf`. */
export async function prepareScarf(scarf: THREE.BufferGeometry, cloth: THREE.BufferGeometry, shoulder: number, k: number, order = 0): Promise<void> {
  const done = () => laid.get(scarf)?.has(cloth) ?? false;
  if (!done()) await paced(laySteps(scarf, cloth, shoulder, k), order, done);
}

function* laySteps(scarf: THREE.BufferGeometry, cloth: THREE.BufferGeometry, shoulder: number, k: number): Generator<void, THREE.BufferGeometry> {
  const p = scarf.getAttribute('position'), q = cloth.getAttribute('position'), index = cloth.getIndex()!.array, gap = new Float32Array(p.count), near = NEAR * k;
  const tail: number[] = [], box = new THREE.Box2(), at = new THREE.Vector2();
  for (let i = 0; i < p.count; i++) if (p.getZ(i) > 0.05 * k && p.getY(i) < shoulder) { tail.push(i); box.expandByPoint(at.set(p.getX(i), p.getY(i))); }
  box.expandByScalar(near);
  // mřížka po `near`: v každém poli body cípu a trojúhelníky předku oděvu, které do něj zasahují
  const col = (x: number) => Math.floor((x - box.min.x) / near), row = (y: number) => Math.floor((y - box.min.y) / near), cols = Math.max(0, col(box.max.x)) + 1, rows = Math.max(0, row(box.max.y)) + 1;
  const points: number[][] = Array.from({ length: cols * rows }, () => []), front: number[][][] = Array.from({ length: cols * rows }, () => []);
  for (const i of tail) points[row(p.getY(i)) * cols + col(p.getX(i))].push(i);
  for (let t = 0; t < index.length; t += 3) {
    if (t % (TRIANGLES * 3) === 0) yield;
    const a = index[t], b = index[t + 1], c = index[t + 2], ax = q.getX(a), ay = q.getY(a), az = q.getZ(a), bx = q.getX(b), by = q.getY(b), bz = q.getZ(b), cx = q.getX(c), cy = q.getY(c), cz = q.getZ(c);
    const x0 = Math.min(ax, bx, cx), x1 = Math.max(ax, bx, cx), y0 = Math.min(ay, by, cy), y1 = Math.max(ay, by, cy);
    if (Math.max(az, bz, cz) <= 0 || x1 <= box.min.x || x0 >= box.max.x || y1 <= box.min.y || y0 >= box.max.y) continue;
    const v = [ax, ay, az, bx, by, bz, cx, cy, cz];
    for (let y = Math.max(0, row(y0)); y <= Math.min(rows - 1, row(y1)); y++) for (let x = Math.max(0, col(x0)); x <= Math.min(cols - 1, col(x1)); x++) front[y * cols + x].push(v);
  }
  const surface = (x: number, y: number): number => {
    let z = -Infinity;
    for (const [ax, ay, az, bx, by, bz, cx, cy, cz] of front[THREE.MathUtils.clamp(row(y), 0, rows - 1) * cols + THREE.MathUtils.clamp(col(x), 0, cols - 1)]) {
      const d = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
      if (Math.abs(d) < 1e-9) continue;
      const u = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / d, w = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / d;
      if (u >= 0 && w >= 0 && u + w <= 1) z = Math.max(z, az + (bz - az) * u + (cz - az) * w);
    }
    return z;
  };
  for (const [n, i] of tail.entries()) {
    if (n % POINTS === 0) yield;
    const x = p.getX(i), y = p.getY(i), c = col(x), r = row(y);
    let under = Infinity;
    for (let v = Math.max(0, r - 1); v <= Math.min(rows - 1, r + 1); v++) for (let u = Math.max(0, c - 1); u <= Math.min(cols - 1, c + 1); u++)
      for (const j of points[v * cols + u]) if (Math.hypot(p.getX(j) - x, p.getY(j) - y) < near) under = Math.min(under, p.getZ(j));
    const top = Math.max(surface(x, y), surface(x + near, y), surface(x - near, y), surface(x, y + near), surface(x, y - near));
    if (top > -Infinity) gap[i] = (under - top - CLEAR * k) * THREE.MathUtils.smoothstep(shoulder - y, 0, 0.07 * k);
  }
  let known = laid.get(scarf);
  if (!known) laid.set(scarf, known = new WeakMap());
  const ready = known.get(cloth); // mezitím ho mohl dopočítat někdo jiný
  if (ready) return ready;
  const g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(scarf.attributes)) g.setAttribute(name, a);
  g.setAttribute('aGap', new THREE.BufferAttribute(gap, 1));
  g.morphAttributes = scarf.morphAttributes; g.morphTargetsRelative = scarf.morphTargetsRelative;
  g.setIndex(scarf.getIndex());
  g.userData.shared = true;
  known.set(cloth, g);
  disposeWith(scarf, g);
  return g;
}

/** Smyčka i cípy jsou v datech otevřené trubice a do konců bylo vidět jako do tmavé štěrbiny: jejich zavření.
 *  Vrací index šály i s novými trojúhelníky, které jen spojují body okraje; další vrcholy nepřibudou. */
export function closeEnds(scarf: UltraPart): number[] {
  const p = scarf.geometry.getAttribute('position'), known = new Map<string, number>(), first: number[] = [], at: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const key = `${Math.round(p.getX(i) * 2e4)},${Math.round(p.getY(i) * 2e4)},${Math.round(p.getZ(i) * 2e4)}`;
    let n = known.get(key);
    if (n === undefined) { known.set(key, n = first.length); first.push(i); }
    at.push(n);
  }
  const index = Array.from(scarf.index), edges = new Set<string>();
  for (let t = 0; t < index.length; t += 3) for (let c = 0; c < 3; c++) edges.add(`${at[index[t + c]]},${at[index[t + (c + 1) % 3]]}`);
  // okraj = hrana bez protisměrné sousedky; v pevném pořadí podle dat
  const next = new Map<number, number>();
  for (const e of edges) { const [a, b] = e.split(',').map(Number); if (a !== b && !edges.has(`${b},${a}`)) next.set(a, b); }
  const seen = new Set<number>();
  for (const start of next.keys()) {
    const loop: number[] = [];
    let c: number | undefined = start;
    while (c !== undefined && !seen.has(c)) { seen.add(c); loop.push(c); c = next.get(c); }
    if (c !== start || loop.length < 3 || loop.length > 40) continue;
    // cikcak napříč drží plochu rovnější než vějíř z jednoho bodu
    for (let lo = 0, hi = loop.length - 1, up = true; hi - lo > 1; up = !up) {
      if (up) { index.push(first[loop[lo]], first[loop[hi]], first[loop[lo + 1]]); lo++; }
      else { index.push(first[loop[lo]], first[loop[hi]], first[loop[hi - 1]]); hi--; }
    }
  }
  return index;
}

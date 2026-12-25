// Prodloužený šos kabátu navazuje na bundu: pás z dat (tools/people-ultra/extra.py) začínal na nerovném lemu bundy, místy od ní
// odstával a místy se do ní nořil, takže v pase byl zubatý šev s tmavými štěrbinami. Tady se srovná do hladké čáry, přilehne na
// povrch bundy a u švu převezme její normály a váhy kostí.
import * as THREE from 'three';
import { BONE } from '../../player/avatarPose';
import type { UltraPart } from './ultraAssets';
import { Surface } from './ultraGuard';
import { Nearest } from './ultraNearest';
import { mixWeights } from './ultraWeights';

/** řady pásu shora dolů (`rows` v extra.py + 1) */
const ROWS = 15;
/** odstup od bundy na švu a na spodku překryvu, výška překryvu, zvednutí švu nad lem (m) */
const SEAM = 0.001, OVER = 0.002, LAP = 0.012, LIFT = 0.004;
/** za kolik řad pás přejde k vlastnímu tvaru a kolik sousedů na každou stranu vyrovná švovou čáru */
const FADE = 5, WINDOW = 6;
const ARMS: ReadonlySet<number> = new Set([BONE.L_UPPER_ARM, BONE.L_FOREARM, BONE.R_UPPER_ARM, BONE.R_FOREARM]);

/**
 * Mřížka pásu, který má kabát navíc proti bundě: vrchol řady `r` a sloupce `c` je `at[r * cols + c]`. Vrcholy v datech nejdou
 * po řadách, pořadí proto dávají trojúhelníky: čtverec pásu je (r, c+1), (r, c), (r+1, c) a (r, c+1), (r+1, c), (r+1, c+1).
 */
export function coatStrip(coat: UltraPart, jacket: UltraPart): { at: Int32Array; cols: number; from: number } | null {
  const base = jacket.index.length, wide = (coat.index.length - base) / 6 / (ROWS - 1), cols = wide + 1;
  if (!Number.isInteger(wide) || cols < 8) return null;
  const at = new Int32Array(ROWS * cols).fill(-1);
  for (let r = 0; r < ROWS - 1; r++) for (let c = 0; c < wide; c++) {
    const q = base + (r * wide + c) * 6;
    for (const [k, i] of [[r * cols + c + 1, 0], [r * cols + c, 1], [(r + 1) * cols + c, 2], [(r + 1) * cols + c + 1, 5]]) {
      if (at[k] >= 0 && at[k] !== coat.index[q + i]) return null;
      at[k] = coat.index[q + i];
    }
  }
  return { at, cols, from: at.reduce((m, v) => Math.min(m, v), Infinity) };
}

export function* joinCoat(coat: UltraPart, jacket: UltraPart): Generator<void> {
  const strip = coatStrip(coat, jacket);
  if (!strip) return;
  const { from, cols, at: grid } = strip, g = coat.geometry, p = g.getAttribute('position'), n = g.getAttribute('normal'), bone = g.getAttribute('skinIndex'), weight = g.getAttribute('skinWeight');
  const at = (r: number, c: number) => grid[r * cols + c], arm = (i: number) => { let w = 0; for (let c = 0; c < 4; c++) if (ARMS.has(bone.getComponent(i, c))) w += weight.getComponent(i, c); return w; };
  // trup bundy bez rukávů; v kabátu je bunda první část sítě
  const trunk: number[] = [];
  for (let t = 0; t < jacket.index.length; t += 3) { const v = [coat.index[t], coat.index[t + 1], coat.index[t + 2]]; if (v.every((i) => i < from && arm(i) < 0.3)) trunk.push(...v); }
  const surface = new Surface().add({ geometry: g, index: trunk }, 0), near = new Nearest(p, [...new Set(trunk)], 0.03);
  yield;
  let z0 = 0;
  for (let c = 0; c < cols; c++) z0 += p.getZ(at(0, c)) / cols;
  // švová čára leží nad všemi zuby lemu: klouzavé maximum výšek, pak průměr přes užší okno (nikde tedy neklesne pod lem)
  const mean = (list: number[], half: number) => list.map((_, i) => { let s = 0, k = 0; for (let j = Math.max(0, i - half); j <= Math.min(list.length - 1, i + half); j++) { s += list[j]; k++; } return s / k; });
  const row0 = Array.from({ length: cols }, (_, c) => p.getY(at(0, c))), top = row0.map((_, c) => Math.max(...row0.slice(Math.max(0, c - WINDOW), c + WINDOW + 1)) + LIFT);
  const seam = mean(mean(top, WINDOW >> 1), WINDOW >> 1), hem = Array.from({ length: cols }, (_, c) => p.getY(at(ROWS - 1, c)));
  const ray = Array.from({ length: cols }, (_, c) => { const x = p.getX(at(0, c)), z = p.getZ(at(0, c)) - z0, far = Math.hypot(x, z); return [x / far, z / far]; });
  // povrch bundy na švu a na spodku překryvu; kde paprsek mine, vezme se soused
  const under = (drop: number) => {
    const hit = ray.map(([x, z], c) => { const far = surface.far(0, seam[c] - drop, z0, x, 0, z, 0.4), own = Math.hypot(p.getX(at(0, c)), p.getZ(at(0, c)) - z0); return far > 0 && Math.abs(far - own) < 0.06 ? far : -1; });
    return hit.map((v, c) => { for (let d = 0; v < 0 && d < cols; d++) v = Math.max(hit[c - d] ?? -1, hit[c + d] ?? -1); return v; });
  };
  const upper = under(0), lower = mean(under(LAP), 2).map((v, c) => Math.max(v, upper[c] - 0.004));
  yield;
  for (let r = 0; r < ROWS; r++) {
    const k = Math.min(1, r / FADE), ease = k * k * (3 - 2 * k);
    // vlastní šířka pásu vyhlazená do stran, u švu plynule přejde na povrch bundy
    const own = mean(ray.map((_, c) => Math.hypot(p.getX(at(r, c)), p.getZ(at(r, c)) - z0)), r < FADE ? 1 : 0);
    for (let c = 0; c < cols; c++) {
      const i = at(r, c), x = p.getX(i), z = p.getZ(i) - z0, y = r === 0 ? seam[c] : r === 1 ? seam[c] - LAP : seam[c] - LAP + (hem[c] - seam[c] + LAP) * (r - 1) / (ROWS - 2);
      const flat = r === 0 ? upper[c] + SEAM : lower[c] + OVER, wide = r < 2 ? flat : flat * (1 - ease) + own[c] * ease, f = wide / Math.hypot(x, z);
      p.setXYZ(i, x * f, y, z0 + z * f);
    }
  }
  yield;
  // bunda pod překryvem je schovaná a při kroku by mohla vyjít ven: vynechá se
  const line = (i: number) => {
    const x = p.getX(i), z = p.getZ(i) - z0, far = Math.hypot(x, z);
    let best = 0, most = -2;
    for (let c = 0; c < cols; c++) { const d = (x * ray[c][0] + z * ray[c][1]) / far; if (d > most) { most = d; best = c; } }
    return seam[best] - LAP;
  };
  const gone = new Set(trunk.filter((i) => p.getY(i) < line(i))), index: number[] = [];
  for (let t = 0; t < coat.index.length; t += 3) { const v = [coat.index[t], coat.index[t + 1], coat.index[t + 2]]; if (!(t < jacket.index.length && v.every((i) => gone.has(i)))) index.push(...v); }
  g.userData.strip = strip;
  const packed = Uint16Array.from(index);
  coat.index = packed; g.setIndex(new THREE.BufferAttribute(packed, 1));
  yield;
  // normály z nového tvaru, u švu plynule podle bundy; váhy kostí také, jinak by se šev při kroku rozevřel
  const a = new THREE.Vector3(), b = new THREE.Vector3(), m = new THREE.Vector3(), clampRow = (r: number) => Math.min(ROWS - 1, Math.max(0, r)), clampCol = (c: number) => Math.min(cols - 1, Math.max(0, c));
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < cols; c++) {
    const i = at(r, c);
    a.fromBufferAttribute(p, at(r, clampCol(c + 1))).sub(b.fromBufferAttribute(p, at(r, clampCol(c - 1))));
    m.fromBufferAttribute(p, at(clampRow(r + 1), c)).sub(b.fromBufferAttribute(p, at(clampRow(r - 1), c)));
    a.cross(m).normalize();
    if (a.x * p.getX(i) + a.z * (p.getZ(i) - z0) < 0) a.negate();
    const k = 1 - Math.min(1, r / FADE);
    if (k > 0) {
      near.find(p.getX(i), p.getY(i), p.getZ(i), 3);
      m.set(0, 0, 0);
      let all = 0;
      for (let q = 0; q < near.count; q++) all += 1 / (near.square[q] + 1e-5);
      const from = [{ bone, weight, from: i, share: 1 - k }];
      for (let q = 0; q < near.count; q++) { const w = 1 / (near.square[q] + 1e-5) / all; m.addScaledVector(b.fromBufferAttribute(n, near.index[q]), w); from.push({ bone, weight, from: near.index[q], share: w * k }); }
      a.lerp(m, k).normalize();
      mixWeights(bone, weight, i, from);
    }
    n.setXYZ(i, a.x, a.y, a.z);
  }
}

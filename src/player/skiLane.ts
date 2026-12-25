// Kudy vede běžkař: po sněhu vedle vyšlapané cesty. Čistá geometrie bez three.js, testy v tests/unit/skiMotion.test.ts.

export interface LanePath { t: string; w: number; p: ArrayLike<number> }
/** cesty, na kterých chodci sníh prošlapou na zem (stejný výběr jako vyšlapaný pás v Ultra, world/groundTread.ts) */
export const isTrodden = (type: string): boolean => type === 'footway' || type === 'pedestrian' || type === 'path';
/** osa lyžařské stopy za krajem cesty (m) */
export const LANE_SIDE = 0.75;
/** půl rozchodu lyží s okrajem: blíž k cestě už by jedna drážka vedla po holé zemi */
const TRACK_HALF = 0.16;
/** odklon od směru cesty, od kterého už běžkař jede jinam a nic ho nevede (rad) */
const FOLLOW = 0.7;
const PULL = 0.45, PULL_MAX = 0.4;

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** cesta ve směru jízdy: její směr, poloha vůči ose (kladná vlevo) a půl šířky */
export interface Lane { yaw: number; lat: number; half: number }

function each(paths: Iterable<LanePath>, x: number, z: number, visit: (d: number, lat: number, yaw: number, half: number) => void): void {
  for (const { t, w, p } of paths) {
    if (!isTrodden(t)) continue;
    for (let i = 2; i < p.length; i += 2) {
      const ex = p[i] - p[i - 2], ez = p[i + 1] - p[i - 1], len = Math.hypot(ex, ez);
      if (len < 1e-3) continue;
      const dx = x - p[i - 2], dz = z - p[i - 1], u = Math.max(0, Math.min(1, (dx * ex + dz * ez) / (len * len)));
      visit(Math.hypot(dx - ex * u, dz - ez * u), (dx * ez - dz * ex) / len, Math.atan2(ex, ez), w / 2);
    }
  }
}

/** leží bod na vyšlapané cestě? */
export function onTrodden(paths: Iterable<LanePath>, x: number, z: number): boolean {
  let hit = false;
  each(paths, x, z, (d, _lat, _yaw, half) => { hit ||= d < half + TRACK_HALF; });
  return hit;
}

/** nejbližší vyšlapaná cesta, která vede zhruba směrem `yaw`; dál než `reach` za krajem žádná */
export function laneAt(paths: Iterable<LanePath>, x: number, z: number, yaw: number, reach = 2): Lane | null {
  let best = reach, lane: Lane | null = null;
  each(paths, x, z, (d, lat, along, half) => {
    if (d - half >= best) return;
    const same = Math.abs(wrap(along - yaw)) < FOLLOW;
    if (!same && Math.abs(wrap(along + Math.PI - yaw)) >= FOLLOW) return;
    best = d - half;
    lane = same ? { yaw: along, lat, half } : { yaw: wrap(along + Math.PI), lat: -lat, half };
  });
  return lane;
}

/** strana, po které běžkař jede: ta, na které je, u osy cesty dosavadní `last`, jinak pravá; 1 = vlevo */
export const laneSide = (lane: Lane, last = 0): number => (lane.lat > 0.25 ? 1 : lane.lat < -0.25 ? -1 : last || -1);

/** o kolik se má natočit, aby plynule najel na odstup `offset` od osy (kladný vlevo) */
export const laneTurn = (lane: Lane, yaw: number, offset: number): number =>
  wrap(lane.yaw + Math.max(-PULL_MAX, Math.min(PULL_MAX, (offset - lane.lat) * PULL)) - yaw);

/** jak daleko vedle cesty se ještě jezdí (m) a jak daleko dopředu musí být sníh vedle ní volný */
export const SHOULDER = 1.5;
const LANE_LOOK = [1.5, 3, 4.5];

/** Vede lyže na sníh vedle vyšlapané cesty; kde tam něco stojí, zpátky na její kraj. */
export class LaneGuide {
  /** strana cesty, po které jede (1 vlevo, −1 vpravo); drží se i při objíždění, ruší ji vlastní zatáčení a odjezd od cesty */
  private side = 0;

  reset(): void { this.side = 0; }

  /** o kolik se mají lyže stočit; `free` = na místě se dá jet */
  steer(paths: Iterable<LanePath>, x: number, z: number, yaw: number, free: (x: number, z: number) => boolean): number {
    const lane = laneAt(paths, x, z, yaw, SHOULDER + 0.5);
    if (!lane) { this.side = 0; return 0; }
    const side = this.side = laneSide(lane, this.side), offset = side * (lane.half + LANE_SIDE), sin = Math.sin(lane.yaw), cos = Math.cos(lane.yaw);
    const clear = LANE_LOOK.every((ahead) => free(x + sin * ahead + cos * (offset - lane.lat), z + cos * ahead - sin * (offset - lane.lat)));
    return laneTurn(lane, yaw, clear ? offset : side * Math.max(0, lane.half - 0.4));
  }
}

/** lomená čára posunutá doleva o `off` (záporné doprava), v zalomení na ose úhlu */
export function offsetLine(p: ArrayLike<number>, off: number): number[] {
  const pts: number[] = [];
  for (let i = 0; i < p.length; i += 2) if (!i || Math.hypot(p[i] - pts[pts.length - 2], p[i + 1] - pts[pts.length - 1]) > 1e-3) pts.push(p[i], p[i + 1]);
  const n = pts.length / 2, out: number[] = [];
  if (n < 2) return out;
  const normal = (i: number): [number, number] => {
    const ex = pts[i * 2 + 2] - pts[i * 2], ez = pts[i * 2 + 3] - pts[i * 2 + 1], l = Math.hypot(ex, ez);
    return [ez / l, -ex / l];
  };
  for (let i = 0; i < n; i++) {
    const a = normal(Math.max(0, i - 1)), b = normal(Math.min(n - 2, i)), x = a[0] + b[0], z = a[1] + b[1], l = Math.hypot(x, z) || 1;
    const k = off * Math.min(1.5, 2 / l); // 2 / l = 1 / cos poloviny zalomení
    out.push(pts[i * 2] + (x / l) * k, pts[i * 2 + 1] + (z / l) * k);
  }
  return out;
}

// Tvar vlakové linky z GTFS je místy jen hrubá čára desítky metrů od koleje. Vlak i kreslené lože by se pak
// po výšce zachytily na mostovce silnice (Dobříšská: hnědý šikmý pruh s kolejnicemi přes vozovku).

/** silnice, po kterých vlak nikdy nejede */
export const isRoadOnly = (type: string): boolean => /^(motorway|trunk)(_link)?$/.test(type);

/**
 * ID silničních mostovek v okolí tratě (jejich osa blíž než půl šířky a 10 m). Počítá se jednou pro trať,
 * aby se za jízdy neprocházely desky celého města.
 */
export function roadDecksNear(track: readonly number[], bridges: readonly { id: number; t: string; w: number; p: ArrayLike<number> }[]): number[] {
  return bridges.filter((b) => {
    if (!isRoadOnly(b.t)) return false;
    const r = b.w / 2 + 10;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < b.p.length; i += 2) {
      x0 = Math.min(x0, b.p[i] - r); x1 = Math.max(x1, b.p[i] + r);
      z0 = Math.min(z0, b.p[i + 1] - r); z1 = Math.max(z1, b.p[i + 1] + r);
    }
    // jen úseky trati, které zasahují do obdélníku mostu (celá trať × celý most stálo při startu stovky ms)
    const segs: number[] = [];
    for (let i = 2; i < track.length; i += 2) {
      if (Math.max(track[i - 2], track[i]) >= x0 && Math.min(track[i - 2], track[i]) <= x1
        && Math.max(track[i - 1], track[i + 1]) >= z0 && Math.min(track[i - 1], track[i + 1]) <= z1) segs.push(i);
    }
    const near = (x: number, z: number): boolean => segs.some((i) => {
      const ax = track[i - 2], az = track[i - 1], dx = track[i] - ax, dz = track[i + 1] - az;
      const s = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      return Math.hypot(x - ax - dx * s, z - az - dz * s) < r;
    });
    // vzorky po 4 m: osa mostu může trať jen křížit mezi dvěma vrcholy
    for (let i = 2; segs.length && i < b.p.length; i += 2) {
      const n = Math.max(1, Math.ceil(Math.hypot(b.p[i] - b.p[i - 2], b.p[i + 1] - b.p[i - 1]) / 4));
      for (let k = 0; k <= n; k++) {
        if (near(b.p[i - 2] + (b.p[i] - b.p[i - 2]) * k / n, b.p[i - 1] + (b.p[i + 1] - b.p[i - 1]) * k / n)) return true;
      }
    }
    return false;
  }).map((b) => b.id);
}

/** Leží výška `y` na mostovce silnice, vrátí terén pod ní, jinak `y`. */
export function trainFloor(x: number, z: number, y: number, ground: number, roadIds: readonly number[],
  deckAt: (x: number, z: number, maxY: undefined, id: number) => number | null): number {
  if (y - ground < 0.2) return y; // na zemi není co hledat
  for (const id of roadIds) {
    const deck = deckAt(x, z, undefined, id);
    if (deck !== null && Math.abs(deck - y) < 0.05) return ground;
  }
  return y;
}

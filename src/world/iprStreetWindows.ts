import { packFacade, snapFacade } from './facade';
import { UPPER_START } from './iprFacadeLevels';
import type { IprRoof } from './iprRoof';

type Point = IprRoof['joins'][number]['a'];
type Fill = { a: Point; b: Point; nx: number; nz: number; eave: number; fan?: { top: Point[] } };

export type WindowBand = { u: (x: number, z: number) => number; width: number; pack: number };

export interface UpperFront {
  ax: number; az: number; bx: number; bz: number; nx: number; nz: number;
  eave: number; style: number; street: () => boolean;
}

/** Jen pás od jednoho nároží ke druhému. Rozdělení hrany sítí střechy
 * nesmí posunout osy oken, ani vytvořit okna na zbytku vedle štítu. */
export function upperWindows(fills: Fill[], fronts: UpperFront[]) {
  const bands = new Map<Fill, WindowBand>();
  for (const { ax, az, bx, bz, nx, nz, eave, style, street } of fronts) {
    const length = Math.hypot(bx - ax, bz - az);
    const u = (x: number, z: number) => ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / length;
    const onWall = ([x, , z]: Point) => Math.abs((x - ax) * nx + (z - az) * nz) < 0.02 &&
      u(x, z) >= -0.02 && u(x, z) <= length + 0.02;
    const end = (f: Fill) => f.fan ? f.fan.top[f.fan.top.length - 1] : f.b;
    const parts = fills.filter(f => f.eave === eave && f.nx * nx + f.nz * nz > 0.9999 && onWall(f.a) && onWall(end(f)));
    let low = Infinity, high = -Infinity, covered = 0;
    for (const f of parts) {
      const last = end(f);
      const start = u(f.a[0], f.a[2]), stop = u(last[0], last[2]);
      if (Math.abs(start - covered) > 0.02 || stop <= start) { covered = -1; break; }
      covered = stop;
      for (const [, y] of f.fan?.top ?? [f.a, f.b]) {
        low = Math.min(low, y - eave);
        high = Math.max(high, y - eave);
      }
    }
    // Kolísání okapu v měření IPR. Okna končí pod nejnižším bodem.
    if (Math.abs(covered - length) > 0.02 || low < 2.8 || high - low > 1 || !street()) continue;
    const band = { u, width: snapFacade(length), pack: packFacade(UPPER_START + low, style) };
    for (const f of parts) bands.set(f, band);
  }
  return bands;
}

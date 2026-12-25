// Geometrie tras MHD (čistá logika): posun osy trasy na kolej / jízdní pruh, strana zastávky a poloha soupravy.
// Souřadnice: x = východ, z = jih, směr h = atan2(dx, dz); vpravo ve směru jízdy je (−cos h, sin h) = (−dz, dx)/|d|.
import { clamp, type Polyline } from '../core/util';
import { railOffsetAt } from './railOffset.mjs';

/** jednotkový vektor doprava ve směru h (pravá strana vozu, dveře) */
export function rightOf(h: number): [number, number] {
  return [-Math.cos(h), Math.sin(h)];
}

/**
 * Posune polyline [x0, z0, x1, z1, …] o `off` metrů doprava ve směru průchodu body (pravostranný provoz:
 * kolej / jízdní pruh vpravo od osy trasy). Záporné `off` posouvá doleva. Normála v bodě podle sousedních bodů.
 * `off` může být i pole posunů po bodech (proměnný posun, viz `railTrack`).
 */
export function offsetPolyline(p: ArrayLike<number>, offs: number | ArrayLike<number>): number[] {
  const n = p.length / 2;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const off = typeof offs === 'number' ? offs : offs[i];
    const ax = p[Math.max(0, i - 1) * 2], az = p[Math.max(0, i - 1) * 2 + 1];
    const bx = p[Math.min(n - 1, i + 1) * 2], bz = p[Math.min(n - 1, i + 1) * 2 + 1];
    const dx = bx - ax, dz = bz - az;
    const l = Math.hypot(dx, dz) || 1;
    out.push(p[i * 2] - (dz / l) * off, p[i * 2 + 1] + (dx / l) * off);
  }
  return out;
}

/**
 * Kolej vlaku z osy GTFS a lomené čáry posunu `knots` [s0, off0, s1, off1, …] (staničení osy, pipeline
 * `railOffset.mjs`): do osy se vloží body zlomů posunu (přechod mezi dvoukolejkou a jednokolejkou leží přesně
 * tam, kde má, i na dlouhém rovném úseku) a každý bod se posune o interpolovaný posun.
 */
export function railTrack(p: ArrayLike<number>, knots: ArrayLike<number>): number[] {
  const n = p.length / 2;
  const pts: number[] = [], offs: number[] = [];
  let s = 0, k = 0;
  const nk = knots.length / 2;
  for (let i = 0; i < n; i++) {
    const x = p[i * 2], z = p[i * 2 + 1];
    if (i > 0) {
      const ax = p[i * 2 - 2], az = p[i * 2 - 1], L = Math.hypot(x - ax, z - az);
      // zlomy posunu uvnitř úseku (s, s + L)
      while (k < nk && knots[k * 2] <= s + 1e-6) k++;
      while (k < nk && knots[k * 2] < s + L - 1e-6) {
        const u = (knots[k * 2] - s) / L;
        pts.push(ax + (x - ax) * u, az + (z - az) * u);
        offs.push(knots[k * 2 + 1]);
        k++;
      }
      s += L;
    }
    pts.push(x, z);
    offs.push(railOffsetAt(knots, s));
  }
  return offsetPolyline(pts, offs);
}

/**
 * Souprava na koleji: `front` = poloha čela podél koleje (car.s), `length` = délka celé soupravy (u dvojice
 * krátkých tramvají oba vozy s mezerou). Vrací střed soupravy a směr tětivy čelo–konec, tedy obdélník, který
 * odpovídá skutečné soupravě (provoz aut a chodci počítají ± length / 2 od středu).
 */
export function consistPose(track: Polyline, front: number, length: number): { x: number; z: number; h: number } {
  const L = track.length;
  const [x, z, h] = track.sample(clamp(front - length / 2, 0, L));
  const [fx, fz] = track.sample(clamp(front, 0, L));
  const [bx, bz] = track.sample(clamp(front - length, 0, L));
  const ch = fx === bx && fz === bz ? h : Math.atan2(fx - bx, fz - bz);
  return { x, z, h: ch };
}

/** odstup sloupku zastávky od osy vozu vpravo (polovina šířky vozu ~1,25 m + nástupní hrana) */
export const STOP_SIDE = 2.7;

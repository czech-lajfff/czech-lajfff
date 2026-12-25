// Co soupeř kolem sebe vidí (#1144): auta, MHD, chodci a ostatní závodníci přepočtení do souřadnic dráhy. Čistá logika.
import { angleDiff } from '../core/util';
import type { RaceTrack } from './raceTrack';
import type { Obstacle } from './raceDriver';

export interface Body { x: number; z: number; h: number; v: number; length: number; width: number; /** chodec: soupeř se vyhýbá a brzdí, náraz se nepočítá */ person?: boolean }

/** dohled dopředu, dozadu a do stran (m); `cross` platí pro auta, která do dráhy teprve vjíždějí z boční ulice */
export const SIGHT = { ahead: 150, behind: 25, side: 14, cross: 50 } as const;

/** Překážky kolem polohy `s`; dlouhá vozidla (tramvaje) se rozdělí na díly po ose. */
export function obstaclesFor(tr: RaceTrack, s: number, x: number, z: number, bodies: Iterable<Body>, out: Obstacle[] = []): Obstacle[] {
  out.length = 0;
  let i = -1;
  for (const b of bodies) {
    i++;
    if ((b.x - x) ** 2 + (b.z - z) ** 2 > SIGHT.ahead ** 2) continue;
    const parts = Math.max(1, Math.ceil(b.length / 8)), len = b.length / parts;
    for (let k = 0; k < parts; k++) {
      const u = (k - (parts - 1) / 2) * len, px = b.x + Math.sin(b.h) * u, pz = b.z + Math.cos(b.h) * u;
      const p = tr.project(px, pz, s + (SIGHT.ahead - SIGHT.behind) / 2, (SIGHT.ahead + SIGHT.behind) / 2);
      // věc před koncem výhledu nebo za ním se promítne na jeho okraj, ne kolmo
      if (p.dist > SIGHT.cross || p.dist > Math.abs(p.lat) + 1) continue;
      const a = angleDiff(tr.h[tr.index(p.s)], b.h), cos = Math.cos(a), sin = Math.sin(a);
      if (p.dist > SIGHT.side && b.v * sin * p.lat <= 3 * Math.abs(p.lat)) continue;
      out.push({
        along: p.s - s, lat: p.lat, v: b.v * cos, latV: -b.v * sin,
        half: (len * Math.abs(cos) + b.width * Math.abs(sin)) / 2, halfW: (b.width * Math.abs(cos) + len * Math.abs(sin)) / 2, who: b.person ? -1 : i,
      });
    }
  }
  return out;
}

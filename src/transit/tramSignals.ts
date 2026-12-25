// Návěst sdílí fázi souběžného silničního směru (nejde o samostatná data pražských čoček).
import type { Polyline } from '../core/util';
import type { SignalStop } from '../roads/signals';

export function tramSignals(track: Polyline, stops: readonly SignalStop[]) {
  const size = 32, reach = 14;
  const grid = new Map<string, SignalStop[]>();
  for (const stop of stops) {
    const key = `${Math.floor(stop.x / size)},${Math.floor(stop.z / size)}`;
    const bucket = grid.get(key);
    if (bucket) bucket.push(stop); else grid.set(key, [stop]);
  }
  const hits: { s: number; d: number; stop: SignalStop }[] = [];
  for (let i = 1; i < track.cum.length; i++) {
    const j = 2 * i, x = track.pts[j-2], z = track.pts[j-1];
    const dx = track.pts[j]-x, dz = track.pts[j+1]-z, len = Math.hypot(dx,dz);
    if (!len) continue;
    const h = Math.atan2(dx,dz);
    for (let a = Math.floor((Math.min(x,x+dx)-reach)/size); a <= Math.floor((Math.max(x,x+dx)+reach)/size); a++) {
      for (let b = Math.floor((Math.min(z,z+dz)-reach)/size); b <= Math.floor((Math.max(z,z+dz)+reach)/size); b++) {
        for (const stop of grid.get(`${a},${b}`) ?? []) {
          if (Math.cos(h-stop.h) < 0.87) continue;
          const along = ((stop.x-x)*dx+(stop.z-z)*dz)/len;
          if (along < 0 || along > len) continue;
          const d = Math.abs((stop.x-x)*dz-(stop.z-z)*dx)/len;
          if (d <= reach) hits.push({s:track.cum[i-1]+along,d,stop});
        }
      }
    }
  }
  const out: typeof hits = [];
  for (const hit of hits.sort((a,b) => a.s-b.s)) {
    const last = out.at(-1);
    if (last && last.stop.ctrl === hit.stop.ctrl && hit.s-last.s < 45) {
      if (hit.d < last.d) out[out.length-1] = hit;
    } else out.push(hit);
  }
  return out;
}

export function switchArrow(before: number, after: number): string {
  const turn = Math.atan2(Math.sin(after-before), Math.cos(after-before));
  return Math.abs(turn) < 0.12 ? '↑' : turn > 0 ? '↖' : '↗';
}

/** Příčný vjezd zůstane volný, dokud konec soupravy neopustí uzel.
 * Projekce na směr je krátkodobý odhad (3 s), ne rezervace celé trasy. */
export function tramHasPriority(tram: {x:number; z:number; h:number; length:number; speed:number},
  x: number, z: number, approach: number): boolean {
  if (Math.abs(Math.sin(approach-tram.h)) < 0.4) return false;
  const dx = x-tram.x, dz = z-tram.z;
  const sin = Math.sin(tram.h), cos = Math.cos(tram.h);
  if (Math.abs(dx*cos-dz*sin) > 5) return false;
  const along = dx*sin+dz*cos;
  return along >= -tram.length/2-2 && along <= tram.length/2+2+3*tram.speed;
}

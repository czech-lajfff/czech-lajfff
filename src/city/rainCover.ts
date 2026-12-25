import { ringArea } from '../core/util';
import { FURN_KINDS } from '../data/worldCodec.mjs';
import { arcadeBays, type ArcadeSpan } from '../world/arcades';
import type { LoadedTile } from '../world/WorldStream';
import type { GameCtx } from '../core/ctx';
import type { Ped } from './Pedestrians';
import { STATE } from '../people/rig';
import { SIDEWALK_ROADS } from './pedLogic';
import { GridIndex } from './spatial';

type Point = { x: number; z: number };
type Kind = 'arcade' | 'shelter' | 'door';
type Spot = Point & { kind: Kind; valid: boolean; busy: number };
export interface CoverTrip { spot: Spot; from: Point; returning: boolean }
const shelter = FURN_KINDS.indexOf('shelter');
/** Jen krátká odbočka z chodníku, nikoli nová trasa přes ulici. */
const RANGE = 3.5;

/** Stejný obrys, rozteč otvorů a orientace střech jako při vykreslení a v kolizích. */
type CoverTile = { infos: readonly { rec: { p: ArrayLike<number> }; arcades?: readonly ArcadeSpan[] }[]; data: { furn?: ArrayLike<number> } };
export function coverPoints(t: CoverTile, add: (x: number, z: number, kind: Kind) => void): void {
  for (const b of t.infos) if (b.arcades?.length) {
    const p = b.rec.p, sign = Math.sign(ringArea(p));
    for (const a of b.arcades) {
      const i = a.edge * 2, j = (i + 2) % p.length;
      const dx = p[j] - p[i], dz = p[j+1] - p[i+1], l = Math.hypot(dx, dz);
      if (!l) continue;
      for (const c of arcadeBays(a.t1-a.t0).centers) {
        const s = a.t0 + c, d = a.depth * 0.45;
        add(p[i] + (dx*s - dz*sign*d)/l, p[i+1] + (dz*s + dx*sign*d)/l, 'arcade');
      }
    }
  }
  const f = t.data.furn;
  if (f) for (let i=0; i<f.length; i+=4) if (f[i+2] === shelter) {
    // Mezi lavičkou u zadní stěny a otevřenou stranou.
    add(f[i] + 0.32*Math.sin(f[i+3]), f[i+1] + 0.32*Math.cos(f[i+3]), 'shelter');
  }
}

/** Výběr ze sousedních buněk: až pro skutečného kandidáta kontrolovat dosažitelnost. */
export function coverNear(spots: readonly Spot[], p: Point, now: number, clear: (s: Point) => boolean): Spot | undefined {
  let best: Spot | undefined, limit = RANGE ** 2;
  for (const s of spots) {
    const d2 = (p.x-s.x)**2 + (p.z-s.z)**2;
    if (s.valid && s.busy <= now && d2 < limit && clear(s)) { best = s; limit = d2; }
  }
  return best;
}

/** Odbočka z chodníku nesmí zasáhnout pruh vlastní vozovky, ani na lomu ulice. */
export function outsideRoad(q: Point, pts: ArrayLike<number>, half: number): boolean {
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const x = pts[i], z = pts[i + 1], dx = pts[i + 2] - x, dz = pts[i + 3] - z;
    const t = Math.max(0, Math.min(1, ((q.x - x) * dx + (q.z - z) * dz) / (dx * dx + dz * dz || 1)));
    if ((q.x - x - t * dx) ** 2 + (q.z - z - t * dz) ** 2 < half ** 2) return false;
  }
  return true;
}

export class RainCover {
  private grid = new GridIndex<Spot>(8);
  private near: Spot[] = [];
  constructor(private ctx: GameCtx) {}

  connect(doors: readonly (Point & { tile: string })[], onDoorMoved: { push(moved: (from: Point | null, to: Point & { tile: string }) => void): unknown } = []): void {
    const load = (t: LoadedTile) => {
      const add = (x: number, z: number, kind: Kind) => this.grid.add(t.key, { x, z, kind, valid:true, busy:0 }, x, z);
      coverPoints(t, add);
      for (const d of doors) if (d.tile === t.key) add(d.x, d.z, 'door');
    };
    this.ctx.world.forEachTile(load);
    this.ctx.world.onTileLoaded.push(load);
    // vstup se po ověření přesouvá k nakresleným dveřím; přístřeší na starém bodu by bylo u holé zdi
    onDoorMoved.push((from, to) => {
      if (from) for (const s of this.grid.query(from.x, from.z, 0.5, [], false)) if (s.kind === 'door' && s.x === from.x && s.z === from.z) s.valid = false;
      this.grid.add(to.tile, { x: to.x, z: to.z, kind: 'door', valid: true, busy: 0 }, to.x, to.z);
    });
    this.ctx.world.onTileUnloaded.push(t => { for (const s of this.grid.removeChunk(t.key)) s.valid = false; });
  }

  /** posluchač stojí pod klenbou podloubí */
  arcadeAt(x: number, z: number): boolean {
    this.near.length = 0;
    for (const s of this.grid.query(x, z, 3, this.near, false))
      if (s.kind === 'arcade' && (s.x - x) ** 2 + (s.z - z) ** 2 < 9) return true;
    return false;
  }

  step(p: Ped, rain: number, now: number, dt: number): boolean {
    let trip = p.cover;
    if (!trip) {
      if (rain < 0.32 || p.umbrella || p.under || p.path.bridge || (p.coverCheck ?? 0) > now) return false;
      p.coverCheck = now + 0.9 + (p.seed % 64)/64;
      this.near.length = 0;
      const list = this.grid.query(p.x, p.z, RANGE, this.near, false);
      if (!list.length) return false;
      const { collision, terrain } = this.ctx;
      const s = coverNear(list, p, now, q => {
        const road = p.path.src.road;
        if (road && SIDEWALK_ROADS.has(road.t) && !outsideRoad(q, road.p, road.w / 2 + 0.3)) return false;
        if (terrain.isWater(q.x,q.z) || Math.abs(collision.standAt(q.x,q.z) - p.y) > 0.8) return false;
        // Tři rovnoběžné sondy hlídají prostor i pro ramena (pilíř či sklo).
        const dx=q.x-p.x, dz=q.z-p.z, l=Math.hypot(dx,dz) || 0.001;
        for (const k of [-0.28, 0, 0.28]) {
          const ox=k*dz/l, oz=-k*dx/l;
          if (collision.rayDistance(p.x+ox,p.z+oz,q.x+ox,q.z+oz,p.y+1) < l-0.01) return false;
        }
        return !collision.resolve(q.x,q.z,0.28,p.y).hit;
      });
      if (!s) return false;
      s.busy = now + 2;
      trip = p.cover = { spot:s, from:{x:p.x,z:p.z}, returning:false };
    }
    if (!trip.spot.valid || rain < 0.15) trip.returning = true;
    const goal = trip.returning ? trip.from : trip.spot;
    const dx=goal.x-p.x, dz=goal.z-p.z, d=Math.hypot(dx,dz);
    if (d > 0.005) {
      const v=Math.min(d/Math.max(0.001,dt), p.speed*1.25);
      p.vx=v*dx/d; p.vz=v*dz/d; p.x+=dt*p.vx; p.z+=dt*p.vz;
      p.y=this.ctx.collision.feetAt(p.x,p.z,p.y+0.8);
      p.h=Math.atan2(dx,dz); p.state=STATE.WALK;
    } else {
      p.vx=p.vz=0; p.state=STATE.STAND;
      if (trip.returning) { p.cover=undefined; return false; }
    }
    return true;
  }
}

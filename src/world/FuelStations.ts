import type { GameCtx } from '../core/ctx';
import { footSegs, type MergeMesh, type MergeSource, type StreetFurniture } from '../city/StreetFurniture';
import type { StreetLamps } from '../city/StreetLamps';
import { FUEL_POST, FUEL_PUMP } from '../data/fuelDims.mjs';
import type { FuelStationRec } from '../data/fuelStations';
import { tileKey } from '../data/worldCodec.mjs';
import { fuelStationModel } from './fuelStationModel';
import type { Seg } from './Collision';
import type { LightSource } from './lampLight';

const DRAW_M = 145;
const PUMP_HEIGHT = 1.53;

/** Stanice mají společný materiál, osvětlení i geometrii s městským mobiliářem. */
export class FuelStations implements MergeSource {
  dirty = true;
  private active = new Map<string, { rec: FuelStationRec; mesh: MergeMesh }[]>();
  readonly stats = { drawn: 0, tris: 0 };

  constructor(ctx: GameCtx, furniture: StreetFurniture, lamps: StreetLamps) {
    const byTile = new Map<string, FuelStationRec[]>(), size = ctx.world.manifest.tileSize;
    for (const r of ctx.world.manifest.fuelStations ?? []) {
      const key = tileKey(Math.floor(r.x / size), Math.floor(r.z / size));
      const list = byTile.get(key);
      if (list) list.push(r); else byTile.set(key, [r]);
    }
    if (!byTile.size) return;
    const ground = (x: number, z: number) => ctx.terrain.heightAt(x, z);
    ctx.world.onTileLoaded.push(({ key }) => {
      const list = byTile.get(key);
      if (!list) return;
      const segs: Seg[] = [], lights: { y: number; light: LightSource }[] = [];
      const meshes = list.map((rec) => {
        let soffit = -Infinity;
        for (let i = 0; i < rec.p.length; i += 2) soffit = Math.max(soffit, ground(rec.p[i], rec.p[i + 1]));
        soffit += rec.clearance;
        for (const { x, z, kind } of rec.solids) {
          const y = ground(x, z), post = kind === 'post';
          segs.push(...footSegs(x, z, rec.yaw, ...(post ? FUEL_POST : FUEL_PUMP), y - 0.3, post ? soffit : y + PUMP_HEIGHT));
          if (!post) lights.push({ y, light: { x, z, h: soffit - y, power: 1.2, color: [0.92, 0.96, 1], fan: null } });
        }
        return { rec, mesh: fuelStationModel(rec, soffit, ground) };
      });
      this.active.set(key, meshes);
      ctx.collision.addSegs(`fuel:${key}`, segs);
      lamps.addMapLights(`fuel:${key}`, lights);
      this.dirty = true;
    });
    ctx.world.onTileUnloaded.push(({ key }) => {
      if (!this.active.delete(key)) return;
      ctx.collision.removeTile(`fuel:${key}`);
      lamps.removeMapLights(`fuel:${key}`);
      this.dirty = true;
    });
    furniture.addSource(this);
  }

  collect(cx: number, cz: number, margin: number, add: (m: MergeMesh, x: number, y: number, z: number, h: number) => void): void {
    this.stats.drawn = this.stats.tris = 0;
    for (const models of this.active.values()) for (const { rec, mesh } of models) {
      if ((rec.x - cx) ** 2 + (rec.z - cz) ** 2 > (DRAW_M + margin) ** 2) continue;
      add(mesh, rec.x, 0, rec.z, 0);
      this.stats.drawn++;
      this.stats.tris += mesh.verts / 3;
    }
  }
}

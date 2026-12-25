// Sportovní vybavení používá stejnou dávku i stejný dosah jako uliční mobiliář.
import type { GameCtx } from '../core/ctx';
import { tileOf } from '../data/worldCodec.mjs';
import type { PitchRec } from '../data/types';
import { hasPublicBasketballAccess } from '../data/basketballCourts';
import type { LoadedTile } from '../world/WorldStream';
import type { Seg } from '../world/Collision';
import { pitchEquipment } from '../world/pitchLayout';
import { FURN_DRAW_M, footSegs, type MergeSource, type MergeMesh } from './StreetFurniture';
import { GOAL_DEPTH, POST_HALF, goalModel, hoopModel, netModel } from './pitchModels';
import { BASKETBALL_RIM_HEIGHT } from '../sports/basketballRules';

interface Item { x: number; y: number; z: number; h: number; model: MergeMesh }

export interface BasketballCourtSource {
  readonly key: string;
  readonly tile: string;
  readonly id: number;
  readonly pitch: PitchRec;
  readonly hoops: readonly {
    readonly x: number; readonly y: number; readonly z: number; readonly heading: number; readonly reach: number;
    readonly side: -1 | 1; readonly rimX: number; readonly rimY: number; readonly rimZ: number; readonly localZ: number;
  }[];
}

export class PitchFurniture implements MergeSource {
  dirty = false;
  /** Stejné kotvy a výšky jako viditelné koše; zápas je spotřebitel hřiště, nikoli druhý import dat. */
  readonly basketballCourts = new Map<string, BasketballCourtSource[]>();
  private tiles = new Map<string, Item[]>();

  constructor(private ctx: GameCtx) {
    ctx.world.onTileLoaded.push((t) => this.addTile(t));
    ctx.world.onTileUnloaded.push((t) => {
      const had = this.tiles.delete(t.key), hadCourts = this.basketballCourts.delete(t.key);
      if (!had && !hadCourts) return;
      this.ctx.collision.removeTile(`pitch:${t.key}`);
      this.dirty = true;
    });
    ctx.world.forEachTile((t) => this.addTile(t));
  }

  private addTile(t: LoadedTile): void {
    const items: Item[] = [], segs: Seg[] = [];
    const basketball: BasketballCourtSource[] = [];
    const heightAt = (x: number, z: number) => this.ctx.terrain.heightAt(x, z);
    for (const a of t.data.areas) {
      const p = a.pitch;
      if (!p) continue;
      // Střed vlastní celou výbavu. Čáry se naopak malují i ze sousední části dlaždice.
      const [tx, tz] = tileOf(p.x, p.z);
      if (tx !== t.data.tx || tz !== t.data.tz) continue;
      const equipment = pitchEquipment(p);
      if (p.sport === 'basketball' && hasPublicBasketballAccess(a.id)) {
        const hoops = equipment.flatMap((e) => {
          if (e.kind !== 'hoop') return [];
          const y = heightAt(e.x, e.z), rimX = e.x + Math.sin(e.h) * e.reach, rimZ = e.z + Math.cos(e.h) * e.reach;
          const side: -1 | 1 = Math.cos(e.h - p.h) >= 0 ? -1 : 1;
          return [{ x: e.x, y, z: e.z, heading: e.h, reach: e.reach, side, rimX, rimY: y + BASKETBALL_RIM_HEIGHT,
            rimZ, localZ: side * (p.length / 2 - 1.575 * p.length / 28) }];
        });
        if (hoops.length === 2) basketball.push({
          key: `${a.id}-${Math.round(p.x * 10)}-${Math.round(p.z * 10)}`, tile: t.key, id: a.id, pitch: p, hoops,
        });
      }
      for (const e of equipment) {
        const { x, z, h } = e;
        let y = heightAt(x, z), model: MergeMesh;
        if (e.kind === 'net') {
          const dx = Math.cos(h) * e.width / 2, dz = -Math.sin(h) * e.width / 2;
          const left = heightAt(x - dx, z - dz), right = heightAt(x + dx, z + dz);
          y = (left + right) / 2;
          model = netModel(e.width, e.height, e.depth, right - left, e.sag);
          segs.push(...footSegs(x - dx, z - dz, h, POST_HALF, POST_HALF, left - 0.3, left + e.height),
            ...footSegs(x + dx, z + dz, h, POST_HALF, POST_HALF, right - 0.3, right + e.height));
        } else if (e.kind === 'goal') {
          model = goalModel(e.width, e.height);
          const d = GOAL_DEPTH / 2;
          // Vchod branky zůstává volný: stěna přes celou šířku by míči nedovolila skončit v síti.
          segs.push(...footSegs(x - Math.sin(h) * d, z - Math.cos(h) * d, h,
            e.width / 2 + 0.1, d + 0.05, y - 0.3, y + e.height + 0.1).filter((_, side) => side !== 2));
        } else {
          model = hoopModel(e.reach);
          segs.push(...footSegs(x, z, h, 0.075, 0.075, y - 0.3, y + 3.5));
        }
        items.push({ x, y, z, h, model });
      }
    }
    if (items.length) this.tiles.set(t.key, items);
    if (basketball.length) this.basketballCourts.set(t.key, basketball);
    if (!items.length) return;
    this.ctx.collision.addSegs(`pitch:${t.key}`, segs);
    this.dirty = true;
  }

  collect(cx: number, cz: number, margin: number, add: (m: MergeMesh, x: number, y: number, z: number, h: number) => void): void {
    const range2 = (FURN_DRAW_M + margin) ** 2;
    for (const items of this.tiles.values()) for (const { x, y, z, h, model } of items) {
      if ((x - cx) ** 2 + (z - cz) ** 2 <= range2) add(model, x, y, z, h);
    }
  }
}

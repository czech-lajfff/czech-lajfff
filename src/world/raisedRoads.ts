// Plochy silnic a chodníků, které leží výš než terén: hrubá mřížka se pod nimi láme (stráň, nábřežní zeď) a pás silnice zlom
// přemostí. `Collision.groundAt` podle nich vrací stejnou výšku, jakou je vidět. Vybírá je worker silnic (raisedFaces.ts).
import type { RoadGeo } from '../roads/roadGeometry';
import { indexedRoofHeight, type RoofGrid } from './roofIndex';

/** nápověda výšky musí být nejvýš o tolik pod plochou, jinak je tazatel pod ní (m) */
export const REACH = 1.2;
export const RAISED_GRID: RoofGrid = { cell: 4, minX: -25000, minZ: -25000, nx: 12501 };
const GRID = RAISED_GRID;

export interface RaisedFaces { /** trojúhelníky [x, y, z] × 3, výška bez odstupu pásu */ faces: Float32Array; /** od kterého čísla ve `faces` jsou koruny opěrných zídek (jsou poslední) */ crowns?: number; /** buňka, počet, začátky trojúhelníků… */ index: Int32Array }

/** plochy dlaždice ze zprávy workeru */
export const raisedOf = (roads?: readonly (RoadGeo | null)[] | null): RaisedFaces | undefined => roads?.find((g) => g?.raised)?.raised;

/** opěrné zídky ulic dlaždice (roads/bankWall.ts) */
export const banksOf = (roads?: readonly (RoadGeo | null)[] | null): Float32Array | undefined => roads?.find((g) => g?.banks)?.banks;

interface Chunk { key: string; faces: Float32Array; crowns: number; index: Int32Array; start: number; end: number }

/** plochy načtených dlaždic v mřížce 4 m; dotaz nic nealokuje */
export class RaisedRoads {
  private readonly cells = new Map<number, Chunk[]>();
  private readonly tiles = new Map<string, Int32Array>();

  add(key: string, { faces, index, crowns = faces.length }: RaisedFaces): void {
    this.remove(key);
    this.tiles.set(key, index);
    for (let at = 0; at + 1 < index.length;) {
      const cell = index[at++], end = at + 1 + index[at], start = ++at, list = this.cells.get(cell), chunk = { key, faces, crowns, index, start, end };
      at = end;
      if (list) list.push(chunk); else this.cells.set(cell, [chunk]);
    }
  }

  remove(key: string): boolean {
    const index = this.tiles.get(key);
    if (!index) return false;
    this.tiles.delete(key);
    for (let at = 0; at + 1 < index.length; at += 2 + index[at + 1]) {
      const rest = this.cells.get(index[at])?.filter((c) => c.key !== key);
      if (rest?.length) this.cells.set(index[at], rest); else this.cells.delete(index[at]);
    }
    return true;
  }

  /** nejvyšší plocha v bodě, na kterou tazatel ve výšce `hint` dosáhne; −∞ = žádná. `crowns` = i koruny opěrných zídek */
  at(x: number, z: number, hint = Infinity, crowns = true): number {
    const list = this.cells.get(Math.floor((z - GRID.minZ) / GRID.cell) * GRID.nx + Math.floor((x - GRID.minX) / GRID.cell));
    let best = -Infinity;
    if (list) for (let i = 0; i < list.length; i++) {
      const c = list[i];
      for (let j = c.start; j < c.end; j++) {
        if (!crowns && c.index[j] >= c.crowns) continue;
        const y = indexedRoofHeight(c.faces, c.index[j], x, z);
        if (y !== undefined && y > best && y <= hint + REACH) best = y;
      }
    }
    return best;
  }
}

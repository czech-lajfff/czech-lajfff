// Mobiliář dlaždice mimo průjezd tramvají, spočítaný ve workeru světa. Místo přístřešku u kraje dlaždice závisí i na kolejích
// sousedů, proto si je umístění načte samo a výsledek nezávisí na tom, v jakém pořadí se město načítá.
import type { RailRec, TileData } from '../data/types';
import { TramClearance, tramTileKeys } from '../transit/tramClearance';
import { alignContainers, clearCycleways, clearFurniture, clearRailway, dropWetShelters, furnitureRailKeys, levelFurniture, separateBenches, type Ground } from './furnitureFoot';
import { squareFurniture } from './squareFurniture';

export class FurniturePlacer {
  private readonly tram: TramClearance;
  /** dlaždice s linkou tramvaje: jen jejich koleje platí i pro sousedy (vlečky a vozovny ne, nestálo by to za stahování) */
  private readonly served: Set<string>;
  private readonly reads = new Map<string, Promise<void>>();

  /** `rails` přečte koleje dlaždice, `has` = dlaždice existuje, `ground` = terén pro kusy, které musí stát rovně */
  constructor(shapes: readonly ArrayLike<number>[], private readonly size: number, private readonly has: (key: string) => boolean,
    private readonly rails: (key: string) => Promise<readonly RailRec[]>, private readonly ground?: Ground) {
    this.tram = new TramClearance(shapes, size);
    this.served = new Set(tramTileKeys(shapes, size));
  }

  /** přečtené sousední dlaždice (testy) */
  get readCount(): number { return this.reads.size; }

  async place(t: TileData): Promise<Float32Array | undefined> {
    const furn = clearRailway(clearCycleways(separateBenches(squareFurniture(t)), t.roads), t.rails);
    if (!furn) return furn;
    const wanted = furnitureRailKeys(furn, t.tx, t.tz, this.size).filter((key) => this.served.has(key) && this.has(key));
    await Promise.all(wanted.map((key) => this.read(key)));
    const own = `${t.tx},${t.tz}`;
    this.tram.addTile(own, t.rails);
    const clear = clearFurniture({ furn, roads: t.roads, buildings: t.buildings }, this.tram);
    const rest = { roads: t.roads, buildings: t.buildings }, { ground, tram } = this;
    const out = ground ? dropWetShelters(levelFurniture({ furn: alignContainers({ furn: clear, ...rest }, tram, ground.water), ...rest }, tram, ground), ground.water) : clear;
    // koleje, které soused nečeká, po sobě uklidit: jinak by zase rozhodovalo pořadí
    if (!this.reads.has(own)) this.tram.removeTile(own);
    return out;
  }

  private read(key: string): Promise<void> {
    let read = this.reads.get(key);
    if (!read) {
      // nepovedené čtení se u další dlaždice zkusí znovu
      read = this.rails(key).then((rails) => this.tram.addTile(key, rails), () => { this.reads.delete(key); });
      this.reads.set(key, read);
    }
    return read;
  }
}

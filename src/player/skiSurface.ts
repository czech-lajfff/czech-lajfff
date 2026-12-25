import * as THREE from 'three';
import type { RoadGeo } from '../roads/roadGeometry';
import type { Terrain } from '../world/Terrain';
import type { LoadedTile, WorldStream } from '../world/WorldStream';

/** strana buňky mřížky trojúhelníků (m) */
const CELL = 4;
/** Výš nad terénem už není povrch pro lyže: zábradlí, mostky a svislé hrany. */
const MAX_LIFT = 0.35;
const cellKey = (ix: number, iz: number): number => (ix + 50000) * 100000 + iz + 50000;

/**
 * Výška kresleného povrchu cest v jedné dlaždici. Pásy se přizpůsobují terénu (`conformToTerrain`) a místy leží o několik centimetrů
 * výš než jejich základní výška, proto se čte přímo z trojúhelníků, které jsou vidět.
 */
export class SkiSurface {
  private readonly cells = new Map<number, number[]>();
  private readonly tri: number[] = [];

  constructor(geos: readonly (Pick<RoadGeo, 'position' | 'index'> | null)[]) {
    for (const g of geos) if (g) this.add(g.position, g.index);
  }

  private add(p: Float32Array, index: Uint32Array): void {
    for (let i = 0; i < index.length; i += 3) {
      const a = index[i] * 3, b = index[i + 1] * 3, c = index[i + 2] * 3;
      const ax = p[a], az = p[a + 2], bx = p[b], bz = p[b + 2], cx = p[c], cz = p[c + 2];
      if (Math.abs((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) < 1e-6) continue; // svislá stěna
      const at = this.tri.push(ax, p[a + 1], az, bx, p[b + 1], bz, cx, p[c + 1], cz) - 9;
      const x1 = Math.floor(Math.max(ax, bx, cx) / CELL), z1 = Math.floor(Math.max(az, bz, cz) / CELL);
      for (let ix = Math.floor(Math.min(ax, bx, cx) / CELL); ix <= x1; ix++) for (let iz = Math.floor(Math.min(az, bz, cz) / CELL); iz <= z1; iz++) {
        const key = cellKey(ix, iz), list = this.cells.get(key);
        if (list) list.push(at); else this.cells.set(key, [at]);
      }
    }
  }

  /** nejvyšší povrch cesty v bodě, bez cesty výška terénu */
  heightAt(x: number, z: number, ground: number): number {
    let top = ground;
    const t = this.tri;
    for (const i of this.cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) {
      const ax = t[i], ay = t[i + 1], az = t[i + 2], ux = t[i + 3] - ax, uz = t[i + 5] - az, vx = t[i + 6] - ax, vz = t[i + 8] - az;
      const det = ux * vz - uz * vx, b = ((x - ax) * vz - (z - az) * vx) / det, c = (ux * (z - az) - uz * (x - ax)) / det;
      if (b < -1e-6 || c < -1e-6 || b + c > 1 + 1e-6) continue;
      const y = ay + b * (t[i + 4] - ay) + c * (t[i + 7] - ay);
      if (y > top && y < ground + MAX_LIFT) top = y;
    }
    return top;
  }
}

/**
 * Výška kresleného povrchu pod lyžemi: cesta, jinak terén. Základem jsou trojúhelníky terénu jako u silničních pásů; plynulá výška
 * `terrain.heightAt` se od nich mezi vzorky liší i o víc než 10 cm a lyže by visely nad sněhem.
 */
export class SkiGround {
  private readonly surfaces = new Map<string, SkiSurface>();
  private roads: THREE.Object3D | null = null;

  constructor(private readonly scene: THREE.Scene, private readonly terrain: Pick<Terrain, 'drawnHeightAt'>,
    private readonly world: Pick<WorldStream, 'tilesNear' | 'onTileRoads' | 'onTileUnloaded'>) {
    const forget = (tile: LoadedTile): void => { this.surfaces.delete(tile.key); };
    world.onTileUnloaded.push(forget);
    world.onTileRoads.push(forget);
  }

  surfaceAt(x: number, z: number): number {
    const ground = this.terrain.drawnHeightAt(x, z);
    let y = ground;
    for (const tile of this.world.tilesNear(x, z, 0.5)) y = Math.max(y, this.surfaceOf(tile).heightAt(x, z, ground));
    return y;
  }

  /** Trojúhelníky z vykreslených meshů: `tile.render` se po vložení dlaždice uvolní. */
  private surfaceOf(tile: LoadedTile): SkiSurface {
    let surface = this.surfaces.get(tile.key);
    if (surface) return surface;
    this.roads ??= this.scene.getObjectByName('roads') ?? null;
    const name = `roads:${tile.key}`, geos: { position: Float32Array; index: Uint32Array }[] = [];
    for (const o of this.roads?.children ?? []) {
      if (o.name !== name || !(o instanceof THREE.Mesh)) continue;
      const g = o.geometry as THREE.BufferGeometry;
      geos.push({ position: g.attributes.position.array as Float32Array, index: g.index!.array as Uint32Array });
    }
    surface = new SkiSurface(geos);
    if (geos.length) this.surfaces.set(tile.key, surface); // bez meshů se zkusí příště znovu
    return surface;
  }
}

import type { ContactShade } from '../vehicles/contactShade';
import type { FurnKind } from './furnitureModels';

/** Skvrny pod mobiliářem a lampami, do týchž tabulek jako pod lidmi (`people/feetShade.ts`): žádné volání ani geometrie. */

/** dál od kamery (m) skvrna není; posledních 8 m mizí */
export const FURN_SHADE_REACH = 28;
/** o kolik se smí kamera posunout (m), než se místa vyberou znovu; jinak jednou za `REFRESH` snímků (dorazí dlaždice) */
const MOVE = 4, REFRESH = 60;
/** nejdál od středu kusu leží jeho skvrna (krajní nádoba kontejnerů) */
const SIDE_REACH = 1.6;

/** [posun do stran (x modelu), poloměr, plnost] */
type Spot = readonly [number, number, number];
const SPOTS: Partial<Record<FurnKind, readonly Spot[]>> = {
  bench: [[-0.55, 0.55, 0.85], [0.55, 0.55, 0.85]],
  parasol: [[0, 0.9, 0.7]],
  bollard: [[0, 0.35, 0.9]],
  recycling: [[-1.53, 0.7, 0.9], [-0.51, 0.7, 0.9], [0.51, 0.7, 0.9], [1.53, 0.7, 0.9]],
};
export const LAMP_SPOT = 0.5;

interface Places {
  forEachNear(x: number, z: number, r: number, cb: (kind: FurnKind, x: number, z: number, h: number, y: number) => void): void;
}
interface Lamps { forEachNear(x: number, z: number, r: number, cb: (x: number, y: number, z: number) => void): void }

export class FurnitureShade {
  /** x, y, z, poloměr, plnost */
  private spots: [number, number, number, number, number][] = [];
  private x = Infinity;
  private z = Infinity;
  private age = 0;

  constructor(private readonly furniture: Places, private readonly lamps: Lamps) {}

  add(shade: ContactShade, cam: { x: number; y: number; z: number }): void {
    if (!shade.feetEnabled) return;
    if (++this.age >= REFRESH || Math.hypot(cam.x - this.x, cam.z - this.z) > MOVE) this.collect(cam);
    for (const [x, y, z, radius, solid] of this.spots) {
      const d = Math.hypot(x - cam.x, y - cam.y, z - cam.z);
      shade.addFeet(x, y, z, radius, solid * Math.min(1, Math.max(0, (FURN_SHADE_REACH - d) / 8)));
    }
  }

  private collect(cam: { x: number; z: number }): void {
    this.x = cam.x; this.z = cam.z; this.age = 0; this.spots = [];
    // s rezervou na posun kamery do dalšího výběru, aby skvrna na hranici dosahu nenaskočila skokem
    const reach = FURN_SHADE_REACH + MOVE;
    this.furniture.forEachNear(cam.x, cam.z, reach + SIDE_REACH, (kind, x, z, h, y) => {
      for (const [side, radius, solid] of SPOTS[kind] ?? []) this.spots.push([x + side * Math.cos(h), y, z - side * Math.sin(h), radius, solid]);
    });
    this.lamps.forEachNear(cam.x, cam.z, reach, (x, y, z) => this.spots.push([x, y, z, LAMP_SPOT, 0.85]));
    // tabulka skvrn má omezenou velikost, přednost mají nejbližší
    this.spots.sort((a, b) => Math.hypot(a[0] - cam.x, a[2] - cam.z) - Math.hypot(b[0] - cam.x, b[2] - cam.z));
  }
}

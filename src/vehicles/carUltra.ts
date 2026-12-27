// Přihláška podrobných aut k úrovni Ultra (docs/ULTRA.md). Mimo Ultra je `ultraCars()` null a nic se nenačte.
import { PLANE_KEY, PLANE_UP } from './ultra/planeCabin';
import { Color, type Camera, type Scene, type WebGLRenderer } from 'three';
import { ultraMode } from '../render/ultraMode';
import { parkedCarHash } from '../data/parkedCarHash.mjs';
import type { UltraCars, UltraCarSource } from './ultra/UltraCars';
import type { WorkCab } from './ultra/workCabs';
import { WorkCabLoader } from './workCabLoader';
import { BOAT_KEY } from './ultra/boatHelm';
import { OPEN_TENDER } from './carSpecs';

let cars: UltraCars | null = null, ready = false;
/** dál od kamery (m) kreslí auta běžné dávky i v Ultra */
export const ULTRA_REACH = 110;
/** tolik míst v dávce nechají stojící auta jedoucím: v hustě zaparkované čtvrti by jinak provoz zůstal u běžných tvarů */
export const MOVING_RESERVE = 128;

/** dávka aut Ultra, až je přeložená a zapnutá */
export const ultraCars = (): UltraCars | null => (ready ? cars : null);

interface Host { scene: Scene; renderer: WebGLRenderer; camera: Camera; view?: { ready: Promise<void> } }
let game: Host | null = null;
/** kabiny pracovních vozů: staví se až po nastoupení */
export const workCabs = new WorkCabLoader<WorkCab, Extra>((key) => loadExtra(key, 1), ({ cars }) => cars.dispose());
/** motorové čluny: staví se, až když je některý poblízku */
export const boatShells = new WorkCabLoader<typeof BOAT_KEY, Extra>((key) => loadExtra(key, BOATS_MAX), ({ cars }) => cars.dispose());
/** letadlo ve dvou podobách, s vysunutým a zataženým podvozkem */
export const planeShells = new WorkCabLoader<typeof PLANE_KEY, Extra>(() => loadExtra(PLANE_KEY, PLANES_MAX, [PLANE_KEY, PLANE_UP]), ({ cars }) => cars.dispose());
export const PLANE_REACH = { load: 350, far: 500 };
const PLANES_MAX = 4;
/** člun se začne stavět v této vzdálenosti od kamery a dál než `far` ho kreslí jednoduchý model (m) */
export const BOAT_REACH = { load: 200, far: 260 };
const BOATS_MAX = 8;

/** cisterna u zásahu: staví se, až když některou mise otevře */
export const openTenders = new WorkCabLoader<typeof OPEN_TENDER, Extra>((key) => loadExtra(key, 2), ({ cars }) => cars.dispose());

interface Extra { cars: UltraCars; source: UltraCarSource }
async function loadExtra(key: string, capacity: number, bodies: readonly string[] = [key]): Promise<Extra> {
  const m = await import('./ultra/UltraCars'), cars = await m.UltraCars.build(await m.buildShells(bodies), key, undefined, capacity);
  await cars.show(game!.renderer, game!.camera, game!.scene);
  game!.scene.add(cars.group);
  return { cars, source: cars.source() };
}
/** místo laku: vůz po požáru. Záporná červená je značka pro shader (carMaterials.ts), skla se k němu nekreslí. */
export const BURNT_PAINT: Readonly<Color> = new Color().setRGB(-1, 0, 0);

/** zapojí auta Ultra do scény; volá se jednou při startu hry */
export function registerUltraCars(host: Host): void {
  game = host;
  ultraMode.register({
    name: 'auta', part: 'cars',
    load: async () => { const m = await import('./ultra/UltraCars'); return m.UltraCars.build(await m.buildShells()); },
    apply: (c) => {
      cars = c;
      // Běžná auta se kreslí, dokud nejsou shadery přeložené. Překládají se až po zapnutí mapy odlesků, ta mění jejich program.
      return c.show(host.renderer, host.camera, host.scene, host.view?.ready).then((shown) => {
        if (!shown) return;
        host.scene.add(c.group);
        ready = true;
      });
    },
    remove: (c) => { cars = null; ready = false; host.scene.remove(c.group); c.hide(); workCabs.clear(); boatShells.clear(); planeShells.clear(); openTenders.clear(); },
    unload: (c) => c.dispose(),
  });
}

/** laky v poměru, jaký mají auta na českých silnicích: převažuje bílá, šedá, černá a stříbrná */
const PAINTS: readonly (readonly [number, string])[] = [
  [0.2, '#dfe1e0'], [0.09, '#5d6367'], [0.09, '#7b8184'], [0.12, '#0d0e10'], [0.06, '#191c20'], [0.13, '#a9aeb1'],
  [0.05, '#14284a'], [0.05, '#1f4f86'], [0.03, '#5b7f9b'], [0.07, '#8e1518'], [0.02, '#5a1018'], [0.025, '#23382c'],
  [0.02, '#4b3a2e'], [0.02, '#b5a68c'], [0.01, '#b4501a'], [0.015, '#c9a21c'],
];
/** lak auta na místě (x, z); stejné místo má vždy stejný */
export function realisticPaint(x: number, z: number): string {
  let r = parkedCarHash(Math.round(z * 10) + 7919, Math.round(x * 10) - 104729);
  for (const [share, color] of PAINTS) if ((r -= share) < 0) return color;
  return PAINTS[0][1];
}

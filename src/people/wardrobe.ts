// Výměna oblečení, když se počasí změní za života postavy. Kdo je mimo záběr, převlékne se hned; kdo je vidět, až z něj zmizí.
// Skok v čase (jiné datum, spánek) mění celou scénu naráz, proto se po něm převléknou všichni.
import * as THREE from 'three';
import { WET } from './wear';
import { deepWinter, dressTemp, type DressWeather } from './generator';

/** o kolik °C se musí změnit pocitová teplota, aby se člověk převlékl: běžné kolísání během hodiny nic nemění */
export const REDRESS_DT = 4;
// déšť a hluboká zima posouvají hodnotu dál než jakýkoli rozdíl teplot, aby je oteplení nevyrušilo
const DEEP_WINTER = -300, RAIN_STEP = 100;
/** začátek a konec deště je důvod k převlečení i za stejné teploty (bunda, kapuce) */
const rainStep = (w: DressWeather): number => ((w.rain ?? 0) > WET ? RAIN_STEP : 0);
/** pocitová teplota, podle které se člověk oblékl; v prosinci a při sněhu jsou všichni stejně zimní, ať mrzne, nebo taje */
export const wornFor = (w: DressWeather): number => (deepWinter(w) ? DEEP_WINTER : dressTemp(w, false)) - rainStep(w);
export const needsRedress = (worn: number, w: DressWeather): boolean => Math.abs(wornFor(w) - worn) >= REDRESS_DT;

const frustum = new THREE.Frustum(), matrix = new THREE.Matrix4(), body = new THREE.Sphere();
/** test, že postava u bodu není v záběru kamery (s rezervou na stín a krok); bez kamery ji nikdo nevidí */
export function outOfView(camera: THREE.Camera | null, radius = 2.5): (x: number, y: number, z: number) => boolean {
  if (!camera) return () => true;
  camera.updateMatrixWorld();
  frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  return (x, y, z) => { body.radius = radius; body.center.set(x, y + 1, z); return !frustum.intersectsSphere(body); };
}

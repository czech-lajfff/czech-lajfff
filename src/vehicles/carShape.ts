// Tvar a zastínění běžných aut na střední a vysoké (#1778): tmavší spodek karoserie zapečený do barev vrcholů a
// vyhlazené normály na oblých hranách. Žádný shader, textura ani trojúhelník navíc; nízká a Ultra mají geometrii beze
// změny. Úroveň sem hlásí `Game.applySettings`, dávky aut si ji přečtou v dalším snímku.
import * as THREE from 'three';
import type { CarSpec } from './carSpecs';

let wanted = false, on = false;

/** upravený tvar se kreslí: úroveň ho chce a jeho geometrie jsou připravené (`prepareCarShape` v carBatch.ts) */
export const carShaped = (): boolean => on;
export const carShapeWanted = (): boolean => wanted;
export function setCarShaped(value: boolean): void { wanted = value; if (!value) on = false; }
export function showCarShape(): void { on = wanted; }

/** nejtmavší násobek barvy u prahu a na plochách mířících dolů */
export const CAR_SHADE = { sill: 0.4, under: 0.45 } as const;
/** hrany do tohoto úhlu se vyhladí; ostřejší (čelo, boky kufru) zůstanou */
const CREASE = Math.cos((35 * Math.PI) / 180);
/** sklo upraveného tvaru: krytí zvenku (zevnitř zůstává průhledné) a zesvětlení k horní hraně */
export const CAR_GLASS = { plain: 0.3, outside: 0.55, sheen: 1.6 } as const;

/** Přechod na skle: nahoře světlejší jako odraz oblohy. Znaménko červené (příznak skla) zůstává. */
export function shadeGlass(geo: THREE.BufferGeometry, spec: Pick<CarSpec, 'shape'>): THREE.BufferGeometry {
  const pos = geo.getAttribute('position'), col = geo.getAttribute('color');
  const { belt, roof } = spec.shape;
  for (let i = 0; i < pos.count; i++) {
    const f = THREE.MathUtils.lerp(1, 1 + CAR_GLASS.sheen, THREE.MathUtils.smoothstep(pos.getY(i), (belt + roof) / 2, roof));
    col.setXYZ(i, col.getX(i) * f, col.getY(i) * f, col.getZ(i) * f);
  }
  return geo;
}

/**
 * Upraví geometrii na místě. Kola (aWheel), skla (záporná červená) a světla (aLamp) nechá být: kolo se točí a sklo ani
 * světlo tmavnout nesmí.
 */
export function shadeCar(geo: THREE.BufferGeometry, spec: Pick<CarSpec, 'shape'>): THREE.BufferGeometry {
  const pos = geo.getAttribute('position'), nor = geo.getAttribute('normal'), col = geo.getAttribute('color');
  const wheel = geo.getAttribute('aWheel'), lamp = geo.getAttribute('aLamp');
  const body = (i: number): boolean => col.getX(i) >= 0 && !(wheel && wheel.getY(i) > 0) && !(lamp && lamp.getX(i) > 0);

  // vrcholy téže polohy a barvy: každý dostane průměr normál sousedních ploch, které s ním svírají malý úhel
  const groups = new Map<string, number[]>();
  for (let i = 0; i < pos.count; i++) if (body(i)) {
    const key = [pos.getX(i), pos.getY(i), pos.getZ(i), col.getX(i), col.getY(i), col.getZ(i)].map((v) => Math.round(v * 1000)).join();
    const list = groups.get(key);
    if (list) list.push(i); else groups.set(key, [i]);
  }
  const flat = new Float32Array(nor.count * 3);
  for (let k = 0; k < flat.length; k++) flat[k] = nor.getComponent((k / 3) | 0, k % 3);
  const n = new THREE.Vector3(), m = new THREE.Vector3(), sum = new THREE.Vector3();
  for (const list of groups.values()) if (list.length > 1) for (const i of list) {
    n.fromArray(flat, i * 3);
    sum.set(0, 0, 0);
    for (const j of list) if (m.fromArray(flat, j * 3).dot(n) > CREASE) sum.add(m);
    sum.normalize();
    nor.setXYZ(i, sum.x, sum.y, sum.z);
  }

  const { sill, belt } = spec.shape;
  for (let i = 0; i < pos.count; i++) if (body(i)) {
    const up = THREE.MathUtils.smoothstep(pos.getY(i), sill, belt);
    const f = Math.min(THREE.MathUtils.lerp(CAR_SHADE.sill, 1, up), flat[i * 3 + 1] < -0.5 ? CAR_SHADE.under : 1);
    col.setXYZ(i, col.getX(i) * f, col.getY(i) * f, col.getZ(i) * f);
  }
  return geo;
}

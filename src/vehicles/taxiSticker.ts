// Evidenční nálepka vozidla taxislužby (#198): žlutý kruh 90 mm vpravo dole na čelním skle podle § 11 a přílohy
// vyhlášky 478/2000 Sb. Nakreslená vlastním kódem, bez loga ministerstva.
import * as THREE from 'three';
import { applyLampLight } from '../world/lampLight';
import type { OwnBody } from './ownCar';

type Spot = readonly [x: number, y: number, z: number, nx: number, ny: number, nz: number];
/**
 * Místo a normála skla na jednoduché karoserii a na podrobné v Ultra. Vypočítá `tests/dev/taxi-sticker-spot.ts`,
 * shodu s tvarem skel hlídá `tests/unit/taxiSticker.test.ts`.
 */
export const STICKER_SPOTS: Readonly<Partial<Record<OwnBody, readonly [Spot, Spot]>>> = {
  hatchback: [[-0.7, 1.02, 0.959, 0, 0.832, 0.555], [-0.61, 1.02, 0.84, -0.264, 0.733, 0.627]],
  estate: [[-0.72, 1.03, 1.109, 0, 0.834, 0.552], [-0.62, 1.03, 0.985, -0.239, 0.747, 0.62]],
  sedan: [[-0.72, 1.02, 1.031, 0, 0.854, 0.521], [-0.6, 1.02, 0.909, -0.231, 0.767, 0.599]],
  suv: [[-0.75, 1.19, 1.054, 0, 0.784, 0.621], [-0.64, 1.19, 0.936, -0.243, 0.693, 0.678]],
  coupe: [[-0.73, 0.93, 0.781, 0, 0.888, 0.459], [-0.56, 0.93, 0.659, -0.243, 0.824, 0.512]],
};
/** dál než tady má nálepka na obrazovce pár pixelů */
export const STICKER_RANGE = 30;

let shared: { geometry: THREE.CircleGeometry; material: THREE.MeshLambertMaterial } | null = null;

function artwork(): THREE.CanvasTexture {
  const S = 256, c = document.createElement('canvas'), g = c.getContext('2d')!;
  c.width = c.height = S;
  const ink = '#111', box = (x: number, y: number, w: number, h: number, color = ink) => { g.fillStyle = color; g.fillRect(x, y, w, h); };
  g.beginPath(); g.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2); g.clip();
  box(0, 0, S, S, '#ffe72e');
  // vůz se svítilnou
  box(115, 17, 25, 9); box(98, 44, 60, 20); box(100, 62, 11, 8); box(145, 62, 11, 8);
  g.beginPath(); g.moveTo(110, 25); g.lineTo(146, 25); g.lineTo(156, 46); g.lineTo(100, 46); g.fill();
  g.fillStyle = '#ffe72e'; g.beginPath(); g.moveTo(113, 29); g.lineTo(143, 29); g.lineTo(150, 43); g.lineTo(106, 43); g.fill();
  box(105, 50, 12, 7, '#ffe72e'); box(139, 50, 12, 7, '#ffe72e');
  // bílé pole s číslem, šachovnice a nápis
  box(71, 75, 114, 24, '#fff');
  for (let i = 0; i < 12; i++) box(2 + i * 22.7, i % 2 ? 124 : 102, 22.7, 22);
  g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'bold 20px Arial, sans-serif'; g.fillText('0 0 4 1 9 8', S / 2, 88);
  g.font = 'bold 20px Arial, sans-serif'; g.fillText('VOZIDLO TAXISLUŽBY', S / 2, 169, 206);
  g.lineWidth = 9; g.strokeStyle = ink; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 4, 0, Math.PI * 2); g.stroke();
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

/** Nálepka jako díl modelu vozu; na dodávku (nákladní vůz) se nevydává. */
export function taxiSticker(): THREE.Mesh {
  if (!shared) {
    const material = new THREE.MeshLambertMaterial({ map: artwork() });
    applyLampLight(material, 'object');
    shared = { geometry: new THREE.CircleGeometry(0.045, 32), material };
    shared.geometry.userData.shared = true;
  }
  const mesh = new THREE.Mesh(shared.geometry, shared.material);
  mesh.name = 'taxi-sticker';
  return mesh;
}

const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), M = new THREE.Matrix4();
/** Přilepí nálepku na sklo jednoduché, nebo podrobné karoserie, 3 mm nad povrch. */
export function placeSticker(mesh: THREE.Object3D, body: OwnBody, fine: boolean): boolean {
  const spot = STICKER_SPOTS[body]?.[fine ? 1 : 0];
  if (!spot) return false;
  Z.set(spot[3], spot[4], spot[5]).normalize();
  X.set(0, 1, 0).cross(Z).normalize();
  mesh.quaternion.setFromRotationMatrix(M.makeBasis(X, Y.crossVectors(Z, X), Z));
  mesh.position.set(spot[0], spot[1], spot[2]).addScaledVector(Z, 0.003);
  return true;
}

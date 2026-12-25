// Co je z místa vidět: ambit, kostel a galerii Anežského kláštera dělí plné zdi, spojují je jen dva průchody v ose z = 0.
import * as THREE from 'three';

export const CONVENT_PARTS = ['hall', 'church', 'gallery'] as const;
export type ConventPart = (typeof CONVENT_PARTS)[number];

/** průchod o něco větší než ve zdi (tloušťka stěny a portál) */
const X = 10.7, HALF = 1.85, TOP = 4.2, DEEP = 0.4;
const west = new THREE.Box3(new THREE.Vector3(-X - DEEP, -0.1, -HALF), new THREE.Vector3(-X + DEEP, TOP, HALF)), east = new THREE.Box3(new THREE.Vector3(X - DEEP, -0.1, -HALF), new THREE.Vector3(X + DEEP, TOP, HALF));

/** z místa `eye` za průchodem v rovině `near` projde pohled i průchodem v rovině `far` */
function through(eye: THREE.Vector3, near: number, far: number): boolean {
  const k = (far - eye.x) / (near - eye.x), z = eye.z * (1 - k), y = eye.y * (1 - k);
  return z - HALF * k < HALF && z + HALF * k > -HALF && y - 0.1 * k < TOP && y + TOP * k > -0.1;
}

/** viditelné části pro kameru v bodě `eye`; opatrný odhad, raději vidí víc */
export function conventSeen(eye: THREE.Vector3, view: THREE.Frustum): Record<ConventPart, boolean> {
  const inHall = Math.abs(eye.x) < X + DEEP, inChurch = eye.x < -X + DEEP, inGallery = eye.x > X - DEEP, w = view.intersectsBox(west), e = view.intersectsBox(east);
  return {
    hall: inHall || (inChurch && w) || (inGallery && e),
    church: inChurch || (w && (inHall || (e && through(eye, X, -X)))),
    gallery: inGallery || (e && (inHall || (w && through(eye, -X, X)))),
  };
}

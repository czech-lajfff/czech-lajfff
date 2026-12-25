// Západní líc Staroměstské mostecké věže: z mostu je vidět kamenná deska,
// nikoli velké sochy z městské strany. Na dálku stačí rytmus horních otvorů.
import * as THREE from 'three';
import { mulberry32 } from '../core/util';
import type { TowerKit } from './towerModels';

export function bridgeTowerFront(k: TowerKit, w: number, d: number): void {
  if (k.lod >= 2) return;
  const front = -w / 2, half = d / 2;
  // Lícové díly shodné barvy rovnou v jednom bufferu; Landmarks je pak se
  // zbytkem věže přenese do stávající matné dávky s barvami vrcholů.
  const surfaces = new Map<string, number[]>();
  const panel = (u: number, y: number, width: number, height: number, color: string, relief = .045) => {
    const x = front - relief, l = u - width / 2, r = u + width / 2, t = y + height;
    if (!surfaces.has(color)) surfaces.set(color, []);
    surfaces.get(color)!.push(x, y, l, x, y, r, x, t, r, x, y, l, x, t, r, x, t, l);
  };
  const finish = () => {
    for (const [color, positions] of surfaces) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      g.computeVertexNormals();
      k.add(g, color);
    }
  };
  if (k.lod === 1) {
    for (const u of [-2.7, 0, 2.7]) panel(u, 19.1, 1, 2.8, '#312a26');
    panel(0, 10.4, 2.4, 5.2, '#48403a');
    k.windows4(0, 0, w, d, [13, 19.5], 2, 1.1, 2.4, [0, 1, 3]);
    finish();
    return;
  }
  // U ostatních stěn stačí líc lancety (3 trojúhelníky místo 24).
  // Ušetřené trojúhelníky se využijí na kresbu kvádrů a pásy galerie.
  const pointed = (width: number, height: number, rise: number) => new THREE.ShapeGeometry(new THREE.Shape([
    new THREE.Vector2(-width / 2, 0), new THREE.Vector2(width / 2, 0),
    new THREE.Vector2(width / 2, height), new THREE.Vector2(0, height + rise), new THREE.Vector2(-width / 2, height),
  ]));
  for (const [nx, nz] of [[1, 0], [0, 1], [0, -1]]) for (const sign of [-1, 1]) for (const y of [13, 19.5]) {
    const m = k.add(pointed(1.1, 2.4, .55), '#211f1d');
    m.rotation.y = Math.atan2(nx, nz);
    m.position.set(nx * (w / 2 + .06) + (nz ? sign * w / 4 : 0), y, nz * (half + .06) + (nx ? sign * d / 4 : 0));
  }
  // Běhouny v přesazených řadách; část líců zůstává v základním tónu zdi.
  // U průjezdu zdobíme jen pilíře, nikdy prázdnou plochu záklenku.
  const stone = ['#4b433c', '#94836f', '#5a5047', '#3f3833'];
  const random = mulberry32(93479848); // OSM id věže
  for (let row = 0; row < 41; row++) for (let col = -1; col < 11; col++) {
    const left = -half + col * 1.15 + (row % 2) * .575;
    const a = Math.max(left, -half), b = Math.min(left + 1.12, half), y = row * .6;
    if (b - a < .25 || (y < 9 && a < half - 2.1 && b > -half + 2.1)) continue;
    const tone = Math.floor(random() * 12);
    if (tone < stone.length) panel((a + b) / 2, y + .02, b - a, .565, stone[tone], .035);
  }
  // Pamětní deska, pás pod okny a půloblouky pod korunní římsou.
  panel(0, 10.3, 2.55, 5.55, '#473f39', .09);
  panel(0, 10.65, 1.95, 2.05, '#7d6c58', .13);
  const crest = k.add(pointed(1.35, .9, .7), '#3b3530');
  crest.rotation.set(0, -Math.PI / 2, Math.PI);
  crest.position.set(front - .13, 14.85, 0);
  for (const [y, h] of [[17.1, .32], [18.75, .24], [24.65, .34]]) {
    panel(0, y, d, h, '#3f3832', .10);
    panel(0, y + h, d, .13, '#8d7d69', .11);
  }
  for (let i = -3; i <= 3; i++) {
    const u = i * 1.38;
    const niche = k.add(pointed(1.18, 4.4, .7), '#5b5047');
    niche.rotation.y = -Math.PI / 2; niche.position.set(front - .09, 19.1, u);
    const canopy = k.add(pointed(.79, .58, .38), '#7a6b5a');
    canopy.rotation.y = -Math.PI / 2; canopy.position.set(front - .13, 22.65, u);
    if (i % 2 === 0) panel(u, 19.15, .81, 2.15, '#292626', .13);
    const shield = k.add(pointed(.72, .48, .41), '#80705c');
    shield.rotation.set(0, -Math.PI / 2, Math.PI);
    shield.position.set(front - .13, 18.54, u);
  }
  finish();
}

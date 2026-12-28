// Osa hlavní lodi vede od schodiště (−x) k závěru. Rámec, transept a věže podle OSM;
// výšky věží a fotografická předloha: docs/visuals/ludmila.md.
import * as THREE from 'three';
import type { TowerKit } from './towerModels';

const brick = '#806552',
  towerStone = '#97816a',
  firedBrick = '#695144',
  stone = '#bdaa8d',
  ledge = '#ab9780',
  slate = '#454b55',
  glass = '#35383b';
const outline = (x: number, z: number, w: number, d: number) => [
  x - w / 2,
  z - d / 2,
  x + w / 2,
  z - d / 2,
  x + w / 2,
  z + d / 2,
  x - w / 2,
  z + d / 2,
];

// Kotouče leží na západním průčelí, kolmo k ose hlavní lodi.
function disc(k: TowerKit, x: number, z: number, y: number, radius: number, color: string) {
  k.add(new THREE.CircleGeometry(radius, k.lod ? 16 : 32).rotateY(-Math.PI / 2).translate(x, y, z), color);
}

// Jehlan má na čtyřech hlavních stranách úzké lomené otvory.
// Osazení sleduje sklon stěny osmihranu, aby ostění nad střechou neplavalo.
function steeple(k: TowerKit, x: number, z: number) {
  const r = 3.95, h = 19.3, face = r * Math.cos(Math.PI / 8);
  k.spire(x, z, r, 8, 40, 40 + h, firedBrick);
  for (const dx of [-2.9, 2.9]) for (const dz of [-2.9, 2.9]) {
    const cx = x + dx, cz = z + dz;
    k.box(cx, cz, 1, 1, k.lod === 2 ? 39.9 : -k.under, 42.8, brick);
    k.spire(cx, cz, 0.83, 4, 42.8, 45.4, towerStone);
    if (!k.lod) {
      k.box(cx, cz, 1.16, 1.16, 42.58, 42.86, towerStone);
      k.prism(cx, cz, 0.16, 4, 45, 45.7, towerStone);
    }
  }
  if (k.lod) return;
  for (let i = 0; i < 4; i++) {
    const angle = i * Math.PI / 2;
    const opening = (width: number, y: number, height: number, depth: number, color: string) => {
      const shape = new THREE.Shape();
      shape.moveTo(-width, 0);
      shape.lineTo(width, 0);
      shape.lineTo(width, height - 0.6);
      shape.lineTo(0, height);
      shape.lineTo(-width, height - 0.6);
      const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
      g.rotateX(-Math.atan(face / h)).translate(0, y, face * (59.3 - y) / h - 0.04);
      k.add(g.rotateY(angle).translate(x, 0, z), color);
    };
    opening(0.52, 45.7, 3.6, 0.17, towerStone);
    opening(0.32, 45.92, 3, 0.21, glass);
  }
}

export function ludmila(k: TowerKit) {
  const block = (x: number, z: number, w: number, d: number, h: number, color = brick) => {
    k.box(x, z, w, d, -k.under, h, color);
    k.wall(outline(x, z, w, d), h);
  };
  // Trojlodí, polygonální presbytář a krátká příčná loď.
  block(-7, 0, 42, 11.4, 22);
  k.hipRoof(-7, 0, 42.4, 11.8, 41.8, 22, 32, slate);
  const apse = [13, -5.7, 23, -5.7, 27, -3, 28, 0, 27, 3, 23, 5.7, 13, 5.7];
  k.poly(apse, -k.under, 22, brick);
  k.wall(apse, 22);
  k.hipRoof(19.8, 0, 16.5, 11.6, 6, 22, 31.9, slate);
  block(5.8, 0, 14.4, 27.8, 20);
  k.hipRoof(5.8, 0, 14.8, 28.2, 27.8, 20, 31.5, slate, true);
  k.prism(5.8, 0, 1.05, 8, 31, 34, stone);
  k.spire(5.8, 0, 1.15, 8, 34, 42, slate);
  for (const sign of [-1, 1]) {
    const z = sign * 8.6;
    block(-8, sign * 8.2, 33, 5.2, 13);
    k.hipRoof(-8, sign * 8.2, 33.4, 5.6, 32, 13, 18, slate);
    block(15, sign * 12, 7, 14, 9);
    k.hipRoof(15, sign * 12, 7.4, 14.4, 7, 9, 15, slate, true);
    if (!k.lod)
      for (const x of [-19, -13, -7, -1]) {
        k.window(x, sign * 10.8, 0, sign, 5, 2.4, 5.6, glass);
        k.window(x, sign * 5.7, 0, sign, 17, 2, 3.8, glass);
        k.box(x - 2.7, sign * 10.9, 0.65, 1.4, -k.under, 12, ledge);
      }
    const tx = -24.9;
    block(tx, z, 6.1, 6.1, 40);
    steeple(k, tx, z);
    k.box(tx, z, 0.15, 0.15, 59.1, 60.5, stone);
    k.box(tx, z, 0.15, 0.85, 60, 60.15, stone);
    if (k.lod === 2) continue;
    for (const y of [5, 13, 21, 30, 39.4]) k.box(tx, z, 6.5, 6.5, y, y + 0.45, towerStone);
    // Kamenná ostění a štíhlé pruty dělí spodní okna na dvě lancety.
    if (!k.lod) {
      for (const y of [6, 15, 23]) {
        k.window(-28.04, z, -1, 0, y - 0.18, 2.2, 5.1, towerStone);
        k.window(-28.2, z, -1, 0, y, 1.65, 4.85, glass);
        k.box(-28.34, z, 0.13, 0.14, y, y + 4.9, towerStone);
      }
      for (const dz of [-1.52, 1.52]) {
        for (let y = 31.5; y < 36.5; y += 0.72) k.box(-28.1, z + dz, 0.18, 1.52, y, y + 0.13, '#756656');
      }
    }
    k.windows4(tx, z, 6.1, 6.1, [31], 2, 1.6, 6.5);
    k.windows4(tx, z, 6.1, 6.1, [6, 15, 23], 1, 1.6, 4.8);
    k.hipRoof(tx, z, 7.6, 6.3, 7.6, 39.8, 44, towerStone);
    disc(k, -28.72, z, 41, 1.13, glass);
    if (!k.lod) {
      disc(k, -28.74, z, 41, 0.93, towerStone);
      k.box(-28.8, z, 0.08, 0.09, 41, 41.75, glass);
      k.box(-28.8, z + 0.22, 0.08, 0.5, 40.95, 41.05, glass);
    }
  }
  // Rozeta s prstencem a radiální kružbou, stupňovité ostění hlavního portálu.
  disc(k, -28.03, 0, 18, 4.45, stone);
  disc(k, -28.06, 0, 18, 3.85, glass);
  if (!k.lod) {
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      k.add(
        new THREE.TorusGeometry(0.92, 0.12, 4, 12)
          .rotateY(Math.PI / 2)
          .translate(-28.13, 18 + 2.69 * Math.cos(a), 2.69 * Math.sin(a)),
        stone,
      );
      k.add(new THREE.BoxGeometry(0.14, 3.8, 0.14).translate(0, 1.9, 0).rotateX(a).translate(-28.13, 18, 0), stone);
    }
    disc(k, -28.22, 0, 18, 0.66, stone);
  }
  k.hipRoof(-28.05, 0, 0.7, 11.4, 0.7, 22, 32.4, brick);
  for (const z of [-2, 0, 2]) k.window(-28.42, z, -1, 0, 23, 1.05, 3 - Math.abs(z) * 0.5, glass);
  k.box(-28.65, 0, 1.5, 8, 2.8, 10.5, towerStone);
  k.hipRoof(-28.65, 0, 1.55, 8.2, 1.55, 10.5, 14.4, towerStone);
  k.window(-29.44, 0, -1, 0, 2.8, 6, 5.2, ledge);
  k.window(-29.56, 0, -1, 0, 2.8, 4.9, 4.9, glass);
  k.box(-29.7, 0, 0.22, 0.28, 2.8, 8.1, towerStone);
  if (!k.lod) {
    // Vrchní hrotitý tympanon a dřevěné dveřní výplně mezi kamennými sloupky.
    for (const side of [-1, 1]) {
      k.box(-29.72, side * 1.12, 0.14, 1.85, 2.85, 6.65, '#584437');
      for (const dz of [2.67, 3.14]) k.prism(-29.52, side * dz, 0.18, 8, 2.85, 7.8, towerStone);
    }
    k.box(-29.76, 0, 0.2, 4.8, 6.65, 6.95, ledge);
  }
  const steps = k.lod === 0 ? 14 : 3;
  const foot = Math.min(2.5, k.ground(-36, 0));
  for (let i = 0; i < steps; i++) {
    const x = -36 + ((i + 0.5) * 7) / steps;
    const top = foot + ((2.85 - foot) * (i + 1)) / steps;
    k.box(x, 0, 7 / steps, 10.8, Math.min(-k.under, foot - 0.3), top, ledge);
    if (!k.lod) k.box(x - 3.5 / steps, 0, 0.09, 10.86, top - 0.065, top + 0.01, '#d0c3ad');
  }
}

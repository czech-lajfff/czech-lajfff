// Sv. Prokop: lokální +x od západního portálu k presbytáři, −z k Seifertově.
// Rámec, obrysy a fotopředloha: docs/visuals/sv-prokop.md.
import { CircleGeometry, PlaneGeometry } from 'three';
import type { TowerKit } from './towerModels';

const brick = '#93877b', stone = '#b3a38b', base = '#716b60';
const slate = '#45454a', lead = '#57565a', glass = '#34363a', bronze = '#a99563';

export function svProkop(k: TowerKit): void {
  const close = k.lod === 0;
  const detail = k.lod < 2;
  // Matný povrch střech drží celý kostel v jedné dávce památek.
  const roof: TowerKit['hipRoof'] = (x, z, w, d, ridge, bottom, top, color, alongZ) =>
    k.hipRoof(x, z, w, d, ridge, bottom, top, color, alongZ, 0);
  const block = (x0: number, x1: number, z0: number, z1: number, top: number, draw = true) => {
    if (draw) k.box((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, -k.under, top, brick);
    k.wall([x0, z0, x1, z0, x1, z1, x0, z1], top);
  };
  const framed = (x: number, z: number, nx: number, nz: number, y: number, w: number, h: number, fill = glass) => {
    if (close) k.window(x, z, nx, nz, y - 0.13, w + 0.3, h + 0.2, stone);
    k.window(x + nx * 0.06, z + nz * 0.06, nx, nz, y, w, h, fill);
  };

  // Síňové trojlodí, příčná loď a trojboký závěr. Strmý hřeben hlavní lodi drží i ve vzdáleném LOD.
  block(-19.3, 5, -9.9, 9.8, 19.8);
  // Hřeben pokračuje přes křížení, nad kaplemi u kněžiště končí valbou (IPR 3D).
  roof(-2.2, -0.05, 34.2, 20.1, 25.2, 19.8, 31.5, slate);
  block(8.6, 14.7, -9.9, -4.8, 19.8);
  block(-1.35, 8.7, -15.85, 14.3, 19.8);
  roof(3.675, -0.775, 10.4, 30.5, 30.5, 19.8, 28.1, slate, true);
  // Zděné trojúhelné štíty před konci příčné střechy.
  for (const z of [-15.85, 14.3]) roof(3.675, z, 10.08, 0.44, 0.44, 19.8, 28, brick, true);
  const choir = [8.6, -4.85, 22.1, -4.85, 25.7, -1.65, 25.7, 2.45, 22.1, 5.85, 8.6, 5.85];
  k.poly(choir, -k.under, 19.8, brick);
  k.wall(choir, 19.8);
  roof(17.2, 0.5, 17.45, 11.05, 10.1, 19.8, 27.6, slate);
  block(8.7, 19.35, 5.65, 13.25, 13.7);
  roof(14.025, 9.45, 10.85, 7.9, 9.1, 13.7, 18.6, slate);
  k.prism(20.1, 7.8, 1.65, 6, -k.under, 13.7, brick);
  k.spire(20.1, 7.8, 1.8, 6, 13.7, 18.2, slate);
  k.wall([18.671, 6.975, 20.1, 6.15, 21.529, 6.975, 21.529, 8.625, 20.1, 9.45, 18.671, 8.625], 13.7);
  // Sanktusník u křížení, ne na ose závěru.
  k.prism(6.38, -0.77, 0.72, 8, 30.4, 33, '#5e8179');
  k.spire(6.38, -0.77, 0.76, 8, 33, 37.9, '#638b81');

  // OSM tělo má 6,13 × 6,32 m a výšku 40 m; členění zvonice, hodin a dlouhé helmice podle fotografií.
  const tx = -22.27, tz = 0.05, west = tx - 3.065;
  block(west, tx + 3.065, tz - 3.16, tz + 3.16, 45.9);
  k.box(tx, tz, 6.45, 6.63, 45.1, 45.9, stone);
  // Osmiboký jehlan dosedá mezi čtyři nárožní fiály, zakončený křížem v 73 m.
  k.spire(tx, tz, 3.4, 8, 45.8, 71.4, slate);
  k.box(tx, tz, 0.13, 0.13, 71.25, 73, bronze);
  k.box(tx, tz, 0.13, 0.85, 72.2, 72.36, bronze);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = tx + sx * 2.75, z = tz + sz * 2.82;
    k.box(x, z, 0.78, 0.78, 45.65, 47.15, stone);
    k.spire(x, z, 0.68, 4, 47.15, 50.3, lead);
  }
  for (const side of [-1, 1]) {
    const stairTop = side < 0 ? 26.5 : 24;
    block(-23.6, -20.5, tz + side * 4.45 - 1.35, tz + side * 4.45 + 1.35, stairTop);
    roof(-22.05, tz + side * 4.45, 3.4, 3, 0, stairTop, stairTop + 4.2, slate);
    const cz = tz + side * 7.7;
    if (detail) {
      k.prism(-19.7, cz, 2.2, 6, -k.under, 12.5, brick);
      k.spire(-19.7, cz, 2.3, 6, 12.5, 17, slate);
      framed(-21.605, cz, -1, 0, 4.3, 1.45, 6.1);
    }
    // Zadní polovina výklenkové kaple leží uvnitř lodi.
    k.wall([-21.605, cz - 1.1, -19.7, cz - 2.2, -17.795, cz - 1.1,
      -17.795, cz + 1.1, -19.7, cz + 2.2, -21.605, cz + 1.1], 12.5);
  }

  for (const [nx, nz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    const x = tx + nx * 3.065, z = tz + nz * 3.16;
    for (const u of [-1.23, 1.23]) {
      framed(x - nz * u, z + nx * u, nx, nz, 36, 1.57, 6.7, '#393733');
      if (close) for (let i = 0; i < 6; i++) {
        const y = 36.35 + i * 0.82;
        k.add(new PlaneGeometry(1.45, 0.12).rotateY(Math.atan2(nx, nz))
          .translate(x - nz * u + nx * 0.18, y, z + nx * u + nz * 0.18), base);
      }
    }
    if (!detail) continue;
    // Hodiny v malém střešním štítku. Kotouče jen s čelní plochou; nepotřebují vlastní materiál ani animaci.
    const facing = Math.atan2(nx, nz);
    const dial = (r: number, depth: number, color: string) => k.add(new CircleGeometry(r, close ? 16 : 8)
      .rotateY(facing).translate(tx + nx * depth, 47.36, tz + nz * depth), color);
    roof(tx + nx * 2.47, tz + nz * 2.47, 2.22, 2.22, 2.22, 45.81, 49.05, slate, !!nx);
    dial(0.82, 3.6, bronze);
    dial(0.71, 3.62, glass);
    if (close) {
      k.box(tx + nx * 3.64, tz + nz * 3.64, 0.095, 0.095, 47.36, 47.98, bronze);
      k.box(tx + nx * 3.64 + nz * 0.23, tz + nz * 3.64 - nx * 0.23, nx ? 0.095 : 0.46, nz ? 0.095 : 0.46, 47.32, 47.41, bronze);
    }
  }

  // Západní a severní portál, bez repliky figurálních reliéfů. Schody dosedají na stávající terén.
  const portal = (x: number, z: number, nx: number, nz: number, run: number, w: number) => {
    const sill = Math.max(0.55, k.ground(x, z) + 1.05);
    const dep = 0.65, px = x + nx * dep / 2, pz = z + nz * dep / 2;
    const fx = x + nx * dep, fz = z + nz * dep;
    const dx = (nx ? dep : w) / 2, dz = (nz ? dep : w) / 2;
    block(px - dx, px + dx, pz - dz, pz + dz, sill + 5.5);
    if (detail) {
      roof(px, pz, nx ? dep + 0.17 : w + 0.22, nz ? dep + 0.17 : w + 0.22,
        dep + 0.17, sill + 5.5, sill + 8.1, stone, !!nz);
      k.window(fx, fz, nx, nz, sill, w - 0.48, 4.18, stone);
      k.window(fx + nx * 0.13, fz + nz * 0.13, nx, nz, sill, w - 1.1, 3.82, '#8a785f');
      k.window(fx + nx * 0.23, fz + nz * 0.23, nx, nz, sill, w - 1.65, 3.22, '#493d32');
      if (close) {
        for (const u of [-1, 1]) {
          const s = u * (w - 0.93) / 2;
          k.prism(fx + nx * 0.24 - nz * s, fz + nz * 0.24 + nx * s, 0.11, 6, sill, sill + 3.65, stone);
        }
      }
    }
    const foot = Math.min(sill - 0.12, k.ground(fx + nx * run, fz + nz * run));
    const steps = close ? 5 : detail ? 2 : 1;
    for (let i = 0; i < steps; i++) {
      const t = run * (1 - (i + 0.5) / steps);
      k.box(fx + nx * t, fz + nz * t, nx ? run / steps : w + 1.1, nz ? run / steps : w + 1.1,
        Math.min(-k.under, foot - 0.3), foot + (sill - foot) * (i + 1) / steps, i % 2 ? base : '#827a6e');
    }
  };
  portal(west, tz, -1, 0, 2.65, 4.9);
  portal(3.65, -15.85, 0, -1, 2.2, 5.3);

  for (const side of [-1, 1]) {
    const z = side < 0 ? -9.9 : 9.8;
    for (const x of [-18.25, -12.5, -6.75]) {
      block(x - 0.56, x + 0.56, z + (side < 0 ? -1.58 : -0.3), z + (side < 0 ? 0.3 : 1.58), 15.8, detail);
      if (detail) roof(x, z + side * 0.65, 1.2, 1.97, 0, 15.8, 17.3, slate);
      if (close) k.box(x, z + side * 0.65, 1.24, 1.99, 2.9, 3.14, stone);
    }
  }

  if (!detail) return;
  for (const y of [3.25, 18.5, 34.8]) k.box(tx, tz, 6.43, 6.61, y, y + 0.31, y < 5 ? base : stone);
  if (close) for (const z of [-2.15, -1.08, 0, 1.08, 2.15]) k.window(west, tz + z, -1, 0, 20, 0.67, 11.8, '#786e64');

  // Západní okno: lancety s pruty a trojicí čtyřlistů nad nimi; kružba na líci zasklení.
  framed(west, tz, -1, 0, 9.2, 3.55, 6.05);
  if (close) {
    for (const z of [-0.88, 0, 0.88]) k.box(west - 0.15, tz + z, 0.08, 0.09, 9.2, 14.15, stone);
    for (const [z, y] of [[-0.93, 14.28], [0.93, 14.28], [0, 15.27]]) {
      const petal = (dy: number, dz: number, r: number, out: number, color: string) =>
        k.add(new CircleGeometry(r, 6).rotateY(-Math.PI / 2).translate(west - out, y + dy, tz + z + dz), color);
      for (const [dy, dz] of [[0, 0.23], [0, -0.23], [0.23, 0], [-0.23, 0]]) petal(dy, dz, 0.26, 0.17, stone);
      for (const [dy, dz] of [[0, 0.23], [0, -0.23], [0.23, 0], [-0.23, 0]]) petal(dy, dz, 0.17, 0.18, glass);
    }
  }

  for (const side of [-1, 1]) {
    const z = side < 0 ? -9.9 : 9.8;
    for (const x of [-15.8, -9.75, -4]) framed(x, z, 0, side, 5.2, 2.15, 10);
    framed(3.65, side < 0 ? -15.85 : 14.3, 0, side, side < 0 ? 9.6 : 5.2, 3.45, side < 0 ? 8 : 11);
    if (close) for (const x of [3.03, 3.65, 4.27]) k.box(x, (side < 0 ? -15.85 : 14.3) + side * 0.17,
      0.1, 0.1, side < 0 ? 9.6 : 5.2, 15.4, stone);
  }
  framed(15.15, -4.85, 0, -1, 5.4, 2, 11);
  framed(20.35, -4.85, 0, -1, 5.4, 2, 11);
  framed(25.7, 0.4, 1, 0, 5.8, 2, 10.6);
  for (const x of [11.2, 15, 17.75]) framed(x, 13.25, 0, 1, 4.2, 1.35, 5.6);
}

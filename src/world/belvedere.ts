// Královská zahrada. Osa x sleduje dlouhé průčelí, +z míří do giardinetta.
import * as THREE from 'three';
import type { TowerKit } from './towerModels';

const stone = '#cfb997',
  trim = '#e5d6b9',
  shade = '#a08d77',
  plinth = '#b9b1a1',
  // zvětralý pískovec madel a atiky je na fotografiích šedohnědý, ne čokoládový
  rail = '#8d867a',
  attic = '#a3947d',
  glass = '#465456';
const patina = '#75a798',
  bronze = '#524f40';

// Rozměry společné s podrobným modelem Ultra (ultra/landmarks/belvedere.ts).
/** osy sloupů ochozu a počet polí na dlouhé a krátké straně */
export const AXIS = { x: 27, z: 10.5 },
  BAYS = { long: 13, end: 5 };
/** polovina délky a šířky jádra, dlažba terasy a hrana střechy */
export const CORE = { x: 23.5, z: 5.65 },
  TERRACE = 7.2,
  EAVES = 14.8;
/** profil střechy: [výška, polovina délky, polovina šířky] */
export const KEEL = [
  [14.8, 24.3, 6.45],
  [15.25, 24.1, 5.95],
  [16.4, 23.65, 5.62],
  [18.05, 22.6, 4.65],
  [18.55, 21.75, 4.0],
  [18.7, 20.25, 2.85],
  [19.35, 19.1, 1.65],
  [21, 18.55, 0.55],
];
/** přízemí dlouhých stran: [pole od středu, dveře] */
export const OPENINGS: readonly (readonly [number, boolean])[] = [[-4, true], [-3, true], [-1, false], [0, true], [1, false], [3, false], [4, false]];
/** patro střídá niky a okna, na krátkých stranách i v nárožích dlouhých začíná nikou */
export const upperNiche = (i: number): boolean => i % 2 === 0;

function footprint(x: number, z: number, w: number, d: number) {
  return [x - w / 2, z - d / 2, x + w / 2, z - d / 2, x + w / 2, z + d / 2, x - w / 2, z + d / 2];
}

// Podélné pásy mědi: boky se nejprve zvedají téměř kolmo, pod kýlem se stáčejí dovnitř.
// Současně ustupují obě čela, takže nevzniká válcová klenba se svislými štíty.
function keel(k: TowerKit) {
  const pos: number[] = [];
  const rings = KEEL;
  const levels = k.lod ? rings.filter((_, i) => (k.lod === 2 ? [0, 3, 5, 7] : [0, 2, 3, 5, 7]).includes(i)) : rings;
  const corners = ([y, x, z]: number[]) => [
    [-x, y, -z],
    [-x, y, z],
    [x, y, z],
    [x, y, -z],
  ];
  let top = corners(levels[0]);
  for (const ring of levels.slice(1)) {
    const bottom = top;
    top = corners(ring);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      pos.push(...bottom[i], ...bottom[j], ...top[i], ...bottom[j], ...top[j], ...top[i]);
    }
  }
  pos.push(...top[0], ...top[1], ...top[2], ...top[0], ...top[2], ...top[3]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  k.add(geo, patina, 0.3);
  for (const sign of [-1, 1]) {
    if (k.lod !== 1) k.prism(sign * 18.45, 0, 0.11, 4, 20.9, 21.95, bronze);
    k.spire(sign * 18.45, 0, 0.23, 6, k.lod === 1 ? 20.9 : 21.85, 22.55, bronze);
  }
  if (!k.lod) {
    // Falce sledují celý profil plechu. Úzké proužky jsou v jedné geometrii pro oba boky.
    const seams: number[] = [];
    for (const sign of [-1, 1])
      for (let x = -18; x <= 18; x += 1.15) {
        for (let i = 1; i < rings.length; i++) {
          const [y0, , z0] = rings[i - 1],
            [y1, , z1] = rings[i];
          const a = [x - 0.045, y0, sign * (z0 + 0.035)],
            b = [x + 0.045, y0, sign * (z0 + 0.035)];
          const c = [x + 0.045, y1, sign * (z1 + 0.035)],
            d = [x - 0.045, y1, sign * (z1 + 0.035)];
          seams.push(...(sign > 0 ? [...a, ...b, ...c, ...a, ...c, ...d] : [...a, ...c, ...b, ...a, ...d, ...c]));
        }
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(seams, 3));
    g.computeVertexNormals();
    k.add(g, '#679888', 0.3);
  }
}

/** čtyřboké sloupky bez podstav v jedné geometrii: [x, z, šířka, hloubka, y0, y1] */
function posts(k: TowerKit, list: number[][], color: string) {
  const pos: number[] = [];
  for (const [x, z, w, d, y0, y1] of list) {
    const c = [
      [x - w / 2, z - d / 2],
      [x - w / 2, z + d / 2],
      [x + w / 2, z + d / 2],
      [x + w / 2, z - d / 2],
    ];
    for (let i = 0; i < 4; i++) {
      const [ax, az] = c[i],
        [bx, bz] = c[(i + 1) % 4];
      pos.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y0, az, bx, y1, bz, ax, y1, az);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  k.add(g, color);
}

/** polovina prostředního pole zahradní strany, kudy se na ochoz vchází */
export const ENTRY = 54 / 26;
/** úseky balustrády ochozu: střed, šířka a hloubka v ose sloupů */
const RAILS = [
  [0, -10.5, 54, 0.3],
  [27, 0, 0.3, 21],
  [-27, 0, 0.3, 21],
  [-(27 + ENTRY) / 2, 10.5, 27 - ENTRY, 0.3],
  [(27 + ENTRY) / 2, 10.5, 27 - ENTRY, 0.3],
];

/**
 * y = 0 je dlažba ochozu (60,1 m, `datum` v landmarkRules). Zahrada je o 0,4 m níž, na svahu k Chotkovým sadům drží
 * ochoz omítnutá podezdívka vysoká 4–5 m.
 */
export function belvedere(k: TowerKit) {
  k.box(0, 0, 55.25, 22.3, -k.under, 0, plinth);
  k.floor(footprint(0, 0, 55.25, 22.3), 0);
  k.box(0, 0, 47, 11.3, 0, 14.8, stone);
  k.wall(footprint(0, 0, 47, 11.3), 14.8);
  k.box(0, 0, 55.25, 22.3, 6.45, 7.2, trim);
  // římsa až k okraji plechu, zdola není vidět do duté střechy
  if (k.lod < 2) k.box(0, 0, 48.6, 12.9, 14.35, 14.82, trim);
  for (const [x, z, w, d] of RAILS) {
    k.wall(footprint(x, z, w, d), 1.05);
    if (k.lod === 1) {
      // z dálky plný pás místo kuželek, líc ven i dovnitř
      for (const s of [-1, 1]) {
        const g = new THREE.PlaneGeometry(Math.max(w, d), 1.05).rotateY(w > d ? (s < 0 ? Math.PI : 0) : (s * Math.PI) / 2);
        k.add(g.translate(x + (w > d ? 0 : s * 0.15), 0.525, z + (w > d ? s * 0.15 : 0)), shade);
      }
    }
    if (!k.lod) {
      k.box(x, z, w, d, 0.88, 1.05, rail);
      k.box(x, z, w, d, 0, 0.14, rail);
    }
  }
  if (!k.lod) {
    // jen lem okraje, dlažba zůstává vidět stejně jako v hrubší úrovni
    k.box(0, 0, 55.4, 22.45, -0.16, -0.01, rail);
    k.box(0, 0, 55.38, 22.4, 6.52, 6.78, shade);
  }
  keel(k);
  if (k.lod === 2) {
    k.box(0, 0, 54.8, 21.8, 0, 6.45, shade);
  }
  const pedestals: number[][] = [],
    balusters: number[][] = [];
  // 13 + 5 polí na přilehlých stranách. Každý roh započten právě jednou.
  for (const side of [0, 1, 2, 3]) {
    const end = side % 2 === 1,
      sign = side < 2 ? 1 : -1;
    const bays = end ? 5 : 13,
      span = end ? 21 : 54,
      pitch = span / bays;
    const point = (u: number, offset = 0) =>
      end ? ([sign * (27 + offset), -sign * u] as const) : ([sign * u, sign * (10.5 + offset)] as const);
    for (let i = 0; i < bays; i++) {
      const u = -span / 2 + i * pitch,
        [x, z] = point(u),
        [mx, mz] = point(u + pitch / 2);
      k.wall(footprint(x, z, 0.95, 0.95), 4.4);
      if (k.lod === 2) continue;
      const n = k.lod ? 4 : 8;
      k.prism(x, z, 0.39, n, 0, 4.14, stone, 0.29);
      if (!k.lod) {
        k.box(x, z, 0.95, 0.95, 0, 1.12, rail);
        k.prism(x, z, 0.4, 8, 4, 4.36, trim, 0.57);
        // Hlavice se dvěma závity pod deskou; drobné rytí se nemodeluje.
        for (const shift of [-0.31, 0.31]) {
          const scroll = new THREE.CylinderGeometry(0.16, 0.16, 0.7, 6)
            .rotateX(Math.PI / 2)
            .rotateY(end ? Math.PI / 2 : 0)
            .translate(x + (end ? 0 : shift), 4.19, z + (end ? shift : 0));
          k.add(scroll, trim);
        }
      }
      const arch = k.arch(0, 0.55, -pitch / 2, pitch / 2, 4.35, 6.12, 6.45, stone);
      arch.rotation.y = end ? 0 : Math.PI / 2;
      arch.position.set(mx, 0, mz);
      if (!k.lod) {
        // Mělká plastika cviklu, kuželky ochozu a pilířky mezi deskami atiky nad terasou.
        const [rx, rz] = point(u, 0.29);
        const relief = k.add(new THREE.OctahedronGeometry(0.52), trim);
        relief.scale.set(end ? 0.24 : 1, 0.83, end ? 1 : 0.24);
        relief.position.set(rx, 5.66, rz);
        for (const j of [0, 0.5]) pedestals.push([...point(u + j * pitch), 0.42, 0.42, 7.2, 8.24]);
        if (side || i !== 6)
          for (let j = 1; j <= 5; j++) balusters.push([...point(u + 0.475 + ((pitch - 0.95) * (j - 0.5)) / 5), 0.17, 0.17, 0.14, 0.88]);
      }
    }
    if (k.lod === 2) continue;
    const [cx, cz] = point(0);
    // atika nad terasou jsou plné tmavé desky s reliéfem, ne kuželky
    k.box(cx, cz, end ? 0.3 : span + 0.3, end ? span + 0.3 : 0.3, 7.2, 8.16, attic);
    // Pravoúhlá okna se světlým ostěním střídají mělké niky se zaoblenou hlavou.
    const count = end ? 3 : 13;
    for (let i = 0; i < count; i++) {
      const u = ((i + 0.5) / count - 0.5) * (end ? 11.3 : 47);
      const [x, z] = point(u, end ? -3.5 : -4.85),
        niche = upperNiche(i);
      const shape = new THREE.Shape(),
        r = niche ? 0.53 : 0.77;
      shape.moveTo(-r, 0);
      shape.lineTo(r, 0);
      shape.lineTo(r, 2.7);
      if (niche) shape.absarc(0, 2.7, r, 0, Math.PI, false);
      else shape.lineTo(-r, 2.7);
      const face = k.add(new THREE.ShapeGeometry(shape, k.lod ? 2 : 4), niche ? shade : glass);
      face.rotation.y = end ? (sign * Math.PI) / 2 : sign > 0 ? 0 : Math.PI;
      face.position.set(x + (end ? sign * 0.04 : 0), 9.2, z + (end ? 0 : sign * 0.04));
      if (!k.lod) {
        // Pilastry oddělují osy, za okny v patře jsou vidět úzké příčle.
        const [px, pz] = point(u + (end ? 11.3 : 47) / count / 2 - 0.18, end ? -3.5 : -4.85);
        k.box(px, pz, 0.34, 0.34, 8.35, 14.4, trim);
        if (!niche) {
          k.box(x, z, end ? 0.14 : 0.08, end ? 0.08 : 0.14, 9.2, 11.9, shade);
          k.box(x, z, end ? 0.14 : 1.55, end ? 1.55 : 0.14, 11.0, 11.1, shade);
        }
      }
      if (k.lod) continue;
      if (i % 2 === 0) {
        // Za otevřenými oblouky je stěna místností, nikoli průhled skrz celý palác.
        const door = i === (count - 1) / 2;
        k.box(x, z, end ? 0.12 : 1.55, end ? 1.55 : 0.12, door ? 0 : 1.35, 3.8, glass);
      }
      if (!niche) {
        k.box(x, z, end ? 0.36 : 2.1, end ? 2.1 : 0.36, 8.95, 9.24, trim);
        k.box(x, z, end ? 0.42 : 2.15, end ? 2.15 : 0.42, 11.88, 12.18, trim);
      }
    }
  }
  if (!k.lod) {
    posts(k, pedestals, rail);
    posts(k, balusters, trim);
  }
}

export function singingFountain(k: TowerKit) {
  const n = k.lod === 0 ? 24 : k.lod === 1 ? 12 : 8;
  k.prism(0, 0, 2.7, n, -k.under, 0.28, shade);
  k.prism(0, 0, 2.47, n, 0.28, 0.3, '#748e87');
  k.prism(0, 0, 0.72, n, 0.28, 1.65, bronze, 0.28);
  for (const [y, r] of [
    [1.65, 1.85],
    [2.98, 1.02],
  ]) {
    // Profil zespodu přes vyhrnutý lem zpět k dříku: otevřená mísa, ne plný kotouč.
    const section = [
      [0.21, 0],
      [0.69, 0.11],
      [0.96, 0.31],
      [1, 0.41],
      [0.94, 0.43],
      [0.71, 0.24],
      [0.15, 0.13],
    ];
    const bowl = new THREE.LatheGeometry(
      section.map(([radius, h]) => new THREE.Vector2(radius * r, y + h)),
      n,
    );
    k.add(bowl, bronze, 0.3);
    k.prism(0, 0, 0.26, n, y + 0.08, y + 1.33, bronze, 0.14);
    if (!k.lod) {
      for (let i = 0; i < 3; i++) {
        const a = (i * 2 * Math.PI) / 3,
          x = 0.28 * Math.cos(a),
          z = 0.28 * Math.sin(a);
        k.prism(x, z, 0.14, 6, y + 0.38, y + 0.94, bronze, 0.2);
        const head = k.add(new THREE.IcosahedronGeometry(0.14), bronze);
        head.position.set(x, y + 1.07, z);
      }
    }
  }
  if (!k.lod)
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      k.prism(0.37 * Math.cos(a), 0.37 * Math.sin(a), 0.21, 6, 0.49, 1.48, bronze, 0.12);
    }
  k.wall(
    Array.from({ length: 12 }, (_, i) => [2.7 * Math.cos((i * Math.PI) / 6), 2.7 * Math.sin((i * Math.PI) / 6)]).flat(),
    0.3,
  );
}

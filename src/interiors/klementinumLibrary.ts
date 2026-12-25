import * as THREE from 'three';
import { t } from '../i18n';
import type { InteriorBuilder } from './Interiors';
import { InteriorCollision } from './InteriorCollision';
import { KLEMENTINUM_HALL } from './klementinumPlan';

type Point = [number, number, number];

const INK = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .88 });
INK.userData.shared = true;
const FRESCO = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false, depthTest: false, depthWrite: false });
FRESCO.userData.shared = true;

/** Jedna barevná geometrie: i tisíce hřbetů knih zůstávají jediným statickým draw callem. */
function hallGeometry(): THREE.BufferGeometry {
  const positions: number[] = [], normals: number[] = [], colors: number[] = [];
  const colourCache = new Map<string, THREE.Color>();
  const colour = (hex: string) => {
    let c = colourCache.get(hex);
    if (!c) { c = new THREE.Color(hex); colourCache.set(hex, c); }
    return c;
  };
  const vertex = (p: Point, n: THREE.Vector3, c: THREE.Color) => {
    positions.push(...p); normals.push(n.x, n.y, n.z); colors.push(c.r, c.g, c.b);
  };
  const triangle = (a: Point, b: Point, c: Point, hex: string) => {
    const ab = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const ac = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    const n = ab.cross(ac).normalize(), tint = colour(hex);
    vertex(a, n, tint); vertex(b, n, tint); vertex(c, n, tint);
  };
  const quad = (a: Point, b: Point, c: Point, d: Point, hex: string) => {
    triangle(a, b, c, hex); triangle(a, c, d, hex);
  };
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: string) => {
    const x0 = x - w / 2, x1 = x + w / 2, y0 = y - h / 2, y1 = y + h / 2, z0 = z - d / 2, z1 = z + d / 2;
    quad([x1,y0,z1],[x1,y1,z1],[x0,y1,z1],[x0,y0,z1],hex);
    quad([x0,y0,z0],[x0,y1,z0],[x1,y1,z0],[x1,y0,z0],hex);
    quad([x1,y0,z0],[x1,y1,z0],[x1,y1,z1],[x1,y0,z1],hex);
    quad([x0,y0,z1],[x0,y1,z1],[x0,y1,z0],[x0,y0,z0],hex);
    quad([x0,y1,z1],[x1,y1,z1],[x1,y1,z0],[x0,y1,z0],hex);
    quad([x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[x0,y0,z1],hex);
  };
  const addGeometry = (raw: THREE.BufferGeometry, hex: string, matrix: THREE.Matrix4) => {
    const g = raw.clone().applyMatrix4(matrix), p = g.getAttribute('position'), n = g.getAttribute('normal');
    const idx = g.index, tint = colour(hex), count = idx?.count ?? p.count;
    for (let i = 0; i < count; i++) {
      const j = idx ? idx.getX(i) : i;
      vertex([p.getX(j), p.getY(j), p.getZ(j)], new THREE.Vector3(n.getX(j), n.getY(j), n.getZ(j)), tint);
    }
    g.dispose();
  };
  const cylinder = (top: number, bottom: number, height: number, x: number, y: number, z: number, hex: string) => {
    const matrix = new THREE.Matrix4().makeTranslation(x, y, z);
    addGeometry(new THREE.CylinderGeometry(top, bottom, height, 12), hex, matrix);
  };
  const sphere = (x: number, y: number, z: number, sx: number, sy: number, sz: number, hex: string) => {
    const matrix = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(sx, sy, sz));
    addGeometry(new THREE.SphereGeometry(1, 16, 10), hex, matrix);
  };
  const ring = (x: number, y: number, z: number, radius: number, hex: string, tilt = .72) => {
    const matrix = new THREE.Matrix4().compose(new THREE.Vector3(x,y,z), new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt,0,.24)), new THREE.Vector3(1,1,1));
    addGeometry(new THREE.TorusGeometry(radius, .025, 5, 24), hex, matrix);
  };

  const { length: L, width: W, springHeight, crownHeight } = KLEMENTINUM_HALL;
  const halfW = W / 2, halfL = L / 2;
  const bookWood = '#51372a', bookTrim = '#a57c49', wall = '#e8dcc4';

  // Kamenná podlaha s tlumeným geometrickým rastrem, nikoli převzatou fotografickou texturou.
  const nx = 8, nz = 26;
  for (let ix = 0; ix < nx; ix++) for (let iz = 0; iz < nz; iz++) {
    const x0 = -halfW + W * ix / nx, x1 = -halfW + W * (ix + 1) / nx;
    const z0 = -halfL + L * iz / nz, z1 = -halfL + L * (iz + 1) / nz;
    const tile = (ix + iz) % 2 ? '#c8b99d' : '#e1d5bd';
    quad([x0,.03,z0],[x0,.03,z1],[x1,.03,z1],[x1,.03,z0],tile);
  }
  box(W, .16, L, 0, -.09, 0, '#9d8b6d');
  for (const x of [-2.7, 2.7]) box(.055, .018, L - 1.2, x, .045, 0, '#8e6d45');

  // Zdi, dvě protilehlá křídla dveří a zadní čelo sálu.
  box(.28, springHeight, L, -halfW + .14, springHeight / 2, 0, wall);
  box(.28, springHeight, L, halfW - .14, springHeight / 2, 0, wall);
  box(halfW - 1.2, springHeight, .28, -(halfW + 1.2) / 2, springHeight / 2, halfL - .14, wall);
  box(halfW - 1.2, springHeight, .28, (halfW + 1.2) / 2, springHeight / 2, halfL - .14, wall);
  box(2.4, springHeight - 2.65, .28, 0, (springHeight + 2.65) / 2, halfL - .14, wall);
  box(W, springHeight, .28, 0, springHeight / 2, -halfL + .14, wall);
  // Jednoduché dveřní ostění, tmavý práh a dvojice vrat v zadní stěně.
  for (const x of [-1.22, 1.22]) box(.12, 2.58, .38, x, 1.29, halfL - .18, '#b48b55');
  box(2.5, .15, .12, 0, 2.64, halfL - .16, '#b48b55');
  box(1.08, 2.38, .08, -.55, 1.25, halfL - .31, '#5d3c2b');
  box(1.08, 2.38, .08, .55, 1.25, halfL - .31, '#684632');
  box(.045, .045, .07, -.11, 1.28, halfL - .24, '#c6a463');
  box(.045, .045, .07, .11, 1.28, halfL - .24, '#c6a463');

  // Nízký podstropní pás; výše navazuje mělká klenba o výšce 8,3–9,6 m.
  box(W - .3, .18, L, 0, springHeight - .1, 0, '#c9ad7b');
  const archY = (x: number) => springHeight + (crownHeight - springHeight) * Math.sqrt(Math.max(0, 1 - (x / halfW) ** 2));
  const across = 16, bays = 12;
  const fresco = ['#efe1bf','#ddcb9c','#a8c0bd','#d69c80','#f1e3be','#b2c7af'];
  for (let iz = 0; iz < bays; iz++) for (let ix = 0; ix < across; ix++) {
    const x0 = -halfW + W * ix / across, x1 = -halfW + W * (ix + 1) / across;
    const z0 = -halfL + L * iz / bays, z1 = -halfL + L * (iz + 1) / bays;
    quad([x0,archY(x0),z0],[x1,archY(x1),z0],[x1,archY(x1),z1],[x0,archY(x0),z1],fresco[(Math.floor(ix / 4) + Math.floor(iz / 2)) % fresco.length]!);
  }
  // Stylizované abstraktní medailony a linky jako volná parafráze barokní malířské výzdoby.
  const ceilingDisc = (cz: number, rx: number, rz: number, hex: string) => {
    const center: Point = [0, archY(0) - .025, cz], steps = 24;
    for (let i = 0; i < steps; i++) {
      const a = i * Math.PI * 2 / steps, b = (i + 1) * Math.PI * 2 / steps;
      const p: Point = [rx * Math.cos(a), archY(rx * Math.cos(a)) - .025, cz + rz * Math.sin(a)];
      const q: Point = [rx * Math.cos(b), archY(rx * Math.cos(b)) - .025, cz + rz * Math.sin(b)];
      triangle(center, p, q, hex);
    }
  };
  for (let i = 0; i < 5; i++) {
    const z = -15.6 + i * 7.8;
    ceilingDisc(z, 1.62, 1.05, i % 2 ? '#8a6a4b' : '#b28a50');
    ceilingDisc(z, 1.16, .72, i % 2 ? '#788b8a' : '#d8c49b');
    ceilingDisc(z, .48, .29, i % 2 ? '#c7aa72' : '#9d7058');
  }

  // Dřevěné knihovní skříně ve dvou podlažích, galerie a kované zábradlí.
  for (const side of [-1, 1]) {
    const sx = side * 4.05;
    box(.48, 5.48, 34.2, side * 4.25, 2.82, -.55, bookWood);
    for (const y of [.48, 1.42, 2.47, 3.52, 4.57, 5.52, 6.38, 7.18, 7.96]) {
      box(.72, .12, 34.4, side * 4.05, y, -.55, bookTrim);
    }
    for (let i = 0; i <= 15; i++) {
      const z = -17.25 + i * 2.22;
      box(.68, 5.47, .12, sx, 2.82, z, '#79563a');
      box(.62, 1.67, .1, sx, 7.12, z, '#79563a');
    }
    // Ochoz se sloupky a dvěma vodorovnými pásy, bez modelování jednotlivých ornamentů.
    box(1.02, .16, 34.8, side * 3.75, 5.86, -.55, '#674833');
    box(.085, .09, 34.6, side * 3.25, 6.69, -.55, '#bd985b');
    box(.07, .08, 34.6, side * 3.25, 6.02, -.55, '#bd985b');
    for (let i = 0; i <= 44; i++) {
      const z = -17.3 + i * .78;
      box(.055, .68, .055, side * 3.25, 6.35, z, '#947446');
    }

    // Přibližně tisíc jednoduchých hřbetů, seskupených do jedné geometrie.
    const spines = ['#e1d7c0','#a7684f','#75877c','#6e7c91','#bd9b61','#8f6849','#bfc4b4','#914e43'];
    const rows = [.98, 1.96, 2.98, 4.0, 6.78, 7.55];
    for (let row = 0; row < rows.length; row++) {
      const y = rows[row];
      const count = 132;
      for (let i = 0; i < count; i++) {
        const z = -17.05 + i * 33.0 / (count - 1);
        const h = (row >= 4 ? .62 : .72) + ((i * 17 + row * 11) % 7) * .045;
        const hex = spines[(i * 3 + row * 5 + side * 2 + 32) % spines.length]!;
        box(.2, h, .205, side * 3.94, y + h / 2, z, hex);
        if (i % 3 === 0) box(.012, .045, .15, side * 3.825, y + h * .72, z, '#d4b779');
      }
    }
  }

  // Stolky pod glóby, stojany a glóby obecného tvaru bez kopírování konkrétních originálů.
  const globeColors = ['#718b8c','#9c8158','#637d91','#a46d52','#83917a'];
  for (let i = 0; i < 5; i++) {
    const z = -15 + i * 6, radius = i === 2 ? .62 : .48;
    box(1.55, .11, 1.45, 0, .92, z, '#644531');
    box(.12, .78, .12, 0, .48, z, '#74553b');
    cylinder(.34, .48, .12, 0, .08, z, '#8a6846');
    cylinder(.28, .22, .58, 0, 1.24, z, '#a68555');
    sphere(0, 1.24 + radius, z, radius, radius, radius, globeColors[i]!);
    ring(0, 1.24 + radius, z, radius * 1.13, '#c4a46a', .9 + i * .08);
  }

  // Střídmé závěsné svítidlo v každém klenebním poli.
  for (const z of [-11.7, -3.9, 3.9, 11.7]) {
    box(.045, 1.15, .045, 0, 8.03, z, '#8b6b42');
    const matrix = new THREE.Matrix4().makeTranslation(0, 7.43, z);
    addGeometry(new THREE.TorusGeometry(.55, .035, 5, 20), '#b39054', matrix);
    sphere(0, 7.34, z, .2, .28, .2, '#e0bd79');
  }

  // Volná šňůra u vstupu vyznačuje hranici, za kterou návštěvník nesmí.
  for (const x of [-1.82, 1.82]) {
    cylinder(.07, .08, .96, x, .5, 15.3, '#9e7a46');
    sphere(x, 1.03, 15.3, .11, .11, .11, '#c6a463');
  }
  box(3.64, .055, .055, 0, .88, 15.3, '#873f3c');

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeBoundingSphere();
  return geometry;
}

/** Světlá barevná vrstva na klenbě; ornament je nový abstraktní vzor, nikoli kopie fresky či její fotografie. */
function frescoGeometry(): THREE.BufferGeometry {
  const positions: number[] = [], colors: number[] = [];
  const palette = ['#ead9b5','#d7c59c','#9bb1ad','#c48b70','#ded2b4','#b0c1a8','#bd9a60'];
  const tint = (hex: string) => new THREE.Color(hex);
  const tri = (a: Point, b: Point, c: Point, hex: string) => {
    const color = tint(hex);
    for (const p of [a,b,c]) { positions.push(...p); colors.push(color.r,color.g,color.b); }
  };
  const quad = (a: Point,b: Point,c: Point,d: Point,hex: string) => { tri(a,b,c,hex); tri(a,c,d,hex); };
  const { length: L, width: W, springHeight, crownHeight } = KLEMENTINUM_HALL;
  const halfW = W/2, halfL = L/2;
  const yAt = (x: number) => springHeight + (crownHeight - springHeight) * Math.sqrt(Math.max(0, 1 - (x / halfW) ** 2)) - .035;
  const across = 16, bays = 12;
  for (let iz = 0; iz < bays; iz++) for (let ix = 0; ix < across; ix++) {
    const x0 = -halfW + W * ix / across, x1 = -halfW + W * (ix + 1) / across;
    const z0 = -halfL + L * iz / bays, z1 = -halfL + L * (iz + 1) / bays;
    quad([x0,yAt(x0),z0],[x1,yAt(x1),z0],[x1,yAt(x1),z1],[x0,yAt(x0),z1],palette[(Math.floor(ix / 4) + Math.floor(iz / 2)) % palette.length]!);
  }
  const ellipse = (cz: number, rx: number, rz: number, hex: string, inner?: number) => {
    const steps = 32;
    for (let i = 0; i < steps; i++) {
      const a = i * Math.PI * 2 / steps, b = (i + 1) * Math.PI * 2 / steps;
      const point = (r: number, angle: number): Point => {
        const x = rx * r * Math.cos(angle);
        return [x, yAt(x) - .025, cz + rz * r * Math.sin(angle)];
      };
      if (inner) quad(point(1,a),point(inner,a),point(inner,b),point(1,b),hex);
      else tri([0,yAt(0)-.026,cz],point(1,a),point(1,b),hex);
    }
  };
  for (let i = 0; i < 5; i++) {
    const z = -15.6 + i * 7.8;
    ellipse(z,1.58,1.02,'#a48150');
    ellipse(z,1.37,.86,i % 2 ? '#a9b5a8' : '#ddcba5');
    ellipse(z,1.08,.67,'#8e7455',.94);
    ellipse(z,.48,.30,i % 2 ? '#c28a70' : '#718c8a');
    ellipse(z,.27,.17,'#e3cf9f',.82);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.computeVertexNormals(); geometry.computeBoundingSphere();
  return geometry;
}

export const buildKlementinumLibrary: InteriorBuilder = (_name, exit) => {
  const scene = new THREE.Scene();
  scene.name = 'klementinum-library';
  scene.background = new THREE.Color('#342a22');
  const mesh = new THREE.Mesh(hallGeometry(), INK);
  mesh.name = 'klementinum-library:single-batch';
  mesh.frustumCulled = false;
  const ceiling = new THREE.Mesh(frescoGeometry(), FRESCO);
  ceiling.name = 'klementinum-library:fresco-panels';
  ceiling.frustumCulled = false;
  ceiling.renderOrder = 10;
  scene.add(mesh, ceiling);
  const ambient = new THREE.HemisphereLight('#fff0d3', '#71604e', 2.35);
  const daylight = new THREE.DirectionalLight('#fff0d4', 1.35);
  daylight.position.set(-5, 11, 9);
  scene.add(ambient, daylight);

  // Věrné omezení prohlídky: návštěvník zůstává u jižního vstupu a dívá se do sálu.
  const collision = new InteriorCollision({ x0: -2.05, x1: 2.05, z0: 15.15, z1: 19.25 }, []);
  const spawn = { x: 0, z: 16.8 };
  return {
    scene,
    collision,
    spawn,
    spots: [{ x: 0, z: 18.55, label: () => t('interior.leave'), action: () => { void exit(); } }],
    ultra: { type: 'library', W: KLEMENTINUM_HALL.width, D: KLEMENTINUM_HALL.length, H: KLEMENTINUM_HALL.crownHeight, seed: 1722, tables: [], furniture: mesh, replaced: [ceiling], hemi: ambient },
  };
};

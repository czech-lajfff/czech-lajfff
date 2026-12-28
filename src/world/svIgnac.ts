// Sv. Ignác: +x k presbytáři, −z k Ječné. Rámec podle OSM 27113302, výšková kontrola v docs/visuals/sv-ignac.md.
import * as THREE from 'three';
import type { TowerKit } from './towerModels';

export const IGNAC_HEIGHTS = { aisle: 19, eaves: 28.5, ridge: 36, belfry: 30, tower: 46 } as const;

const plaster = '#e8e1d0', trim = '#c9b28c', frieze = '#c98f6e';
const stone = '#94815f', base = '#6f6351', dark = '#5b5145', roof = '#874839', copper = '#557d6c';
const glass = '#43403a', gilt = '#d3a758';
/** líc průčelí, osa lodi a střed zvonice; sdílí je podrobný model Ultra */
export const IGNAC = { face: -24.8, axis: -4.7, tx: 26.75, tz: -14.2 } as const;
const { face, axis, tx, tz } = IGNAC;
/** obrys portiku podle OSM */
export const IGNAC_PORCH: [number, number][] = [[face, -12.9], [-29.4, -12.1], [-30.9, -10.9], [-31, -7.75], [-31.5, -7.75], [-31.5, -1.4], [-31, -1.4], [-30.9, 1.75], [-29.4, 3.3], [face, 3.6]];
export const porchRing = (d: number): number[] => IGNAC_PORCH.flatMap(([x, z], i) => i === 0 || i === IGNAC_PORCH.length - 1 ? [x + 0.4, z + Math.sign(z - axis) * d] : [x - d, z + Math.sign(z - axis) * d]);

export function svIgnac(k: TowerKit): void {
  const { aisle, eaves, ridge, belfry, tower } = IGNAC_HEIGHTS;
  const detail = k.lod === 0;
  const pane = detail ? 0.07 : 0.25; // odstup oken od stěny, aby se o hloubku na dálku nepraly
  const rect = (x0: number, x1: number, z0: number, z1: number) => [x0,z0, x1,z0, x1,z1, x0,z1];
  const box = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, color: string) =>
    k.box((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, y0, y1, color);
  const solid = (p: number[], h: number, color = plaster) => {
    k.poly(p, -k.under, h, color);
    k.wall(p, h);
  };
  // Souvislé obvodové zdivo a nižší trakty v témže obrysu OSM. Samostatná kolej jižně od kostela zůstává.
  solid(rect(face, 23.1, -18.25, 9.05), aisle);
  // Jižní hrany přístavků sledují styky se samostatnými budovami koleje.
  solid([-17.05, 9.04, -7.792, 9.04, -7.792, 16.015, -17.05, 16.267], 15.8);
  solid([17.2, 9.04, 31.4, 9.04, 31.4, 18.507, 30.578, 18.545,
    30.644, 18.332, 23.147, 18.304, 23.079, 18.517, 18.198, 18.379, 17.2, 18.445], 15.1);
  solid(rect(23.05, 31.4, -10.2, 9.05), 18.6);
  k.hipRoof(-12.4, 12.5, 9.4, 7.1, 3.3, 15.8, 20.7, roof);
  k.hipRoof(24.3, 13.75, 14.3, 9.55, 6.7, 15.1, 19.7, roof);
  k.hipRoof(27.25, -0.6, 8.5, 19.3, 10.1, 18.6, 24.7, roof, true);
  k.hipRoof(-0.9, axis, 48, 27.5, 44, aisle, 23.3, copper);
  solid(rect(face, 23.3, -13.1, 3.6), eaves);
  k.hipRoof(-0.7, axis, 48.4, 17.45, 43.5, eaves, ridge, roof);

  // Průčelí: velký řád s vlysem v lososové omítce, atikový pás, užší horní patro s oválným oknem a trojúhelný štít.
  /** díl vystupující ze stěny k západu: líc a dva boky, u hlavic i horní a spodní plocha */
  const strip = (x: number, z0: number, z1: number, y0: number, y1: number, color: string, ends = false) => {
    const v = [[face, y0, z0], [x, y0, z0], [x, y0, z1], [face, y0, z1], [face, y1, z0], [x, y1, z0], [x, y1, z1], [face, y1, z1]];
    const faces = [[1, 2, 6, 5], [0, 1, 5, 4], [2, 3, 7, 6], ...(ends ? [[4, 5, 6, 7], [3, 2, 1, 0]] : [])];
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(faces.flatMap(([a, b, c, d]) => [a, b, c, a, c, d].flatMap((i) => v[i])), 3));
    g.computeVertexNormals();
    k.add(g, color);
  };
  const outer: [number, number][] = [[-18.25, 9.05], [-13.95, 4.65]];
  box(face - 0.12, face + 0.9, -18.25, 9.05, 0, 19.2, plaster);
  box(face - 0.5, face + 0.9, -13.95, 4.65, 0, 19.2, plaster); // předstupující střed
  box(face - 0.4, face + 0.9, -13.95, 4.65, 19.2, 31.9, plaster);
  outer.forEach(([z0, z1], i) => {
    const x = face - 0.12 - i * 0.38;
    box(x - 0.12, face + 1, z0, z1, 16.75, 17.85, frieze);
    box(x - 0.3, face + 1, z0 - 0.12, z1 + 0.12, 16.45, 16.75, trim);
    box(x - 0.75, face + 1, z0 - 0.35, z1 + 0.35, 17.85, 18.55, trim);
    if (k.lod < 2) box(x - 0.95, face + 1, z0 - 0.5, z1 + 0.5, 18.55, 18.95, base);
  });
  box(face - 0.55, face + 1, -14.1, 4.8, 29.75, 30.6, trim);
  box(face - 1, face + 1, -14.55, 5.25, 31.1, 31.75, trim);
  // atika nad bočními poli nese obelisky a vázy, k hornímu patru stoupají křídla
  box(face - 0.1, face + 0.9, -18.1, 8.9, 19, 21.6, plaster);
  if (k.lod < 2) {
    box(face - 0.25, face + 1, -18.3, 9.1, 21.6, 21.95, trim);
    for (const side of [-1, 1]) {
      const at = (u: number) => axis + side * u;
      k.box(face + 0.35, at(10.7), 1, 1, 21.95, 22.9, stone);
      k.spire(face + 0.35, at(10.7), 0.62, 4, 22.9, 27.2, stone);
      if (detail) k.lathe([[0.3, 22], [0.22, 22.5], [0.62, 23.05], [0.5, 23.5], [0.62, 23.7]], 6, stone, 0, face + 0.35, at(12.9));
      const wing = new THREE.Shape([[9.2, 21.9], [10.2, 21.9], [9.65, 22.5], [9.3, 24.4], [9.2, 24.4]].map(([u, y]) => new THREE.Vector2(side * u, y)));
      k.add(new THREE.ShapeGeometry(wing).rotateY(-Math.PI / 2).translate(face - 0.05, 0, axis), plaster);
    }
  }
  const pediment = (x: number, y: number, w: number, h: number, depth: number, color: string) => {
    const t = new THREE.Shape();
    t.moveTo(-w / 2, 0); t.lineTo(w / 2, 0); t.lineTo(0, h); t.closePath();
    k.add(new THREE.ExtrudeGeometry(t, { depth, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(x, y, axis), color);
  };
  pediment(face + 1.05, 31.7, 19.8, 4.7, 1.95, trim);
  pediment(face - 0.88, 32.0, 15.4, 3.55, 0.1, plaster);
  if (detail) { pediment(face - 0.96, 32.25, 10.4, 2.35, 0.04, trim); pediment(face - 0.99, 32.45, 8.6, 1.85, 0.03, plaster); }
  // bílé pilastry s okrovými hlavicemi, ve velkém řádu po dvojicích, nahoře zdvojené
  if (k.lod < 2) {
    for (const z of [-17.5, -16.1, 6.9, 8.3]) {
      strip(face - 0.36, z - 0.57, z + 0.57, 1.2, 15.1, plaster);
      strip(face - 0.55, z - 0.66, z + 0.66, 15.1, 16.45, trim, detail);
    }
    for (const z of [-13.1, -11.2, 1.8, 3.7]) {
      strip(face - 0.74, z - 0.7, z + 0.7, 1.2, 15.1, plaster);
      strip(face - 0.95, z - 0.8, z + 0.8, 15.1, 16.45, trim, detail);
      strip(face - 0.64, z - 0.65, z + 0.65, 19, 28.4, plaster);
      strip(face - 0.82, z - 0.75, z + 0.75, 28.4, 29.75, trim, detail);
    }
  }
  const disk = (x: number, y: number, z: number, r: number, color: string, yaw: number, sy = 1) =>
    k.add(new THREE.CircleGeometry(r, detail ? 12 : 8).scale(1, sy, 1).rotateY(yaw).translate(x, y, z), color);
  const rounded = (x: number, z: number, y: number, w: number, h: number, yaw: number, color: string) => {
    const t = new THREE.Shape(), r = w / 2;
    t.moveTo(-r, 0); t.lineTo(r, 0); t.lineTo(r, h - r); t.absarc(0, h - r, r, 0, Math.PI, false);
    k.add(new THREE.ShapeGeometry(t, detail ? 4 : 2).rotateY(yaw).translate(x, y, z), color);
  };
  const west = -Math.PI / 2;
  // ležaté oválné okno, nad ním štuková kartuše s křídly, pod ním festony na lososovém poli
  disk(face - 0.44, 24.35, axis, 2.75, trim, west, 0.72);
  disk(face - 0.48, 24.35, axis, 2.15, glass, west, 0.68);
  if (k.lod < 2) {
    const relief = new THREE.Shape(([[0, 26.2], [1.6, 26.5], [3, 26.3], [2.7, 27.2], [4.6, 27.1], [4.4, 28.5], [2.6, 28.6], [1.4, 29.3], [0, 29.5]] as [number, number][])
      .flatMap(([u, y], i, all) => [[u, y], ...(i === all.length - 1 ? all.slice(1, -1).reverse().map(([a, b]) => [-a, b]) : [])])
      .map(([u, y]) => new THREE.Vector2(u, y)));
    k.add((detail ? new THREE.ExtrudeGeometry(relief, { depth: 0.22, bevelEnabled: false }) : new THREE.ShapeGeometry(relief).translate(0, 0, 0.2)).rotateY(west).translate(face - 0.4, 0, axis), trim);
    disk(face - 0.66, 27.85, axis, 0.95, plaster, west, 0.85);
    strip(face - 0.5, axis - 4.9, axis + 4.9, 20.2, 21.4, frieze);
  }
  if (detail) {
    disk(face - 0.68, 27.85, axis, 0.42, gilt, west, 1.1);
    for (const u of [-3.7, 3.7]) strip(face - 0.52, axis + u - 0.25, axis + u + 0.25, 22.6, 25.9, trim);
    for (const u of [-3.6, -1.2, 1.2, 3.6]) strip(face - 0.58, axis + u - 0.8, axis + u + 0.8, 20.55, 20.95, trim);
    for (const z of [-14.75, 5.55]) {
      strip(face - 0.2, z - 0.6, z + 0.6, 5.6, 9, trim);
      strip(face - 0.24, z - 0.42, z + 0.42, 5.9, 8.6, glass);
    }
    strip(face - 0.8, -18.3, 9.1, -k.under, 1.2, base, true);
  }

  // Portikus podle obrysu OSM: tři oblouky v čele, po jednom na bocích, šikmá nároží. Kolize jen na pilířích a na zdi za ním.
  const pillar = (p: number[]) => solid(p, 7.6, stone);
  pillar([-29.4, -12.1, -28.6, -12.1, -28.6, -10.9, -29.9, -9.8, -30.95, -9.8, -30.9, -10.9]);
  pillar([-29.4, 3.3, -30.9, 1.75, -30.95, 0.5, -29.9, 0.5, -28.6, 2.1, -28.6, 3.3]);
  pillar(rect(-31.2, -29.9, -7.75, -6.9)); pillar(rect(-31.2, -29.9, -2.3, -1.4));
  for (const [z0, z1, spring, crown] of [[-9.8, -7.75, 4.7, 5.75], [-6.9, -2.3, 4.8, 7.05], [-1.4, 0.5, 4.75, 5.7]]) {
    k.arch(-30.5, 0.9, z0, z1, spring, crown, 7.6, plaster);
    const z = (z0 + z1) / 2;
    strip(face - 0.84, z - (z1 - z0) * 0.36, z + (z1 - z0) * 0.36, 0.2, crown - 2, '#4d3e2d');
  }
  for (const [z0, z1] of [[-12.6, -12], [2.8, 3.4]]) {
    // boční oblouk: dvě stojky a záklenek
    box(-26.2, face, z0, z1, -k.under, 7.6, plaster);
    k.add(new THREE.ExtrudeGeometry(new THREE.Shape([[-28.7, 7.6], [-28.7, 4.6], [-28.3, 5.4], [-27.45, 5.8], [-26.6, 5.4], [-26.2, 4.6], [-26.2, 7.6]]
      .map(([x, y]) => new THREE.Vector2(x, y))), { depth: z1 - z0, bevelEnabled: false }).translate(0, 0, z0), plaster);
    k.walls.push({ p: rect(-26.2, face, z0, z1), top: 7.6 });
  }
  k.poly(porchRing(0.12), 7.5, 8.15, stone);
  k.poly(porchRing(0.55), 8.15, 8.55, base);
  if (k.lod < 2) {
    if (detail) for (const z of [-10.35, -7.3, -1.85, 1.1]) k.add(new THREE.CylinderGeometry(0.36, 0.42, 7, 6, 1, true).translate(-31.35, 4, z), stone);
    // střed s nízkým obloukovým štítem, po stranách kuželková balustráda
    const seg = new THREE.Shape([[-3.5, 8.5], [3.5, 8.5], [2.4, 9.5], [1.2, 9.95], [0, 10.1], [-1.2, 9.95], [-2.4, 9.5]].map(([u, y]) => new THREE.Vector2(u, y)));
    k.add(new THREE.ExtrudeGeometry(seg, { depth: 1.1, bevelEnabled: false }).rotateY(west).translate(-30.7, 0, -4.58), base);
    k.add(new THREE.ShapeGeometry(new THREE.Shape([[-2.4, 8.7], [2.4, 8.7], [1.4, 9.4], [0, 9.65], [-1.4, 9.4]].map(([u, y]) => new THREE.Vector2(u, y)))).rotateY(west).translate(-31.84, 0, -4.58), plaster);
    for (const [z0, z1] of [[-11.2, -8.1], [-1, 2]]) {
      box(-31, -30.6, z0, z1, 9.45, 9.65, stone);
      if (detail) for (let z = z0 + 0.4; z < z1 - 0.2; z += 0.66) k.add(new THREE.CylinderGeometry(0.13, 0.17, 0.9, 4, 1, true).translate(-30.8, 9, z), stone);
    }
    for (const [z0, z1] of [[-12.6, -12.2], [3.1, 3.5]]) box(-29.3, face, z0, z1, 8.55, 9.65, stone);
  }

  // Sochy jen jako stojící postavy bez rozpoznatelných tváří a atributů.
  const figure = (x: number, z: number, y: number, h: number, color: string) => k.lod ? k.prism(x, z, h * 0.22, 4, y, y + h, color, h * 0.12) : k.lathe(
    [[0.23, 0], [0.16, 0.45], [0.22, 0.74], [0.09, 0.84], [0, 1]].map(([r, t]) => [r * h, y + t * h] as [number, number]), 4, color, 0, x, z);
  if (k.lod < 2) for (const [x, z, y] of [[-28.6, -12.3, 9.65], [-30.6, -10.9, 9.65], [-31.1, -7.6, 10], [-31.2, -4.58, 10.1], [-31.1, -1.55, 10], [-30.6, 1.75, 9.65], [-28.6, 3.2, 9.65]]) {
    k.box(x, z, 0.7, 0.7, 8.55, y + 0.35, stone);
    figure(x, z, y + 0.35, 2.1, dark);
  }
  if (detail) for (const z of [-13.5, -11.7, 2.3, 4.1]) {
    const top = 36.4 - Math.abs(z - axis) * 0.475;
    k.box(face, z, 0.75, 0.75, top - 0.6, top + 0.7, stone);
    k.add(new THREE.OctahedronGeometry(0.46).translate(face, top + 1.1, z), stone);
    k.spire(face, z, 0.24, 4, top + 1.5, top + 2.2, gilt, 0.9);
  }
  figure(face - 0.2, axis, 36.3, 2.7, dark);
  k.add(new THREE.RingGeometry(1.15, 1.6, detail ? 16 : 8).scale(1, 1.15, 1).rotateY(west).translate(face + 0.05, 37.85, axis), gilt, 0.9);

  // Boky: dvě řady oken s půlkruhem, mezi horními okrové hlavice, v bazilikální stěně ležaté ovály.
  if (k.lod < 2) for (const side of detail ? [-1, 1] : [-1]) {
    const yaw = side === -1 ? Math.PI : 0, run = side === -1 ? -13.1 : 3.6, edge = side === -1 ? -18.25 : 9.05;
    for (const x of [-19.6, -11.7, -3.8, 4.1, 12, 19.9]) {
      if (detail && side < 0) rounded(x, edge + side * 0.03, 12.6, 2.9, 4.6, yaw, trim);
      rounded(x, edge + side * pane, 12.85, 2.35, 4.15, yaw, glass);
      if (side < 0) rounded(x, edge + side * pane, 7.1, 2.1, 3.4, yaw, glass);
      k.add(new THREE.CircleGeometry(0.62, 6).scale(1, 0.76, 1).rotateY(yaw).translate(x, 26.75, run + side * (pane + 0.01)), glass);
      if (detail && side < 0 && x < 19) k.box(x + 3.95, edge, 2, 0.4, 14.9, 16.5, trim);
    }
    k.box(-0.9, edge, 47.8, 0.9, 18, 18.7, trim);
  }

  // Zvonice při severovýchodním nároží: hranol, široká cibule, otevřená lucerna a menší cibule.
  solid(rect(tx - 4.26, tx + 4.26, tz - 4.24, tz + 4.24), belfry);
  for (const y of [20.45, 29]) k.box(tx, tz, 8.95, 8.95, y, y + 1.05, trim);
  if (k.lod < 2) for (const [nx, nz, yaw] of [[-1,0,-Math.PI / 2], [1,0,Math.PI / 2], [0,-1,Math.PI], [0,1,0]]) {
    rounded(tx + nx * 4.30, tz + nz * 4.28, 21.9, 3.3, 6.3, yaw, trim);
    rounded(tx + nx * 4.33, tz + nz * 4.31, 22.1, 2.65, 5.65, yaw, glass);
  }
  const sides = [12, 8, 8][k.lod];
  k.lathe([[3.65,30],[4.0,31.0],[3.85,32.45],[3.12,33.55],[1.84,34.65],[1.42,35.6]], sides, copper, 0.3, tx, tz);
  // Štíhlejší lucerna: horní a spodní prstenec s podpěrami v siluetě i z dálky.
  k.prism(tx, tz, 1.73, 8, 35.6, 36.13, copper, 1.72, 0.3);
  for (let i = 0; i < (detail ? 6 : 4); i++) {
    const a = i * Math.PI / (detail ? 3 : 2);
    k.box(tx + 1.26 * Math.cos(a), tz + 1.26 * Math.sin(a), 0.4, 0.4, 36, 39.05, copper, 0.3);
  }
  k.lathe([[1.71,39],[1.58,39.6],[1.38,40.45],[1.59,41.25],[0.84,42.4],[0.22,43.5]], sides, copper, 0.3, tx, tz);
  k.box(tx, tz, 0.18, 0.18, 43.4, tower, stone);
  k.box(tx, tz, 1.1, 0.16, tower - 1.1, tower - 0.89, stone);
  k.prism(tx, tz, 0.33, 6, 43.6, 44.12, gilt, 0.28, 0.9);
  // Sanktusník v hřebeni je menší než zvonice, i v panoramatu.
  k.prism(15.6, axis, 0.96, 6, 35.1, 38.3, copper, 0.75, 0.3);
  k.lathe([[0.94,38.2],[0.85,39.25],[0.31,40.05],[0.08,41.65]], k.lod ? 6 : 8, copper, 0.3, 15.6, axis);
}

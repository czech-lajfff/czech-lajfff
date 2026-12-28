// Španělská synagoga (1868). Lokální +z míří na Dušní; půdorysy od země jsou také kolizní.
import * as THREE from 'three';
import type { TowerKit } from './towerModels';
import type { Plane } from './josefovPlan';
import { mass } from './josefovSynagogues';

const plaster = '#eae4d8', stone = '#dcd4c5', sill = '#8f887c', ochre = '#d9ae78', bronze = '#5c5750', shaft = '#8e8379';
const glass = '#4a4c47', copperRoof = '#73857e', copper = '#6e9a80';
const BODY: readonly (readonly [readonly number[], readonly Plane[]])[] = [
  [[-5.75, 11.4, -5.5, -11.3, 5.25, -11.4, 5.75, -7.6, 5.75, 11.4], [[-5.75, 11.4, -5.5, -11.3, 18.9, 0.7], [5.75, 11.4, 5.75, -11.4, 18.9, 0.7], [5.75, 10.7, -5.75, 10.7, 18.9, 0.69]]],
  [[-11.1, 5.5, -11.05, -5.65, -5.4, -5.7, -5.4, 5.5], [[-11.1, 5.5, -5.4, 5.5, 15.5, 0.5], [-11.05, -5.65, -5.4, -5.7, 15.4, 0.5]]],
  [[5.4, 5.5, 5.4, -5.8, 11.1, -5.8, 10.8, 5.5], [[5.4, 5.5, 10.8, 5.5, 15.5, 0.5], [5.4, -5.8, 11.1, -5.8, 15.5, 0.5]]],
  [[-11.13, 11.4, -11.1, 5.5, -5.4, 5.5, -5.4, 11.4], [[-11.1, 11.4, -11.1, 5.5, 14.4, 0.12]]],
  [[5.4, 11.4, 5.4, 5.5, 10.8, 5.5, 10.69, 11.4], [[10.8, 11.4, 10.8, 5.5, 15.4, 0]]],
  [[5.2, -5.8, 5.2, -7.61, 9.93, -7.51, 9.99, -5.8], [[5.2, -7.61, 9.93, -7.51, 12, 0]]],
  [[-8.3, -5.6, -8.25, -7.04, -7.02, -8.52, -5.44, -8.52, -5.4, -5.6], [[-8.3, -5.6, -8.25, -7.04, 17.1, 0.4], [-7.02, -8.52, -5.44, -8.52, 17.1, 0.45]]],
];
// výšky křídel ze snímků proti římse krajního pole (15,6 m)
const wings = [
  { top: 5.9, p: [-19.2, 10.93, -15.02, 11.05, -14.99, 5.27, -17.61, 5.23, -19.2, 4.92] },
  { top: 11.3, p: [-14.99, 10.64, -11.07, 10.89, -11.1, 4.66, -15.02, 4.73, -17.46, 4.76, -17.61, 5.23, -14.99, 5.27] },
];

export function spanishSynagogue(k: TowerKit): void {
  // Tři hmoty podle střech v IPR 3D: vysoký střed se sedlem, nižší křídla s příčným hřebenem a věžička u zadního schodiště.
  // Výšky jsou nad patou modelu (`datum` 2,9 m).
  for (const [p, roof] of BODY) mass(k, { p, roof }, plaster, copperRoof, 0);
  for (const { p, top } of wings) {
    k.poly(p, -k.under, top, plaster);
    k.wall(p, top);
  }
  // Kupole je především vnitřní; nad valbou je jen nízké zakončení ve stopě
  // světlého osmibokého útvaru z ortofota. Profil je přibližný.
  const profile = (x: number, z: number, points: [number, number][], sides: number, color: string) => {
    k.add(new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), sides).translate(x, 0, z), color);
  };
  profile(0, 0.5, [[1.5, 21.6], [1.5, 22.7], [1.3, 23], [0.7, 23.3], [0, 23.4]],
    k.lod === 0 ? 12 : 8, '#b2b5ae');

  // Tři pole: střední rizalit a krajní pole se samostatnou korunou a pruhy.
  const bays = [
    { x: -8.18, z: 11.45, w: 5.62, top: 15.6 },
    { x: -0.18, z: 11.66, w: 10.4, top: 20.1 },
    { x: 7.76, z: 11.45, w: 5.48, top: 15.6 },
  ];
  for (const { x, z, w, top } of bays) {
    k.box(x, z - 0.34, w, 0.67, -k.under, top, plaster);
    k.box(x, z - 0.4, w + 0.35, 1.16, top - 0.48, top, stone);
  }
  // nárožní věžičky: krakorec, tubus, arkádová římsa, užší nástavec a měděná báň s hrotem
  for (const x of [-5.14, 4.78]) {
    const z = 11.67;
    k.prism(x, z, 0.5, 6, k.lod ? 15.2 : 15.9, k.lod ? 21.2 : 18.7, plaster);
    if (!k.lod) { k.prism(x, z, 0.1, 6, 14.9, 15.9, stone, 0.66); k.prism(x, z, 0.52, 6, 18.7, 19.2, stone, 0.74); k.prism(x, z, 0.72, 6, 19.2, 20.2, plaster); k.prism(x, z, 0.42, 6, 20.2, 21.3, plaster); k.spire(x, z, 0.06, 3, 22.5, 23.7, sill); }
    profile(x, z, [[0.4, 21.2], [0.62, 21.65], [0.55, 22.1], [0.2, 22.45], [0, 22.7]], [10, 8, 6][k.lod], copper);
  }
  if (k.lod === 2) return;

  const panel = (x: number, y: number, z: number, w: number, h: number, color: string, a = 0, angle = 0) =>
    k.add(new THREE.PlaneGeometry(w, h).rotateZ(angle).translate(x, y, z).rotateY(a), color);

  // Podkova sahá pod osu oblouku; svislá část navazuje přesně v krajních bodech.
  const start = -Math.PI * 0.17, span = Math.PI - 2 * start;
  const arc = (x: number, y: number, z: number, r: number, rim: number, color: string, a = 0) =>
    k.add(new THREE.RingGeometry(r, r + rim, k.lod ? 6 : 12, 1, start, span).translate(x, y, z).rotateY(a), color);
  function windowAt(x: number, foot: number, z: number, r: number, stem: number, a = 0, rim = stone) {
    const neck = r * Math.cos(start), spring = foot + stem;
    const glassShape = new THREE.Shape();
    glassShape.moveTo(-neck, 0);
    glassShape.lineTo(neck, 0);
    glassShape.lineTo(neck, stem + r * Math.sin(start));
    glassShape.absarc(0, stem, r, start, start + span, false);
    glassShape.closePath();
    k.add(new THREE.ShapeGeometry(glassShape, k.lod ? 4 : 7).translate(x, foot, z).rotateY(a), glass);
    arc(x, spring, z + 0.012, r, rim === stone ? 0.16 : 0.34, rim, a);
    panel(x, foot - 0.07, z + 0.026, 2 * r + 0.45, 0.14, sill, a);
    if (!k.lod) {
      for (const side of [-1, 1]) {
        const col = x + side * (neck + 0.09), h = stem + (r + 0.08) * Math.sin(start);
        panel(col, foot + h / 2, z + 0.02, 0.16, h, rim === stone ? stone : shaft, a);
        panel(col, foot + h, z + 0.024, 0.31, 0.14, sill, a);
      }
    }
  }

  /** cimbuří: řada stupňovitých zubů jako jedna deska viděná z ulice */
  const merlons = (x0: number, z0: number, x1: number, z1: number, y: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.round(len / 0.78), pitch = len / n, v: number[] = [];
    for (let i = 0; i < n; i++) for (const [half, tip, a, b] of [[0.33, 0.33, 0, 0.3], [0.21, 0.07, 0.3, 0.78]]) {
      const c = (i + 0.5) * pitch, at = (u: number, h: number) => [x0 + (x1 - x0) * u / len, y + h, z0 + (z1 - z0) * u / len], q = [at(c - half, a), at(c + half, a), at(c + tip, b), at(c - tip, b)];
      v.push(...[q[0], q[1], q[2], q[0], q[2], q[3]].flat());
    }
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals(); k.add(g, ochre);
  };
  for (const { x, z, w, top } of bays) {
    const center = w > 8;
    const band = z + 0.08;
    for (const [y, h, color] of [[0.8, 1.06, stone], [1.47, 0.21, sill], [6.72, 0.62, ochre], [7.25, 0.24, sill], [top - 0.78, 0.26, ochre]] as const) panel(x, y, band, w, h, color);
    for (const dx of center ? [-2.77, 0, 2.77] : [0]) {
      windowAt(x + dx, 2.12, band, 0.72, 2.6);
      windowAt(x + dx, 8, band, center ? 0.82 : 0.76, 3, 0, ochre);
      if (center) panel(x + dx, 13, band + 0.01, 2.2, 0.5, ochre);
    }
    // slepý oblouk pole, okrové cvikly nad ním a v lunetě středního pole
    const r = (w - 0.9) / 2, spring = center ? 12.2 : 11.3;
    k.add(new THREE.RingGeometry(r - 0.24, r, k.lod ? 8 : 16, 1, 0, Math.PI).translate(x, spring, band), stone);
    for (const e of [-1, 1]) {
      const s = new THREE.Shape(), h = center ? 1.7 : 0.9; s.moveTo(e * (r - 0.05), spring + r + 0.15); s.lineTo(e * (r - 0.05), spring + r + 0.15 - h); s.lineTo(e * (r - 0.05 - h * 1.25), spring + r + 0.15); s.closePath();
      k.add(new THREE.ShapeGeometry(s).translate(x, 0, band + 0.01), ochre);
      if (!center) continue;
      const l = new THREE.Shape(); l.moveTo(e * 1.75, 13.6); l.lineTo(e * 4, 13.6); l.lineTo(e * 3.3, 14.9); l.lineTo(e * 2.2, 15.9); l.lineTo(e * 1.75, 15.9); l.closePath(); k.add(new THREE.ShapeGeometry(l).translate(x, 0, band + 0.01), ochre);
    }
    if (center) {
      // Zjednodušený bronzový čtyřlist s deskami, bez nápisu a kopie konkrétního reliéfu.
      const y = 15.1;
      for (const [u, v] of [[0, 0.85], [0, -0.85], [0.85, 0], [-0.85, 0]]) k.add(new THREE.CircleGeometry(0.66, k.lod ? 6 : 10).translate(x + u, y + v, band + 0.027), bronze);
      panel(x, y, band + 0.035, 1.9, 1.9, bronze);
      if (!k.lod) for (const dx of [-0.36, 0.36]) panel(x + dx, y, band + 0.05, 0.56, 1.3, '#777067');
    }
    if (!k.lod) {
      for (const [y, d] of [[1.46, 0.26], [7.38, 0.34]]) k.box(x, z + 0.08, w + 0.1, d, y, y + 0.16, y > 7 ? sill : stone);
      merlons(x - w / 2, z + 0.14, x + w / 2, z + 0.14, top);
      if (center) for (let u = -w / 2 + 0.75; u < w / 2 - 0.5; u += 0.56) panel(x + u, top - 1.3, band + 0.02, 0.34, 0.6, '#b9b0a0');
      // okrové výplně přízemních pilastrů a dvojice tmavých sloupků po stranách oken v patře
      for (const side of [-1, 1]) {
        if (!center) panel(x + side * (w / 2 - 0.4), 4.15, band + 0.024, 0.62, 3.9, ochre);
        for (const o of center ? [0.42] : [0.3, 0.95]) { const col = x + side * (w / 2 - o); panel(col, 9.5, band + 0.03, 0.2, 2.9, shaft); panel(col, 11.05, band + 0.035, 0.36, 0.3, bronze); }
      }
    }
  }
  if (!k.lod) {
    // cimbuří bočního pole a obou nižších křídel, sdružené okno vyššího křídla a portál nižšího
    merlons(-11.0, 5.6, -11.0, 11.6, 15.6); merlons(-15, 10.75, -11.1, 10.95, 11.3); merlons(-15.02, 4.8, -15.02, 10.7, 11.3); merlons(-19.2, 11, -15, 11.1, 5.9); merlons(-19.25, 4.9, -19.25, 11, 5.9);
    // líce vyššího levého křídla: sokl se stejným pásem stone jako hlavní průčelí, tenká římsa stone pod cimbuřím a menší přízemní okno
    const wx0 = -14.99, wz0 = 10.64, wx1 = -11.07, wz1 = 10.89, wLen = Math.hypot(wx1 - wx0, wz1 - wz0), wYaw = -Math.atan2(wz1 - wz0, wx1 - wx0);
    const wX = (wx0 + wx1) / 2, wZ = (wz0 + wz1) / 2, wNx = -(wz1 - wz0) / wLen, wNz = (wx1 - wx0) / wLen;
    const wBand = (y: number, h: number, color: string, off = 0.03) => k.add(new THREE.PlaneGeometry(wLen, h).rotateY(wYaw).translate(wX + wNx * off, y, wZ + wNz * off), color);
    const wLedge = (y0: number, y1: number, color: string, proj: number) => k.add(new THREE.BoxGeometry(wLen, y1 - y0, proj * 2).rotateY(wYaw).translate(wX, (y0 + y1) / 2, wZ), color);
    wBand(0.8, 1.06, stone); wLedge(1.46, 1.62, stone, 0.13); wLedge(11.08, 11.28, stone, 0.1);
    windowAt(-13, 1.78, 10.86, 0.57, 2.06);
    panel(-13, 8.7, 10.9, 1.9, 2.1, stone); for (const o of [-0.42, 0.42]) windowAt(-13 + o, 7.9, 10.93, 0.27, 1);
    windowAt(-17.1, 0.1, 11.06, 0.95, 2.5, 0, ochre);
  }

  // Severní stěna k Vězeňské: podkovová okna a vodorovný pás nad soklem.
  const a = -Math.PI / 2;
  for (const x of [-3.4, -0.35, 2.7]) windowAt(x, 7.8, 11.16, 0.76, 2.8, a);
  panel(-0.2, 6.38, 11.16, 9.1, 0.35, ochre, a);
}

// Reprezentativní jednotky na páteřních linkách PID, nikoli soupis skutečných oběhů.
import * as THREE from 'three';
import { ColorGeo, type XZ } from '../vehicles/colorGeo';
import { TRAIN_CAR, type Lod } from './models';

export type CommuterFamily = 'doubleDeck' | 'singleDeck';
type End = 'head' | 'mid' | 'tail';
export function commuterFamily(short: string): CommuterFamily | undefined {
  if (['S1', 'R41', 'S4'].includes(short)) return 'singleDeck';
  if (['S2', 'S7', 'S9'].includes(short)) return 'doubleDeck';
}

export function commuterCar(family: CommuterFamily, end: End, lod: Lod) {
  const g = new ColorGeo(), twin = family === 'doubleDeck', half = TRAIN_CAR / 2;
  const silver = twin ? '#e5e9ec' : '#c9cbcd', accent = twin ? '#257cbb' : '#dd342e';
  const glass = '#354851', roof = twin ? 4.65 : 3.95;
  // Řezy skříní: záď vloženého vozu je kolmá; obě krajní kabiny se směrem vzhůru sklánějí.
  const contour = (w: number, setback: number): XZ[] => {
    const points: XZ[] = [];
    for (const dir of [-1, 1]) {
      const cab = dir === (end === 'head' ? 1 : end === 'tail' ? -1 : 0);
      if (cab) points.push([dir*w, dir*(half-1.6)], [dir*(w-0.42), dir*(half-setback)],
        [-dir*(w-0.42), dir*(half-setback)], [-dir*w, dir*(half-1.6)]);
      else points.push([dir*w, dir*half], [-dir*w, dir*half]);
    }
    return points;
  };
  const lower = contour(1.40, 0), belt = contour(1.44, 0.06), upper = contour(1.41, 0.66);
  g.loft(lower, 0.65, belt, 1.65, silver, false);
  g.loft(belt, 1.65, upper, 3.35, twin ? accent : silver, false);
  g.loft(upper, 3.35, contour(1.21, 1.0), roof, silver);
  // Pole jen na vnějším plášti: zblízka jednotlivá okna, z dálky souvislé pásy.
  function panel(side: number, z: number, y: number, len: number, height: number, color: string, x: number) {
    const p = new THREE.PlaneGeometry(len, height);
    // Horní patro sleduje sklon střechy; tabule skla nesmějí viset vedle skříně.
    const slope = twin && y > 3.35 ? 0.20 / (roof - 3.35) : 0;
    p.rotateX(-Math.atan(slope)).rotateY(side*Math.PI/2)
      .translate(side*(x - slope*(y-3.35)), y, z);
    g.add(p, color);
  }
  for (const side of [-1, 1]) {
    if (!twin) panel(side, 0, 2.26, 21.8, 1.21, '#282e34', 1.442);
    // Boční okno stanoviště za šikmým čelem a dvojice svislých barevných polí.
    if (!lod && end !== 'mid') panel(side, end === 'head' ? 10.83 : -10.83, 2.65, 1.16, 0.94, glass, 1.447);
    const row = (y: number, height: number, x: number) => {
      const n = lod === 0 ? 8 : 1;
      for (let i=0; i<n; i++) panel(side, ((i+0.5)/n-0.5)*16, y, 16/n-(lod ? 0 : 0.23), height, glass, x);
    };
    row(twin ? 1.45 : 2.26, twin ? 0.78 : 1.05, 1.447);
    if (twin) row(3.76, 0.76, 1.416);
    for (const z of [-9.1, 9.1]) {
      panel(side,z,twin ? 1.94 : 2.23,1.65,twin ? 2.52 : 3.16,accent,1.45);
      if (!lod) for (const dz of [-0.39,0.39]) panel(side,z+dz,2.34,0.67,0.83,glass,1.456);
    }
  }
  for (const z of [-9,9]) g.box(2.35,0.66,2.9,0,0.42,z,'#34393e');
  if (end !== 'mid') {
    const dir = end === 'head' ? 1 : -1;
    // Sklo na šikmé rovině čela, nikoliv volný kvádr před vozem.
    const face = (y: number, w: number, h: number, color: string, x=0) => {
      const z = half - 0.06 - (y-1.65)*0.60/1.70 + 0.012;
      const p = new THREE.PlaneGeometry(w,h);
      p.rotateX(-Math.atan2(0.60,1.70)).rotateY(dir===1 ? 0 : Math.PI).translate(x,y,dir*z);
      g.add(p,color);
    };
    if (!lod) g.box(1.75,0.22,0.15,0,0.76,dir*(half-0.01), '#dcab34');
    face(2.78,1.85,1.04,glass);
    if (!lod) for (const x of [-0.82,0.82]) face(1.85,0.29,0.16,dir===1 ? '#fff1c3' : '#bd262b',x);
    if (end==='head' && !lod) {
      g.bar([0,roof,6],[0,roof+0.54,4.9],0.08,'#35393b');
      g.bar([0,roof+0.54,4.9],[0,roof+0.93,6.32],0.07,'#35393b');
      g.box(1.42,0.07,0.12,0,roof+0.93,6.32,'#35393b');
    }
  }
  return g.build();
}

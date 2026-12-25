import * as THREE from 'three';
import { coloredBox, mergeColored } from './models';
import type { CruiseKind } from './cruiseCalendar';

const IVORY = '#f1eee1', RED = '#9c3029', DECK = '#9b7e5d', DARK = '#282d2e';
const GLASS = '#405763', TRIM = '#e9e9df', GREEN = '#559c72';
type Pt = [number, number, number];
type Parts = THREE.BufferGeometry[];

export const CRUISE_SIZE = {
  vysehrad: { length: 62, beam: 6.2, overallBeam: 10.5, wheel: 1.65, axleY: 0.96, funnelY: 6.05, funnelZ: 1.6 },
  vltava: { length: 53.46, beam: 5.1, overallBeam: 9.1, wheel: 1.46, axleY: 0.87, funnelY: 5.55, funnelZ: 0.8 },
  modern: { length: 34, beam: 7.4 },
} as const;

function paint(geo: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  const c = new THREE.Color(color), arr = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < arr.length; i += 3) c.toArray(arr, i);
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

/** Plochy každého odstínu se spojí do jedné geometrie lodi; quady mají ploché normály. */
class Panels {
  private positions: number[] = [];
  constructor(private parts: Parts, private color: string) {}
  tri(a: Pt, b: Pt, c: Pt) { this.positions.push(...a, ...b, ...c); }
  quad(a: Pt, b: Pt, c: Pt, d: Pt) { this.tri(a, b, c); this.tri(a, c, d); }
  finish() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    g.computeVertexNormals();
    this.parts.push(paint(g, this.color));
  }
}

/** Zúžená příď, oblá záď, linka ponoru a lehce zvednuté boky na koncích. */
function hull(parts: Parts, length: number, beam: number, modern: boolean, lod: number): void {
  // Podíl délky od zádi k přídi, podíl šířky a zvednutí paluby.
  const stations = lod === 2
    ? [[-1, .14, .12], [-.72, .91, .02], [-.4, 1, 0], [.51, 1, 0], [.83, .68, .15], [1, .01, .35]]
    : [[-1, modern ? .58 : .07, .17], [-.96, .54, .12], [-.86, .8, .06], [-.69, .95, .02], [-.41, 1, 0],
      [.25, 1, 0], [.55, .97, .04], [.73, .8, .12], [.9, .45, .26], [1, .01, .43]];
  const rings = [[-.65, .71], [.18, .94], [.37, .98], [1.32, 1], [1.44, 1.02]];
  const colors = [modern ? '#283b47' : '#642b29', modern ? '#394c55' : RED, modern ? '#273943' : IVORY, modern ? '#395965' : RED];
  const pt = (i: number, j: number, side: number): Pt => {
    const [z, w, sheer] = stations[i], [y, flare] = rings[j];
    return [side * w * flare * beam / 2, y + sheer * Math.max(0, y) / 1.44, z * length / 2];
  };
  for (let j = 0; j < rings.length - 1; j++) {
    const face = new Panels(parts, colors[j]);
    for (let i = 0; i < stations.length - 1; i++) {
      face.quad(pt(i,j,1), pt(i,j+1,1), pt(i+1,j+1,1), pt(i+1,j,1));
      face.quad(pt(i,j,-1), pt(i+1,j,-1), pt(i+1,j+1,-1), pt(i,j+1,-1));
    }
    for (const [i, side] of [[0, -1], [stations.length - 1, 1]]) {
      face.quad(pt(i,j,side), pt(i,j+1,side), pt(i,j+1,-side), pt(i,j,-side));
    }
    face.finish();
  }
  const deck = new Panels(parts, modern ? '#a99680' : DECK), top = rings.length - 1;
  for (let i = 0; i < stations.length - 1; i++) deck.quad(pt(i,top,-1), pt(i+1,top,-1), pt(i+1,top,1), pt(i,top,1));
  deck.finish();
}

function cabin(parts: Parts, w: number, start: number, end: number, y: number, h: number, count: number, lod: number, roof: string, modern = false) {
  const len = end - start, z = (end + start) / 2;
  coloredBox(parts, w, h, len, 0, y + h / 2, z, IVORY);
  coloredBox(parts, w + .23, .14, len + .28, 0, y + h, z, roof);
  const win = new Panels(parts, GLASS);
  const y0 = y + h * (modern ? .18 : .28), y1 = y + h * .88;
  const n = lod === 2 ? 1 : count, stride = (len - .5) / n;
  const pad = lod === 2 ? .015 : modern ? .055 : .13;
  for (const s of [-1, 1]) {
    const x = s * (w / 2 + .008), zz = (len / 2 + .008) * s + z;
    for (let i = 0; i < n; i++) {
      const a = start + .25 + stride * (i + pad), b = start + .25 + stride * (i + 1 - pad);
      const q: [Pt, Pt, Pt, Pt] = [[x,y0,a],[x,y1,a],[x,y1,b],[x,y0,b]];
      if (s === 1) win.quad(...q); else win.quad(q[3], q[2], q[1], q[0]);
    }
    const panes = lod === 2 ? 1 : 3;
    for (let i = 0; i < panes; i++) {
      const a = s * (w * ((i + .09) / panes - .5)), b = s * (w * ((i + .91) / panes - .5));
      win.quad([a,y0,zz], [b,y0,zz], [b,y1,zz], [a,y1,zz]);
    }
  }
  win.finish();
}

function rail(parts: Parts, w: number, a: number, b: number, y: number, color: string): void {
  for (const x of [-w / 2, w / 2]) {
    for (const h of [.45, .92]) coloredBox(parts, .045, .045, b - a, x, y + h, (a + b) / 2, h > .8 ? color : TRIM);
    const n = Math.ceil((b - a) / 2.4);
    for (let i = 0; i <= n; i++) coloredBox(parts, .037, .94, .037, x, y + .47, a + (b - a) * i / n, TRIM);
  }
  coloredBox(parts, w, .045, .045, 0, y + .92, a, color);
}

function drum(parts: Parts, r0: number, r1: number, h: number, x: number, y: number, z: number, sides: number, color: string) {
  parts.push(paint(new THREE.CylinderGeometry(r1, r0, h, sides).translate(x, y, z), color));
}

function wheelHouses(parts: Parts, beam: number, overallBeam: number, radius: number, y: number, lod: number): void {
  const envelope = new THREE.Shape();
  // Odhalené dolní výřezy, rozšířený oblý kryt bočního kolesa.
  envelope.moveTo(-2.2 * radius, y - .12);
  for (const [x, yy] of [[-1.6,-.12],[-1.28,.25],[1.28,.25],[1.6,-.12],[2.2,-.12],[2.13,.91],
    [1.58,1.04],[1.14,1.43],[.63,1.59],[-.63,1.59],[-1.14,1.43],[-1.58,1.04],[-2.13,.91]]) {
    envelope.lineTo(x * radius, y + yy * radius);
  }
  for (const side of [-1, 1]) {
    const outer = overallBeam / 2, span = (overallBeam - beam) / 2;
    const x = side * (outer - span / 2);
    // Vnější kryt před kolem, čelní zástěrky u jeho konců.
    const g = new THREE.ExtrudeGeometry(envelope, { depth: .13, bevelEnabled: false });
    parts.push(paint(g.rotateY(-Math.PI / 2).translate(side * (outer - .065) + .065, 0, 0), IVORY));
    coloredBox(parts, span, .14, 3.2 * radius, x, y + 1.43 * radius, 0, GREEN);
    for (const z of [-1.84 * radius, 1.84 * radius]) coloredBox(parts, span, 1.04, .13, x, y + .55, z, IVORY);
    for (const z of [-1.9 * radius, 1.9 * radius]) coloredBox(parts, .04, .075, .58, side * (outer + .015), y + .08, z, RED);
    if (lod < 2) coloredBox(parts, .04, .075, 2.45 * radius, side * (outer + .015), y + .36 * radius, 0, RED);
  }
}

export function cruiseHull(kind: CruiseKind, lod: number): THREE.BufferGeometry {
  const parts: Parts = [], size = CRUISE_SIZE[kind];
  hull(parts, size.length, size.beam, kind === 'modern', lod);
  if (kind === 'modern') {
    // Současná nízká dvoupalubová loď s dlouhými tmavými pásy oken a nekrytou zádí.
    cabin(parts, 6.65, -11.9, 12.6, 1.43, 2.34, 12, lod, '#d4dae0', true);
    cabin(parts, 4.1, 7.7, 11.9, 3.77, 1.58, 2, lod, '#d1dce0', true);
    if (lod === 0) {
      rail(parts, 6.2, -11.7, 7.5, 3.81, '#c6d6dc');
      for (const x of [-1.9, 1.9]) for (const z of [-11.8, -9.8, -7.8]) {
        coloredBox(parts, 1.25, .48, .43, x, 4.02, z, '#4d6067');
      }
    }
  } else {
    const spec = CRUISE_SIZE[kind], large = kind === 'vysehrad';
    const bowCab = large ? 12.3 : 10.2, sternCab = large ? -25.7 : -19.2;
    cabin(parts, spec.beam - .40, -4.5, bowCab, 1.45, 2.02, large ? 7 : 6, lod, GREEN);
    if (large) cabin(parts, spec.beam - .57, sternCab, -4.3, 1.45, 2.08, 11, lod, GREEN);
    else {
      // Částečně krytá, ale po stranách otevřená paluba Vltavy.
      const awning = '#559a8b', w = spec.beam - .52;
      coloredBox(parts, w, .15, -4.3 - sternCab, 0, 3.38, (sternCab - 4.3) / 2, awning);
      for (const x of [-w / 2 + .14, w / 2 - .14]) for (const z of lod === 0 ? [sternCab, -15.5, -12, -8.5, -4.5] : [sternCab, -4.5]) {
        coloredBox(parts, .11, 1.92, .11, x, 2.4, z, TRIM);
      }
    }
    cabin(parts, large ? 2.85 : 2.35, 3.5, 6.65, 3.52, 1.32, 2, lod, GREEN);
    drum(parts, .44, .36, spec.funnelY - 3.46, 0, (spec.funnelY + 3.46) / 2, spec.funnelZ, lod === 0 ? 12 : 7, large ? '#a3a2a4' : '#303238');
    drum(parts, .385, .38, .37, 0, spec.funnelY - .51, spec.funnelZ, lod === 0 ? 12 : 7, '#ac332b');
    drum(parts, .385, .385, .16, 0, spec.funnelY - .08, spec.funnelZ, lod === 0 ? 12 : 7, DARK);
    wheelHouses(parts, spec.beam, spec.overallBeam, spec.wheel, spec.axleY, lod);
    if (lod < 2) {
      const ports = new Panels(parts, '#35434a');
      // Černé obdélníkové průzory těsně pod palubou v široké prostřední části trupu.
      for (const s of [-1, 1]) for (const z of [-spec.length * .19, -spec.length * .135, -.078 * spec.length, .075 * spec.length, .125 * spec.length, .18 * spec.length, .235 * spec.length]) {
        const x = s * (spec.beam * .496 + .014);
        const a: Pt = [x, .66, z - .48], b: Pt = [x, 1.04, z - .48], c: Pt = [x, 1.04, z + .48], d: Pt = [x, .66, z + .48];
        if (s === 1) ports.quad(a,b,c,d); else ports.quad(d,c,b,a);
      }
      ports.finish();
    }
    if (lod === 0) {
      rail(parts, spec.beam - .9, bowCab + .1, spec.length / 2 - 4.7, 1.64, RED);
      rail(parts, spec.beam - 1, sternCab + 1, -3.2, large ? 3.56 : 1.52, RED);
      rail(parts, spec.beam - 1, -3.6, 11.4, 3.53, RED);
      for (const z of [spec.length * .37, -spec.length * .43]) {
        drum(parts, .051, .027, 2.12, 0, 2.78, z, 5, TRIM);
        coloredBox(parts, .11, .38, .68, 0, 3.55, z - .34, RED);
      }
      for (const zz of [bowCab + 1.1, sternCab - .25]) for (const x of [-.85, .85]) {
        drum(parts, .18, .16, .33, x, 1.78, zz, 7, DARK);
      }
    }
  }
  return mergeColored(parts);
}

/** Obě kolesa na společné ose X: jeden pohyblivý díl, ne dvě instance na loď. */
export function cruisePaddles(kind: 'vysehrad' | 'vltava'): THREE.BufferGeometry {
  const parts: Parts = [], { overallBeam, wheel: r } = CRUISE_SIZE[kind];
  const blades = kind === 'vysehrad' ? 8 : 10;
  for (const x of [-overallBeam / 2 + .72, overallBeam / 2 - .72]) {
    for (const off of [-.42, .42]) {
      const rim = new THREE.RingGeometry(r * .83, r, 12).rotateY(off > 0 ? Math.PI / 2 : -Math.PI / 2).translate(x + off, 0, 0);
      parts.push(paint(rim, '#42332e'));
    }
    for (let i = 0; i < blades; i++) {
      const a = i / blades * Math.PI * 2;
      parts.push(paint(new THREE.BoxGeometry(1.0, .30, .11).translate(0, r * .86, 0).rotateX(a).translate(x, 0, 0), '#66473b'));
      parts.push(paint(new THREE.BoxGeometry(.09, r * .85, .09).translate(0, r * .45, 0).rotateX(a).translate(x, 0, 0), DARK));
    }
  }
  return mergeColored(parts);
}

/** Záporná červená je značka pro kouř, ne další materiál či průchod. */
export function steamPuff(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const c = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < c.length; i += 3) c[i] = -1;
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

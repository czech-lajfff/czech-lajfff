// Vlastní modely jídla a pití do ruky. Počátek je střed úchopu (u tácku střed dna), +y nahoru, +x podél klobásy; rozměry podle
// player/snackPose.ts. Tvar se mění po soustech, proto se staví znovu pro zbývající díl `left`.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 as mulberry } from '../core/util';
import type { SnackItem } from '../player/snackPose';

const c = new THREE.Color(), dark = new THREE.Color();
type Tint = (x: number, y: number, z: number, i: number) => THREE.Color;
function paint(g: THREE.BufferGeometry, tint: string | Tint): THREE.BufferGeometry {
  const p = g.getAttribute('position'), col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) (typeof tint === 'string' ? c.set(tint) : tint(p.getX(i), p.getY(i), p.getZ(i), i)).toArray(col, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g.index ? g : g.setIndex(Array.from({ length: p.count }, (_, i) => i));
}
const lathe = (profile: [number, number][], seg: number) => new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg);

/** papírový kelímek: `bottom` a `top` = výška dna a okraje, `r0` a `r1` = poloměr dna a okraje */
function cup(bottom: number, top: number, r0: number, r1: number, left: number, drink: string, wall: Tint, seg: number): THREE.BufferGeometry[] {
  const h = top - bottom, rows = 12, at = (y: number) => r0 + (r1 - r0) * (y - bottom) / h;
  const outside: [number, number][] = [[0, bottom + 0.003], [r0 - 0.002, bottom + 0.003], [r0 - 0.002, bottom]];
  for (let i = 0; i <= rows; i++) { const y = bottom + (h - 0.003) * i / rows; outside.push([at(y), y]); }
  // rolovaný okraj
  const lip: [number, number][] = [[r1, top - 0.004], [r1 + 0.0018, top - 0.002], [r1, top], [r1 - 0.0018, top - 0.002]];
  const surface = bottom + 0.006 + (h - 0.018) * left;
  const inside: [number, number][] = [[r1 - 0.0018, top - 0.002], [at(surface) - 0.0015, surface]];
  const out = [paint(lathe(outside, seg), wall), paint(lathe(lip, seg), '#f3ede1')];
  if (left > 0) out.push(paint(lathe(inside, seg), '#e9e1d2'), paint(new THREE.CircleGeometry(at(surface) - 0.0012, seg).rotateX(-Math.PI / 2).translate(0, surface, 0), drink));
  else out.push(paint(lathe([[r1 - 0.0018, top - 0.002], [r0 - 0.0015, bottom + 0.004], [0, bottom + 0.004]], seg), (_x, y) => c.set('#e9e1d2').lerp(dark.set(drink), y < bottom + 0.012 ? 0.45 : 0)));
  return out;
}

/** svinuté těsto s cukrem: spodek v papírovém ubrousku, dutý střed, nahoře okousaný okraj */
function chimney(left: number, fine: boolean): THREE.BufferGeometry[] {
  const bottom = -0.022, top = 0.035 + (0.108 - 0.035) * left, seg = fine ? 40 : 18, rows = Math.max(3, Math.round((top - bottom) / (fine ? 0.0026 : 0.007)));
  const r = mulberry(5), bitten = left < 1, jag = Array.from({ length: seg }, () => (bitten ? r() * 0.009 : 0)), parts: THREE.BufferGeometry[] = [];
  const shell = (inner: boolean) => {
    const g = new THREE.CylinderGeometry(1, 1, 1, seg, rows, true), p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const row = Math.floor(i / (seg + 1)), k = i % (seg + 1), a = k / seg * Math.PI * 2, y = Math.min(bottom + (top - bottom) * (1 - row / rows), top - jag[k % seg]);
      // pramen těsta stoupá o 17 mm na otáčku
      const coil = Math.abs(Math.sin(((y - bottom) / 0.017 - k / seg) * Math.PI));
      const rad = inner ? 0.0215 : 0.0275 + 0.0075 * Math.sqrt(coil);
      p.setXYZ(i, Math.sin(a) * rad, y, Math.cos(a) * rad);
    }
    if (inner) for (let i = 0, x = g.index!; i < x.count; i += 3) { const b = x.getX(i + 1); x.setX(i + 1, x.getX(i + 2)); x.setX(i + 2, b); }
    g.computeVertexNormals();
    const sugar = mulberry(11);
    return paint(g, (x, y, z) => {
      if (inner) return c.set('#d9b27a');
      const crest = (Math.hypot(x, z) - 0.0275) / 0.0075;
      c.set('#7d431c').lerp(dark.set('#b8722f'), crest);
      return sugar() < 0.3 ? c.lerp(dark.set('#f0dcb8'), 0.55) : c;
    });
  };
  if (left > 0) parts.push(shell(false), shell(true));
  // řez těsta nahoře
  const rim = new THREE.RingGeometry(0.0215, 0.031, seg, 1).rotateX(-Math.PI / 2), q = rim.getAttribute('position');
  for (let i = 0; i < q.count; i++) q.setY(i, top - jag[((Math.round(Math.atan2(q.getX(i), q.getZ(i)) / (Math.PI * 2) * seg) % seg) + seg) % seg]);
  rim.computeVertexNormals();
  if (left > 0) parts.push(paint(rim, bitten ? '#e7c78e' : '#a9682c')); else rim.dispose();
  // ubrousek: zvenku i zevnitř, zubatý okraj; po dojedení v něm zbudou jen drobky na dně
  const napkin = lathe([[0, bottom - 0.002], [0.03, bottom - 0.002], [0.0362, bottom + 0.006], [0.037, 0.012], [0.0385, 0.03], [0.0375, 0.0302], [0.0355, 0.012], [0.0345, bottom + 0.007], [0.0285, bottom], [0, bottom]], seg), n = napkin.getAttribute('position');
  for (let i = 0; i < n.count; i++) if (n.getY(i) > 0.02) n.setY(i, n.getY(i) - 0.006 * Math.abs(Math.sin(Math.atan2(n.getX(i), n.getZ(i)) * 4)));
  napkin.computeVertexNormals();
  const crumbs = mulberry(23);
  parts.push(paint(napkin, (x, y, z) => (left <= 0 && y < bottom + 0.008 && y > bottom - 0.001 && Math.hypot(x, z) < 0.035 && crumbs() < 0.35 ? c.set('#c08a4a') : c.set('#efe8da'))));
  return parts;
}

const grill = (x: number) => (Math.abs(((x + 1) / 0.021) % 1 - 0.5) < 0.13 ? 1 : 0);
/** papírový tácek s klobásou, hořčicí a krajícem; klobása ubývá od −x */
function tray(left: number, fine: boolean): THREE.BufferGeometry[] {
  const L = 0.1, D = 0.06, H = 0.025, T = 0.0016, parts: THREE.BufferGeometry[] = [], paper = '#e8dcc4';
  parts.push(paint(new THREE.BoxGeometry(L * 2 - 0.016, T, D * 2 - 0.016).translate(0, T / 2, 0), paper));
  const tilt = 0.32, wall = Math.hypot(H, 0.008);
  for (const s of [-1, 1]) {
    parts.push(paint(new THREE.BoxGeometry(L * 2 - 0.006, wall, T).rotateX(s * tilt).translate(0, H / 2, s * (D - 0.004)), paper));
    parts.push(paint(new THREE.BoxGeometry(T, wall, D * 2 - 0.006).rotateZ(-s * tilt).translate(s * (L - 0.004), H / 2, 0), paper));
  }
  // krajíc chleba a hořčice zůstanou do posledního sousta
  if (left > 0) {
    // krajíc se opírá o delší stěnu, takže přes okraj i klobásu je vidět
    parts.push(paint(new THREE.CylinderGeometry(0.024, 0.024, 0.012, fine ? 24 : 12), (_x, _y, _z, i) => c.set(i < ((fine ? 24 : 12) + 1) * 2 ? '#8a5527' : '#d6b583')).scale(2.3, 1, 0.8).rotateX(-0.75).translate(0.012, T + 0.018, 0.038));
    parts.push(paint(new THREE.SphereGeometry(0.013, fine ? 18 : 10, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.7, 0.8, 1).translate(-0.045, T, -0.036), '#c99a1f'));
    const r = 0.015, end = 0.088, start = end - 0.176 * left, len = Math.max(0.004, end - start), seg = fine ? 20 : 10, rows = Math.max(2, Math.round(len / (fine ? 0.0035 : 0.012)));
    const body = new THREE.CylinderGeometry(r, r, len, seg, rows, true).rotateZ(-Math.PI / 2).translate((start + end) / 2, T + r, 0), p = body.getAttribute('position');
    // mírný oblouk a zakulacený konec
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), tip = Math.min(1, Math.sqrt(Math.max(0.02, (end - x) / 0.012)), left === 1 ? Math.sqrt(Math.max(0.02, (x - start) / 0.012)) : 1); p.setXYZ(i, x, T + r + (p.getY(i) - T - r) * tip, p.getZ(i) * tip + 0.006 * (1 - (x / 0.09) ** 2)); }
    body.computeVertexNormals();
    parts.push(paint(body, (x, y) => c.set('#8f3d1c').lerp(dark.set('#2e150c'), y > T + r ? grill(x) * 0.75 : 0.15)));
    // zakousnutý konec
    if (left < 1) parts.push(paint(new THREE.CircleGeometry(r * 0.99, seg).rotateY(-Math.PI / 2).translate(start, T + r, 0.006 * (1 - (start / 0.09) ** 2)), '#c98a6c'));
  }
  return parts;
}

const snow: Tint = (x, y, z) => { const a = Math.atan2(x, z) / (Math.PI * 2) * 20; return c.set(y > 0.024 && y < 0.032 || y < -0.04 ? '#efe7d8' : Math.abs(a - Math.round(a)) < 0.12 && Math.abs(y + 0.008) < 0.006 ? '#d9b46a' : '#8a1420'); };
const stripes: Tint = (x, _y, z) => c.set(Math.floor((Math.atan2(x, z) / (Math.PI * 2) + 1) * 20 + 0.25) % 2 ? '#f4efe2' : '#d8a52a');

/** barva horkého nápoje v hrnku */
const HOT: Readonly<Record<string, string>> = { 'item.mulledWine': '#4b0b16', 'item.punch': '#8c3b16', 'item.tea': '#a5611f' };

/** `left` = kolik zbývá (0–1, 0 = prázdný obal); `fine` = úroveň Ultra */
export function snackGeometry(item: SnackItem, left: number, fine: boolean, key = 'item.mulledWine'): THREE.BufferGeometry {
  const seg = fine ? 40 : 20;
  const parts = item === 'mug' ? cup(-0.05, 0.045, 0.0275, 0.04, left, HOT[key] ?? HOT['item.mulledWine'], snow, seg)
    : item === 'cup' ? cup(-0.07, 0.07, 0.0325, 0.0475, left, '#e3c65a', stripes, seg)
      : item === 'trdelnik' ? chimney(left, fine) : tray(left, fine);
  // plátek pomeranče na hladině, dokud je na čem plavat
  if (item === 'mug' && key !== 'item.tea' && left > 0.35) { const y = -0.05 + 0.006 + 0.077 * left; parts.push(paint(new THREE.CylinderGeometry(0.017, 0.017, 0.003, seg / 2).translate(0.01, y + 0.001, -0.006), (x, yy, z) => c.set(Math.hypot(x - 0.01, z + 0.006) > 0.016 || yy < y ? '#c96a14' : '#eda23c'))); }
  const g = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  return g;
}

/** poloměr a délka kousku klobásy (m) */
const PIECE = { r: 0.0125, len: 0.024 };
/** Kousek klobásy v prstech: leží podél z, oběma řezy k ústům a od nich. V Ultra má kůrka sražené hrany a řez zrnko tuku. */
export function morselGeometry(fine: boolean): THREE.BufferGeometry {
  const { r, len } = PIECE, h = len / 2, seg = fine ? 32 : 12, edge = fine ? 0.0022 : 0, grain = mulberry(71);
  // kůrka i s oblými hranami; řezy zvlášť, aby mezi nimi zůstala ostrá barva
  const side = lathe(fine
    ? [[r - edge, -h], [r - edge * 0.45, -h + edge * 0.18], [r - edge * 0.1, -h + edge * 0.6], [r, -h + edge * 1.3], [r * 1.015, 0], [r, h - edge * 1.3], [r - edge * 0.1, h - edge * 0.6], [r - edge * 0.45, h - edge * 0.18], [r - edge, h]]
    : [[r, -h], [r, h]], seg);
  const parts = [paint(side, (x, y, z) => c.set('#8f3d1c').lerp(dark.set('#2e150c'), fine ? 0.55 * Math.max(0, Math.sin(Math.atan2(x, z) * 3 + y * 60)) ** 6 : 0))];
  for (const s of [-1, 1]) {
    const cut = fine ? new THREE.RingGeometry(0, r - edge, seg, 6) : new THREE.CircleGeometry(r * 0.9, seg);
    parts.push(paint(cut.rotateX(-s * Math.PI / 2).translate(0, s * (h + (fine ? 0 : 0.0003)), 0), () => c.set('#dca084').lerp(dark.set(grain() < 0.3 ? '#f3d9c6' : '#c47a5e'), fine ? grain() * 0.7 : 0)));
  }
  if (!fine) for (const s of [-1, 1]) parts.push(paint(new THREE.CircleGeometry(r, seg).rotateX(-s * Math.PI / 2).translate(0, s * h, 0), '#8f3d1c'));
  const g = mergeGeometries(parts, false)!.rotateX(Math.PI / 2);
  for (const q of parts) q.dispose();
  return g;
}

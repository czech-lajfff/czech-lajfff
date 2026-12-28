// Jubilejní synagoga (1906, Wilhelm Stiassny). Lokální +z k Jeruzalémské, rozměry v metrech.
// Průčelí podle fotografií VANOCE2022 (CC0) a Alireza Javaheri (CC BY 3.0), výšky vrchu podle rastru IPR.
import * as THREE from 'three';
import type { TowerKit } from './towerModels';

const cream = '#e8cd9f', pink = '#ad5a62', gold = '#c69a4c', blue = '#3f6cb4', ivory = '#f4e6c4', glass = '#35424d',
  deep = '#39313a', tile = '#885752', teal = '#2f8573', red = '#9a4450', rust = '#a5563a', olive = '#a39c80', wood = '#7a4a2c';
export const outline = [
  -10.45, 22.7, -10.46, 11, -7.44, 12, -7.16, -15.45, -10.7, -15.37, -10.55, -22.85, 10.7, -22.85, 10.62, -15.44, 7.13,
  -15.44, 7.04, 11.8, 10.14, 10.84, 10.18, 22.85, 5.75, 22.6, 5.71, 21.53, -6.16, 21.56, -6.2, 22.55,
];

/** Líc věží, líc středu, zadní stěna výklenku; koruna věží 17,8 m a hřeben štítu 20 m odpovídají rastru IPR. */
export const FRONT = 22.72, FACE = 21.46, BACK = 19.21, LEDGE = 5.5;
export const ARCH = { cy: 12.5, r: 2.6, R: 3.4, start: -0.6, foot: 9.7, half: 3.25 };
type V2 = [number, number];

export function jubileeSynagogue(k: TowerKit) {
  const seg = [20, 10, 6][k.lod], col = k.lod ? 4 : 6, bow = k.lod ? 4 : 5;
  const panel = (x: number, y: number, z: number, w: number, h: number, color: string) =>
    k.add(new THREE.PlaneGeometry(w, h).translate(x, y, z), color);
  const ring = (x: number, y: number, z: number, r: number, R: number, color: string, start = 0, span = 2 * Math.PI, n = seg) =>
    k.add(r ? new THREE.RingGeometry(r, R, n, 1, start, span).translate(x, y, z) : new THREE.CircleGeometry(R, n, start, span).translate(x, y, z), color);
  const flat = (points: V2[], z: number, color: string) =>
    k.add(new THREE.ShapeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)))).translate(0, 0, z), color);
  /** Svislé čtyřúhelníky v jedné barvě: [x0, z0, x1, z1, y0, y1], vnější strana vpravo od směru. */
  const faces = (list: number[][], color: string) => {
    const pos = list.flatMap(([x0, z0, x1, z1, y0, y1]) => [x0, y0, z0, x1, y0, z1, x1, y1, z1, x0, y0, z0, x1, y1, z1, x0, y1, z0]);
    const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    k.add(geo, color);
  };
  // Sedlová krytina ve stejné matné dávce jako průčelí (bez dalšího povrchu při pohledu z ulice).
  const roof = (w: number, z0: number, z1: number, eave: number, ridge: number) =>
    k.add(new THREE.ExtrudeGeometry(new THREE.Shape([[-w / 2, eave], [w / 2, eave], [0, ridge]].map(([x, y]) => new THREE.Vector2(x, y))),
      { depth: z1 - z0, bevelEnabled: false }).translate(0, 0, z0), tile);
  // Z dálky, kde pásy mizí, má zdivo jejich průměrnou barvu.
  const masonry = k.lod < 2 ? pink : '#cb947e';
  k.poly(outline, -k.under, LEDGE, masonry);
  k.wall(outline, 14.2);
  // Bazilika podle IPR 3D: ploché boční lodě, nad nimi úzká střední loď s nízkým sedlem; přední trakt je vyšší.
  k.box(0, -5.1, 14.25, 35, LEDGE, 14.3, cream);
  k.box(0, -1.6, 7.3, 28.4, 14.3, 18.9, cream);
  roof(7.7, -15.9, 12.7, 18.9, 20.6);
  k.box(0, -19.1, 21.1, 7.4, LEDGE, 14.3, cream);
  k.box(0, 15.7, 19.9, 7, LEDGE, 17.4, cream); // schovaná v hmotě věží, boky dost hluboko pod jejich lícem

  /** Vroubkovaná koruna: řada obloučků nad římsou od (x0, y0) k (x1, y1). */
  const crest = (x0: number, y0: number, x1: number, y1: number, z: number, step = k.lod ? 1.1 : 0.62) => {
    const n = Math.round(Math.abs(x1 - x0) / step), pts: V2[] = [[x0, y0]];
    for (let i = 0; i < n; i++) {
      const at = (t: number): V2 => [x0 + (x1 - x0) * (i + t) / n, y0 + (y1 - y0) * (i + t) / n];
      const mid = at(0.5), end = at(1);
      pts.push([at(0.2)[0], at(0.2)[1] + 0.36], [mid[0], mid[1] + 0.6], [at(0.8)[0], at(0.8)[1] + 0.36], end);
    }
    flat(x0 < x1 ? pts : pts.reverse(), z, ivory);
  };
  /** Okno pod podkovovým obloukem s tyrkysovým sloupkem po stranách. */
  const light = (x: number, z: number, y0: number, y1: number, w: number) => {
    panel(x, (y0 + y1 - w / 2) / 2, z, w, y1 - w / 2 - y0, glass);
    ring(x, y1 - w / 2, z, 0, w / 2, glass, 0, Math.PI, bow);
    ring(x, y1 - w / 2, z + 0.02, w / 2, w / 2 + 0.2, k.lod ? gold : pink, 0, Math.PI, bow);
  };
  /** Dvě patra sdružených oken s mřížkou v poprsni a zlacenou deskou s terčem. */
  const windows = (x: number, z: number, n: number) => {
    const w = 0.86, step = 1.12, half = (n - 1) / 2;
    for (let i = 0; i < n; i++) {
      const u = x + (i - half) * step;
      light(u, z, 6.4, 8.8, w); light(u, z, 10.2, 13, w);
      if (k.lod === 0) panel(u, 9.62, z, w, 1.1, teal);
    }
    const W = n * step + 0.3;
    if (k.lod === 0) {
      panel(x, 13.95, z - 0.02, W, 1.7, gold); panel(x, 14.7, z, W, 0.2, teal);
      ring(x, 13.75, z + 0.05, 0, 0.5, ivory, 0, 2 * Math.PI, 8); ring(x, 13.75, z + 0.07, 0, 0.27, rust, 0, 2 * Math.PI, 6);
      for (let i = 0; i <= n; i++) {
        const u = x + (i - n / 2) * step;
        faces([[u - 0.09, z + 0.12, u + 0.09, z + 0.12, 6.4, 8.1], [u - 0.09, z + 0.12, u + 0.09, z + 0.12, 9.1, 12.3]], teal);
        faces([[u - 0.17, z + 0.14, u + 0.17, z + 0.14, 8.1, 8.4], [u - 0.17, z + 0.14, u + 0.17, z + 0.14, 12.3, 12.6]], gold);
      }
      panel(x, 6.0, z, W, 0.7, cream); panel(x, 6.0, z + 0.02, W - 0.5, 0.42, wood);
    }
  };

  // pruhy a okna drží od stěny odstup, který hloubka na vzdálenost dané úrovně ještě rozliší
  const stripes: number[][] = [], band = k.lod ? 0.2 : 0.035, lift = k.lod ? 0.38 : 0.035;
  for (const sign of [-1, 1]) {
    const x = sign * 8.15, x0 = x - 2.18, x1 = x + 2.18, inner = sign < 0 ? x1 : x0;
    k.box(x, 17, 4.35, 11.4, LEDGE, 16, masonry);
    if (k.lod < 2) {
      for (let y = 0.65; y < 15; y += 1.13) {
        stripes.push([x0, FRONT + band, x1, FRONT + band, y, y + 0.56]);
        // vnitřní bok věže před ustoupeným středem
        if (y > LEDGE) stripes.push(sign < 0 ? [inner + band, FRONT, inner + band, FACE, y, y + 0.56] : [inner - band, FACE, inner - band, FRONT, y, y + 0.56]);
        const face = y > LEDGE ? FACE + band : 21.58 + band - 0.015; // přízemí drží obrys OSM
        stripes.push(sign < 0 ? [-5.95, face, -3.75, face, y, y + 0.56] : [3.75, face, 5.95, face, y, y + 0.56]);
      }
      windows(x, FRONT + 0.04 + lift, 2);
      windows(sign * 4.85, FACE + 0.04 + lift, 1);
      // Vstup pod obloukem mezi dvěma předstupujícími sloupy.
      panel(x, 1.8, FRONT + 0.05 + lift, 2.1, 3.6, wood); ring(x, 3.95, FRONT + 0.05 + lift, 0, 1.05, deep, 0, Math.PI, 8);
      panel(x, 3.75, FRONT + 0.06 + lift, 2.3, 0.4, cream);
    }
    for (const dx of k.lod < 2 ? [-1.78, 1.78] : []) {
      if (k.lod < 2) {
        k.prism(x + dx, FRONT + 0.3, 0.27, col, 0, 3.4, red); k.prism(x + dx, FRONT + 0.3, 0.28, col, 3.4, 3.8, gold, 0.42);
      }
      k.box(x + dx, FRONT + 0.2, 0.78, 0.75, 3.8, LEDGE, cream);
      if (k.lod === 0) panel(x + dx, 4.65, FRONT + 0.59, 0.44, 1.35, gold);
      k.box(x + dx, FRONT + 0.18, 0.86, 0.8, LEDGE, 6.45, pink);
      if (k.lod === 0) ring(x + dx, 6.45, FRONT + 0.58, 0, 0.42, ivory, 0, Math.PI, 6);
    }
    k.box(x, 17, 4.5, 11.75, LEDGE - 0.12, LEDGE + 0.12, deep);
    // Vlys s modrými obloučky, římsa a koruna.
    k.box(x, 17.05, 4.6, 11.7, 15.6, 16.9, cream);
    if (k.lod < 2) {
      panel(x, 16.3, FRONT + 0.2, 4.5, 0.42, blue);
      crest(x0 - 0.1, 16.9, x1 + 0.1, 16.9, FRONT + 0.18);
      if (k.lod === 0) for (let i = 0; i < 8; i++) panel(x0 + 0.27 + i * 0.545, 16.24, FRONT + 0.21, 0.2, 0.3, gold);
      const side = sign < 0 ? inner + 0.14 : inner - 0.14;
      for (let i = 0; i < 3; i++) {
        const z = FRONT - 0.4 - i * 0.75, t = 0.36, p = [side, 16.9, z + t * -sign, side, 16.9, z + t * sign, side, 17.65, z];
        k.add(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)).setAttribute('normal',
          new THREE.Float32BufferAttribute([-sign, 0, 0, -sign, 0, 0, -sign, 0, 0], 3)), ivory);
      }
    }
    // Osmiboká věžička: otevřená lucerna, široký okap, zvonovitá střecha a cibule s hvězdou.
    const tx = sign * 7.85, tz = 20.3;
    k.prism(tx, tz, 1.5, 8, 16.9, 18.2, red);
    if (k.lod < 2) for (let i = 0; i < 8; i++) {
      const a = (i + 0.5) * Math.PI / 4;
      k.prism(tx + Math.cos(a) * 1.28, tz + Math.sin(a) * 1.28, 0.2, 4, 18.2, 20.4, red);
    }
    k.prism(tx, tz, k.lod < 2 ? 0.5 : 1.35, k.lod < 2 ? 4 : 8, 18.2, 20.3, deep);
    k.lathe(k.lod < 2 ? [[1.45, 20.2], [1.5, 20.4], [1.95, 20.65], [1.38, 21.1], [1.08, 22.1], [0.78, 23.75], [1.02, 24], [1.08, 24.4], [0.8, 24.95], [0.2, 25.3], [0, 25.5]]
      : [[1.45, 20.2], [1.95, 20.7], [1.15, 21.7], [0.78, 23.7], [1.08, 24.4], [0, 25.5]], k.lod < 2 ? 8 : 6, red, 0, tx, tz);
    k.spire(tx, tz, 0.07, 4, 25.4, 26.5, gold);
    if (k.lod === 0) for (const turn of [0, Math.PI]) k.add(new THREE.CircleGeometry(0.24, 3, turn + Math.PI / 2).translate(tx, 26.4, tz + 0.05), gold);
  }
  if (stripes.length) faces(stripes, cream);

  // Štít s hlubokým podkovovitým výklenkem: skrz otvor je vidět modrá zadní stěna s rozetou.
  const { cy, r, R, start, foot, half } = ARCH, span = Math.PI - 2 * start;
  const curve: V2[] = [[half, LEDGE], [half, foot], [r * Math.cos(start) + 0.25, cy + r * Math.sin(start) - 0.25]];
  for (let i = 0; i <= seg; i++) { const a = start + span * i / seg; curve.push([r * Math.cos(a), cy + r * Math.sin(a)]); }
  curve.push([-curve[2][0], curve[2][1]], [-half, foot], [-half, LEDGE]);
  const gable: V2[] = [[-5.98, 16.4], [-3.9, 16.4], [0, 19.4], [3.9, 16.4], [5.98, 16.4]];
  const wall: V2[] = [[-5.98, LEDGE], ...gable, [5.98, LEDGE], ...curve];
  k.add(new THREE.ExtrudeGeometry(new THREE.Shape(wall.map(([x, y]) => new THREE.Vector2(x, y))), { depth: FACE - BACK, bevelEnabled: false })
    .translate(0, 0, BACK), masonry);
  const reveal: number[] = [];
  for (let i = 0; i + 1 < curve.length; i++) {
    const [ax, ay] = curve[i], [bx, by] = curve[i + 1], s = 0.985;
    const p = (x: number, y: number, z: number) => [x * s, y > cy ? cy + (y - cy) * s : y, z];
    reveal.push(...p(ax, ay, FACE + 0.01), ...p(bx, by, BACK), ...p(ax, ay, BACK), ...p(ax, ay, FACE + 0.01), ...p(bx, by, FACE + 0.01), ...p(bx, by, BACK));
  }
  const lining = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(reveal, 3));
  lining.computeVertexNormals();
  k.add(lining, blue);
  // Šedý rám se zlatou linkou, modrý prstenec s nápisem naznačeným světlými značkami.
  const frame: V2[] = [[3.75, foot + 0.5], [3.75, 16.1], [0, 18.6], [-3.75, 16.1], [-3.75, foot + 0.5], [-half - 0.05, foot + 0.2],
    ...curve.slice(2, -2).reverse(), [half + 0.05, foot + 0.2]];
  flat(frame, FACE + 0.02, olive);
  ring(0, cy, FACE + 0.04, r, R, blue, start, span);
  // vrstvy v nise drží od její zadní stěny i od sebe odstup, který hloubka na vzdálenost dané úrovně rozliší
  const recess = BACK + (k.lod ? 0.23 : 0.03);
  panel(0, 9.8, recess + 0.01, 6.6, 11, blue);
  // Rozeta: terakotový terč s hexagramem.
  ring(0, 10.3, recess + 0.05, 0, 1.95, rust); ring(0, 10.3, recess + 0.08, 0, 0.5, '#9fb0b4', 0, 2 * Math.PI, 6);
  if (k.lod === 2) { tablets(); return; }
  ring(0, 10.3, recess + 0.09, 1.78, 2.02, gold);
  // Římsa štítu: vlys s obloučky pod vroubkovanou korunou.
  for (let i = 0; i + 1 < gable.length; i++) {
    const [ax, ay] = gable[i], [bx, by] = gable[i + 1];
    flat([[ax, ay - 0.95], [bx, by - 0.95], [bx, by], [ax, ay]], FACE + 0.12, cream);
    flat([[ax, ay - 0.62], [bx, by - 0.62], [bx, by - 0.28], [ax, ay - 0.28]], FACE + 0.14, blue);
    crest(ax, ay, bx, by, FACE + 0.12);
    if (k.lod === 0) {
      const n = Math.round(Math.abs(bx - ax) / 0.55);
      for (let j = 0; j < n; j++) { const t = (j + 0.5) / n; panel(ax + (bx - ax) * t, ay + (by - ay) * t - 0.5, FACE + 0.15, 0.2, 0.3, gold); }
    }
  }
  tablets();
  // Trojice oken pod klikatou římsou na zadní stěně výklenku.
  flat([[-3.2, LEDGE], [3.2, LEDGE], [3.2, 7.6], [2, 8.5], [1, 7.7], [0, 8.5], [-1, 7.7], [-2, 8.5], [-3.2, 7.6]], recess + 0.12, pink);
  for (const x of [-1.95, 0, 1.95]) {
    panel(x, 6.45, recess + 0.15, 0.95, 1.5, glass); ring(x, 7.15, recess + 0.15, 0, 0.48, glass, 0, Math.PI, 5); ring(x, 7.15, recess + 0.17, 0.48, 0.72, cream, 0, Math.PI, 6);
  }
  for (let i = 0; i < 6 && k.lod === 0; i++) {
    const a = i * Math.PI / 3 + Math.PI / 2, b = a + 2 * Math.PI / 3, dx = Math.cos(b) - Math.cos(a), dy = Math.sin(b) - Math.sin(a);
    k.add(new THREE.PlaneGeometry(1.6 * Math.hypot(dx, dy), 0.13).rotateZ(Math.atan2(dy, dx))
      .translate(0.8 * (Math.cos(a) + Math.cos(b)), 10.3 + 0.8 * (Math.sin(a) + Math.sin(b)), recess + 0.11), gold);
  }
  // Přízemí: tři podkovy na sloupech, modrozlatý pás a balkon s hvězdami v poli.
  for (const x of [-2.3, 0, 2.3]) {
    panel(x, 1.75, FACE + 0.12, 1.9, 3.5, deep); ring(x, 3.6, FACE + 0.12, 0, 0.98, deep, 0, Math.PI, 8); ring(x, 3.6, FACE + 0.14, 0.95, 1.22, cream, -0.3, Math.PI + 0.6, 10);
  }
  if (k.lod === 0) for (const x of [-1.15, 1.15]) flat([[x - 0.35, 4.9], [x, 4.2], [x + 0.35, 4.9]], FACE + 0.13, blue);
  for (const x of [-3.45, -1.15, 1.15, 3.45]) { k.prism(x, FACE + 0.3, 0.17, col, 0, 3.1, red); k.prism(x, FACE + 0.3, 0.2, col, 3.1, 3.5, gold, 0.34); }
  k.box(0, FACE + 0.12, 11.9, 0.5, LEDGE - 0.12, LEDGE + 0.12, deep);
  k.box(0, FACE + 0.15, 7.4, 0.36, LEDGE + 0.12, 6.3, cream);
  if (k.lod === 0) {
    for (const x of [-2.1, 0, 2.1]) panel(x, 5.95, FACE + 0.35, 1.25, 0.46, wood);
    for (const x of [-2.1, 0, 2.1]) for (const turn of [Math.PI / 2, -Math.PI / 2]) k.add(new THREE.CircleGeometry(0.2, 3, turn).translate(x, 5.95, FACE + 0.36 + (turn > 0 ? 0.01 : 0)), gold);
    for (const sx of [-1, 1]) {
      k.prism(sx * 2.95, FACE - 0.25, 0.16, 6, LEDGE, 9.2, deep); k.prism(sx * 2.95, FACE - 0.25, 0.18, 6, 9.2, 9.65, gold, 0.34);
      ring(sx * 2.62, cy + 3 * Math.sin(start) + 0.05, FACE + 0.06, 0, 0.5, blue, 0, 2 * Math.PI, 10); ring(sx * 2.62, cy + 3 * Math.sin(start) + 0.05, FACE + 0.08, 0, 0.22, gold, 0, 2 * Math.PI, 6);
    }
    for (let i = 0; i < 17; i++) {
      const a = 0.45 + (Math.PI - 0.9) * i / 16;
      k.add(new THREE.PlaneGeometry(0.2, 0.3).rotateZ(a - Math.PI / 2).translate(3 * Math.cos(a), cy + 3 * Math.sin(a), FACE + 0.06), ivory);
    }
    for (const sx of [-1, 1]) for (let i = 0; i < 6; i++) k.add(new THREE.PlaneGeometry(1.5, 2.5).rotateY(sx * Math.PI / 2).translate(sx * 3.68, 16.8, -13.2 + i * 4.6), glass);
    for (let i = 0; i < 3; i++) k.box(0, FACE + 0.75 - i * 0.2, 7, 1.1 - i * 0.3, i ? i * 0.12 : -k.under, (i + 1) * 0.12, '#b3a68f');
  }

  /** Desky Zákona na vrcholu štítu. */
  function tablets() {
    k.box(0, FACE - 0.2, 1.5, 0.6, 19, 19.9, cream);
    k.box(0, FACE - 0.2, 0.95, 0.4, 19.9, 21.2, ivory);
    if (k.lod === 0) ring(0, 21.2, FACE + 0.005, 0, 0.47, ivory, 0, Math.PI, 6);
  }
}

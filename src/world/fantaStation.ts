// Josef Fanta, 1901–1909. +x k severnímu pavilonu, −z do sadů. Členění a výšky
// podle částí OSM; kamenný archivoltový portál a lucerny podle snímku v docs/visuals/fantovka.md.
import * as THREE from 'three';
import type { TowerKit } from './towerModels';

const ivory = '#ddd3c0',
  stone = '#cbc1ad',
  sand = '#c3a77c',
  red = '#a64c38',
  tile = '#98523f';
const glass = '#36454a',
  copper = '#52766a',
  iron = '#394741',
  soot = '#6b5f4f',
  lead = '#7f878a';

/** zdivo končí uvnitř římsy: dvě plochy v téže výšce by se na terasách bez střechy přetahovaly o hloubku */
function block(k: TowerKit, x: number, z: number, w: number, d: number, top: number) {
  k.box(x, z, w, d, -k.under, top - 0.3, stone);
  k.wall([x - w / 2, z - d / 2, x + w / 2, z - d / 2, x + w / 2, z + d / 2, x - w / 2, z + d / 2], top);
  k.box(x, z, w + 0.6, d + 0.6, top - 0.65, top, ivory);
}

/** v hrubší úrovni hloubka na dálku centimetry nerozliší, okna tam od stěny odstoupí dál */
const lift = (k: TowerKit): number => (k.lod ? 0.2 : 0);

// Jednostranný profil v líci průčelí. U lunety má svislé ostění i půlkruhový záklenek.
function panel(k: TowerKit, x: number, z: number, y: number, w: number, h: number, colour: string) {
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2, 0);
  shape.lineTo(w / 2, 0);
  shape.lineTo(w / 2, h);
  shape.absarc(0, h, w / 2, 0, Math.PI, false);
  shape.closePath();
  k.add(new THREE.ShapeGeometry(shape, k.lod ? (w > 3 ? 5 : 4) : w > 3 ? 12 : 9).rotateY(Math.PI).translate(x, y, z - lift(k)), colour);
}

const rear = (k: TowerKit, x: number, z: number, y: number, w: number, h: number): void => { k.add(new THREE.PlaneGeometry(w, h).translate(x, y + h / 2, z + lift(k)), glass); };

/** Kruhová dvorana za štítem s rizalitem ke kolejím podle modelu IPR a leteckých snímků: tambur s pásem oken, vpředu uťatý průčelím, a taškový kužel až ke štítu. */
export const DOME = { z: -3.3, r: 14, eave: 22.5, over: 14.6, top: 30, cut: -9.5, wing: 6.3, wingEave: 16.9, wingRidge: 19.6, back: 13.9 } as const;
/** úhly bodů tamburu od pravého konce přes zadní stranu k levému (0 = +x, π/2 = +z ke kolejím) */
export const domeAngles = (n: number, r: number = DOME.r): number[] => { const a = Math.asin((DOME.cut - DOME.z) / r); return Array.from({ length: n + 1 }, (_, i) => a + (Math.PI - 2 * a) * i / n); };

/** přední výseč kužele od levého konce tamburu k pravému: úhel a dosah bodu, vpředu uťatý rovinou štítu `cut` (`side` a `face` = dílků po straně a u štítu) */
export const domeFront = (cut: number, side: number, face: number): [number, number][] => {
  const a = Math.asin((DOME.cut - DOME.z) / DOME.r), b = Math.asin((cut - DOME.z) / DOME.over), at = (from: number, to: number, n: number) => Array.from({ length: n }, (_, i) => from + (to - from) * i / n);
  return [...at(Math.PI - a, Math.PI - b, side), ...at(Math.PI - b, 2 * Math.PI + b, face), ...at(2 * Math.PI + b, 2 * Math.PI + a, side), 2 * Math.PI + a].map((t) => [t, Math.min(DOME.over, (cut - DOME.z) / Math.sin(t))]);
};
/** krátká sedlová střecha za štítem: polovina šířky, okap a hřeben pod obrysem štítu */
export const SADDLE = { half: 10, eave: 22.4, ridge: 25.6 } as const;

function dome(k: TowerKit, gable: number): void {
  const { z, r, eave, over, top, wing, wingEave, wingRidge, back } = DOME, n = k.lod === 2 ? 8 : k.lod ? 12 : 20, T = domeAngles(n);
  const drum: number[] = [], cone: number[] = [], panes: number[] = [];
  const P = (t: number, q: number, y: number) => [q * Math.cos(t), y, z + q * Math.sin(t)];
  for (let i = 0; i < n; i++) {
    const a = T[i], b = T[i + 1], band = (o: number[], q: number, y0: number, y1: number, m = 0) => { const s = a + (b - a) * m, e = b - (b - a) * m; o.push(...P(s, q, y0), ...P(s, q, y1), ...P(e, q, y1), ...P(s, q, y0), ...P(e, q, y1), ...P(e, q, y0)); };
    band(drum, r, 11.9, eave); band(drum, over - 0.15, eave - 0.5, eave);
    if (k.lod < 2) band(panes, r + 0.06 + lift(k), 19.7, 21.3, 0.12);
    cone.push(...P(a, over, eave), ...P(a, 0, top), ...P(b, over, eave));
  }
  const rim = domeFront(gable, k.lod ? 1 : 2, k.lod === 2 ? 2 : 4), H = (q: number) => top - (top - eave) * q / over;
  for (let i = 0; i + 1 < rim.length; i++) { const [a, q] = rim[i], [b, u] = rim[i + 1]; cone.push(...P(a, q, H(q)), ...P(a, 0, top), ...P(b, u, H(u))); }
  for (const [p, c] of [[drum, ivory], [cone, tile], [panes, glass]] as const) if (p.length) { const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals(); k.add(g, c); }
  // rizalit ke kolejím až od země, se štítem a trojicemi oken
  const z0 = z + r - 1, d = back - z0;
  k.box(0, z0 + d / 2, wing * 2, d, 11.9, wingEave, ivory);
  k.box(0, (back + 10) / 2, wing * 2, back - 10, -k.under, 11.9, stone);
  k.wall([-wing, 10, wing, 10, wing, back, -wing, back], wingRidge);
  k.hipRoof(0, z0 + d / 2 - 1, wing * 2 + 0.6, d + 2.4, d + 2.4, wingEave, wingRidge, tile, true);
  const face = new THREE.Shape([[-wing, wingEave - 0.05], [wing, wingEave - 0.05], [0, wingRidge - 0.15]].map(([x, y]) => new THREE.Vector2(x, y)));
  if (k.lod < 2) k.add(new THREE.ShapeGeometry(face).translate(0, 0, back + 0.35), ivory);
  if (k.lod < 2) for (const u of [-3.4, 0, 3.4]) { k.box(u, back + 0.03, 1.5, 0.06, 13.3, 15.7, glass); k.box(u, back + 0.03, 1.5, 0.06, 7.6, 9.9, glass); }
}

/** Hodinová věž pavilonu: zčernalý pískovec s cihlovými pásy, čtyři ciferníky, nárožní válce a kruhová koruna. */
function clockTower(k: TowerKit, x: number, z: number): void {
  k.box(x, z, 6.4, 6.4, 22, 33, soot);
  k.prism(x, z, 2.7, k.lod === 2 ? 6 : 12, 33, 36.6, soot, 1.9);
  if (k.lod === 2) return;
  for (const a of [-1, 1]) for (const b of [-1, 1]) k.prism(x + a * 2.75, z + b * 2.75, 0.62, 6, 31.8, 35, soot, 0.4);
  for (let i = 0; i < 4; i++) {
    const turn = new THREE.Matrix4().makeRotationY(i * Math.PI / 2).setPosition(x, 0, z), plate = (g: THREE.BufferGeometry, y: number, o: number, u: number, c: string) => k.add(g.translate(u, y, 3.2 + o).applyMatrix4(turn), c);
    plate(new THREE.CircleGeometry(1.75, 14), 30.1, 0.05, 0, sand); plate(new THREE.CircleGeometry(1.35, 14), 30.1, 0.1, 0, ivory);
    if (k.lod) continue;
    plate(new THREE.PlaneGeometry(0.12, 1), 30.6, 0.15, 0, iron); plate(new THREE.PlaneGeometry(0.75, 0.12), 30.1, 0.15, 0.3, iron);
    for (const u of [-0.8, 0.8]) plate(new THREE.PlaneGeometry(1.1, 2.4), 25.8, 0.05, u, glass);
    for (const u of [-2.3, 2.3]) for (const y of [24, 25.7, 27.4]) plate(new THREE.PlaneGeometry(1.4, 0.8), y, 0.04, u, red);
  }
}

export function fantaStation(k: TowerKit) {
  const front = -15.7;
  for (const sign of [-1, 1]) {
    // Mezi dvoranou a koncovým pavilonem je nižší spojovací křídlo.
    // Výšky okapů a hřebenů podle IPR 3D: před vyšším hlavním tělem spojovacího křídla běží nízká přední loď.
    for (const [cx, w, z, d, top, rise, low] of [
      [45.5, 55, 4.9, 17.6, 13.9, 4.1, 8.9],
      [90.8, 35.6, 0, 24, 22.4, 5.4, 0],
    ]) {
      const x = sign * cx,
        face = low ? -11 : -d / 2;
      if (low) block(k, x, -7.4, w, 7.2, low);
      block(k, x, z, w, d, top);
      k.hipRoof(x, z, w + 0.8, d + 0.8, low ? w : 10, top, top + rise, tile);
      if (k.lod < 2)
        for (let u = -w / 2 + 2.6; u < w / 2 - 1; u += 4.5) {
          panel(k, x + u, face - 0.06, 2.1, 2.2, 3.8, glass);
          if (!k.lod) {
            panel(k, x + u, (low ? z - d / 2 : face) - 0.06, top - 4.1, 1.9, 2, glass);
            if (!low) panel(k, x + u, face - 0.06, 10.4, 2, 3.6, glass);
            k.box(x + u, face - 0.15, 0.12, 0.12, 2.1, 6.8, ivory);
          }
          // zadní strana ke kolejím; přízemí kryje střecha 1. nástupiště
          for (const y of low ? [9.6] : [9.6, 13.6, 17.8]) rear(k, x + u, z + d / 2 + 0.05, y, 1.5, 2.3);
        }
      if (k.lod < 2 && !low) for (let v = -9; v <= 9; v += 4.5) for (const y of [3, 9.6, 13.6, 17.8]) k.add(new THREE.PlaneGeometry(1.5, 2.3).rotateY(sign * Math.PI / 2).translate(x + sign * (w / 2 + 0.05 + lift(k)), y + 1.15, v), glass);
    }
    // střešní nástavba uprostřed pavilonu a nárožní věž se stanem
    k.box(sign * 88.2, 0.6, 9.6, 8.8, 27, 29.9, ivory);
    k.hipRoof(sign * 88.2, 0.6, 9.8, 9, 9.6, 29.9, 32.6, tile);
    const ex = sign * 104.6;
    clockTower(k, ex, 1);
  }
  block(k, 0, -1.7, 37, 26.8, 12);
  k.box(0, -1.7, 36, 25.8, 11.9, 12.2, lead);
  dome(k, front + 0.8);
  // štít má za sebou krátkou sedlovou střechu, která nabíhá do kužele
  const { half: w, eave, ridge } = SADDLE, near = front + 0.6, hip = DOME.z;
  const roof = new THREE.BufferGeometry();
  roof.setAttribute('position', new THREE.Float32BufferAttribute([
    w, eave, near, 0, ridge, near, 0, ridge, hip, w, eave, near, 0, ridge, hip, w, eave, hip,
    -w, eave, near, 0, ridge, hip, 0, ridge, near, -w, eave, near, -w, eave, hip, 0, ridge, hip,
  ], 3));
  roof.computeVertexNormals();
  k.add(roof, tile);
  k.box(0, (front + DOME.cut) / 2 + 0.3, 27, DOME.cut - front - 0.6, 11.9, 22.5, ivory);
  k.box(0, front + 0.8, 28, 1.6, 5.6, 22.5, ivory);
  // stupňovitý štít: cihlová pole mezi bílými pilíři, uprostřed štukový nástavec se sloupky
  const gable = new THREE.Shape(
    [[-12.2, 22.5], [12.2, 22.5], [8.3, 23.2], [4.8, 24.6], [1.9, 26], [-1.9, 26], [-4.8, 24.6], [-8.3, 23.2]].map(([x, y]) => new THREE.Vector2(x, y)),
  );
  k.add(
    new THREE.ExtrudeGeometry(gable, { depth: 1.6, bevelEnabled: false }).rotateY(Math.PI).translate(0, 0, front + 1.6),
    red,
  );
  k.box(0, front + 0.4, 3.2, 0.7, 25, 28.5, ivory);
  panel(k, 0, front - 0.08, 5.6, 22.7, 3.8, ivory);
  panel(k, 0, front - (k.lod ? 0.32 : 0.12), 5.8, 22, 3.5, stone);
  panel(k, 0, front - (k.lod ? 0.55 : 0.17), 6.2, 17.8, 3.2, glass);
  if (k.lod < 2) {
    // Radiální spáry archivolty, jemné vodorovné příčle a hlavice baldachýnu.
    if (!k.lod) {
      for (let i = 0; i < 17; i++) {
        const a = (i * Math.PI) / 16,
          r = 10.05;
        const seam = k.add(new THREE.PlaneGeometry(0.1, 1.65), ivory);
        seam.rotation.set(0, Math.PI, a - Math.PI / 2);
        seam.position.set(-r * Math.cos(a), 9.35 + r * Math.sin(a), front - 0.15);
      }
      for (const y of [8.2, 11.8, 15.2]) {
        const half = Math.sqrt(8.9 ** 2 - Math.max(0, y - 9.4) ** 2);
        k.box(0, front - 0.22, half * 2, 0.1, y, y + 0.09, copper);
      }
      for (const u of [-8, -4, 0, 4, 8]) {
        k.prism(u, -20.4, 0.13, 8, 0, 5.4, copper);
        k.prism(u, -20.4, 0.15, 8, 4.7, 5.45, copper, 0.48);
      }
    }
    for (let i = -2; i <= 2; i++) {
      const x = i * 3.5;
      k.box(x, front - (k.lod ? 0.8 : 0.24), 0.26, 0.14, 6.2, 9.4 + Math.sqrt(8.9 ** 2 - x * x), copper);
      k.box(x, front - 0.02, 2.9, 0.45, 0, 5.6, glass);
    }
    for (const e of [-1, 1]) {
      k.box(e * 9.55, front - 0.02, 2.5, 0.1, 17, 22.2, red);
      k.box(e * 6.38, front - 0.02, 2.6, 0.1, 19.3, 22.6, red);
      for (const [x, y, top] of [[11.1, 17, 23.1], [8, 17, 23.9], [4.76, 19, 25.4], [1.62, 20.3, 29.2]])
        k.box(e * x, front - 0.06, 0.5, 0.36, y, top, x < 2 ? sand : ivory);
    }
    for (const c of [-3.17, 0, 3.17]) for (const u of [-0.62, 0.62]) k.box(c + u, front - 0.05, 0.92, 0.2, 21.4, 23.1, glass);
  }
  k.box(0, -17.8, 19, 6, 5.4, 5.7, copper);
  for (const s of [-1, 1]) {
    const x = s * 15.3,
      z = -12.5;
    block(k, x, z, 7, 7, 22.4);
    // Pískovcové patro s prohnutými okny, kruhová lucerna a skleněná báň; stožár končí 42 m nad patou jako v IPR 3D.
    const sides = k.lod === 2 ? 8 : 12;
    k.box(x, z, 6.5, 6.5, 22.4, 26.3, sand);
    if (k.lod < 2) {
      for (const [u, v, w, d] of [[0, -3.28, 4.1, 0.1], [0, 3.28, 4.1, 0.1], [-3.28, 0, 0.1, 4.1], [3.28, 0, 0.1, 4.1]]) k.box(x + u, z + v, w, d, 23.8, 25.6, glass);
      for (const a of [-1, 1]) for (const b of [-1, 1]) k.box(x + a * 2.72, z + b * 2.72, 1.12, 1.12, 26.3, 27.4, sand);
    }
    k.prism(x, z, 3.15, sides, 26.3, 30.5, sand, 2.8);
    k.prism(x, z, 2.1, sides, 30.5, 34.2, glass);
    if (k.lod < 2) for (let j = 0; j < 8; j++) {
      const a = (j + 0.5) * Math.PI / 4;
      k.prism(x + 2.4 * Math.cos(a), z + 2.4 * Math.sin(a), j % 2 ? 0.52 : 0.36, k.lod ? 4 : 6, 30.4, 34.2, sand);
    }
    k.prism(x, z, 2.9, sides, 34, 35.2, sand, 3.4);
    k.prism(x, z, 2.8, sides, 35.2, 36.8, sand, 2.3);
    k.add(new THREE.SphereGeometry(1, sides, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(2.25, 3, 2.25).translate(x, 36.7, z), iron);
    k.box(x, z, 0.12, 0.12, 39.6, 42, iron);
    if (!k.lod) {
      // Nárožní pilastry, balkon a rám ciferníku vystupují před omítku.
      for (const side of [-1, 1]) {
        k.box(x + side * 3.13, z - 3.55, 0.55, 0.36, 0, 23.9, ivory);
        for (const y of [5.1, 10.6, 15, 20.8]) k.box(x + side * 3.13, z - 3.58, 0.85, 0.45, y, y + 0.33, ivory);
      }
      for (const y of [3.7, 8.6, 14.4, 21.2]) k.box(x, z - 3.55, 6.65, 0.34, y, y + 0.28, ivory);
      k.box(x, z - 3.71, 4.55, 0.64, 10.1, 10.8, copper);
      k.box(x, z - 3.62, 4.35, 0.3, 17, 17.35, ivory);
    }
    k.box(x, z - 3.56, 6, 0.3, 10, 10.45, ivory);
    if (k.lod < 2) {
      k.add(new THREE.CircleGeometry(1.28, 16).rotateY(Math.PI).translate(x, 19.1, z - 3.54), iron);
      k.add(new THREE.CircleGeometry(1.12, 16).rotateY(Math.PI).translate(x, 19.1, z - 3.57), ivory);
      k.box(x, z - 3.61, 0.11, 0.08, 19.1, 20.05, iron);
      k.box(x - 0.28, z - 3.61, 0.56, 0.08, 19, 19.13, iron);
      for (const y of [5, 11, 22])
        for (const u of [-1.4, 0, 1.4]) k.box(x + u, z - 3.54, 1.05, 0.16, y, y + 1.75, glass);
    }
  }
}

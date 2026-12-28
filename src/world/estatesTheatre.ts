// Stavovské divadlo v nízké až vysoké úrovni: +z k Rytířské, −z na Ovocný trh. Rozměry sdílí s Ultra v estatesPlan.ts.
import * as THREE from 'three';
import type { TowerKit } from './towerModels';
import { outline, quads, skirt } from './nationalTheatre';
import { COLUMNS, CORNICE, EAVE, FACES, GATE, IRON, MARKET_BAYS, PLAN, PORCH, REAR_GABLE, SIDE_GABLE, STAGE, STAIR, TERRACE, UPPER, VENTS, WIN, Y, frame, outset, roofs, type Face, type XZ } from './estatesPlan';

const mint = '#aebf95', ivory = '#e9e3d1', rustic = '#dfd8c4', gold = '#c9a862', glass = '#4a565a', bar = '#e4e2d8', green = '#2f4a3b', plinth = '#c4b3a0', shade = '#5a574f', iron = '#2f3534';
const tile = '#8f4b36', metal = '#6f8478', step = '#a9a296';

// Římské kapitály na vlysu: tahy v jediné rovině, po převodu do dávek nesou barvu vrcholy.
function motto(k: TowerKit) {
  const paths: Record<string, string> = {
    P: '00 04 24 33 32 21 01',
    A: '00 14 24 30;01 31',
    T: '04 34;14 10',
    R: '00 04 24 33 32 21 01;11 30',
    I: '04 24;14 10;00 20',
    E: '34 04 00 30;02 22',
    M: '00 04 12 24 20',
    U: '04 01 10 20 31 34',
    S: '34 14 03 12 22 31 20 00',
  };
  const points: number[] = [];
  [...'PATRIAE ET MUSIS'].forEach((ch, i) => {
    for (const path of paths[ch]?.split(';') ?? []) {
      const xy = path.split(' ').map((p) => [(i - 7.9) * 0.42 + Number(p[0]) * 0.095, 15.72 + Number(p[1]) * 0.15]);
      for (let j = 1; j < xy.length; j++) {
        const [x, y] = xy[j - 1],
          [u, v] = xy[j],
          len = Math.hypot(u - x, v - y);
        const dx = ((y - v) * 0.026) / len,
          dy = ((u - x) * 0.026) / len;
        for (const [a, b] of [
          [x - dx, y - dy],
          [u - dx, v - dy],
          [u + dx, v + dy],
          [x - dx, y - dy],
          [u + dx, v + dy],
          [x + dx, y + dy],
        ])
          points.push(a, b, 38.36);
      }
    }
  });
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  g.computeVertexNormals();
  k.add(g, gold);
}


type Put = (g: THREE.BufferGeometry, t: number, y: number, out: number, colour: string) => void;
const placer = (k: TowerKit, a: XZ, b: XZ): Put => { const { u, v, yaw } = frame(a, b); return (g, t, y, out, colour) => { const m = k.add(g, colour); m.rotation.y = yaw; m.position.set(a[0] + t * u + out * v, y, a[1] + t * v - out * u); }; };
const plane = (w: number, h: number): THREE.PlaneGeometry => new THREE.PlaneGeometry(w, h);
/** plášť bez zadní strany: čelo a tři viditelné boky pilastru, lizény nebo hlavice */
function pier(put: Put, near: boolean, t: number, y0: number, y1: number, w: number, d: number, colour: string): void {
  put(plane(w, y1 - y0), t, (y0 + y1) / 2, d, colour);
  if (near) for (const e of [-1, 1]) put(plane(d, y1 - y0).rotateY(e * Math.PI / 2), t + e * w / 2, (y0 + y1) / 2, d / 2, colour);
}

/** okna, šambrány, nadokenní římsy a pilastry jedné stěny */
function openings(k: TowerKit, f: Face): void {
  const near = !k.lod, put = placer(k, f.a, f.b);
  for (const [t, kinds] of f.bays) for (const kind of kinds) {
    const w = WIN[kind], low = w.y < 1, h = w.y + w.h, wide = f.part === 'curve' ? 1.85 : w.w + 0.75;
    if (near && !low) { put(plane(wide, w.h + 0.75), t, w.y + w.h / 2 + 0.12, 0.05, ivory); put(plane(wide + 0.25, 0.2), t, h + 0.6, 0.16, ivory); }
    const pane = 'top' in w && near ? outline(w, 0, 3) : plane(w.w, w.h).translate(0, w.h / 2, 0);
    put(pane, t, w.y, k.lod ? 0.28 : 0.08, kind === 'door' ? green : kind === 'sideGate' ? shade : glass);
    if (near && !low) { put(plane(0.1, w.h), t, w.y + w.h / 2, 0.11, bar); put(plane(w.w, 0.1), t, w.y + w.h * 0.62, 0.11, bar); }
  }
  if (k.lod > 1) return;
  for (const t of f.pilasters) {
    pier(put, false, t, Y.floor, Y.order, 0.78, 0.09, ivory);
    put(plane(0.95, Y.capital - Y.order), t, (Y.order + Y.capital) / 2, 0.16, gold);
  }
}

/** trojúhelný štít s předsazenou římsou: rám, prohloubené pole a pás zlacených konzol */
function gable(k: TowerKit, a: XZ, b: XZ, y: number, top: number, d: number, field: string): void {
  const put = placer(k, a, b), L = frame(a, b).len, tri = (w: number, h: number): THREE.BufferGeometry => { const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-w, 0, 0, w, 0, 0, 0, h, 0], 3)); g.computeVertexNormals(); return g; };
  put(tri(L / 2, top - y), L / 2, y, d, ivory);
  if (k.lod > 1) return;
  put(tri(L / 2 * 0.86, (top - y) * 0.84), L / 2, y + 0.08, d + 0.03, gold);
  put(tri(L / 2 * 0.78, (top - y) * 0.76), L / 2, y + 0.08, d + 0.06, field);
}

export { MARKET_BAYS };

/** zadní průčelí na Ovocný trh: tři vjezdy, čtyři okenní osy, dva sloupy mezi pilastry, vlys s reliéfem */
function market(k: TowerKit): void {
  const near = !k.lod, zOf = (x: number): number => Math.abs(x) < 6.3 ? -38.3 : -37.7;
  const put = (g: THREE.BufferGeometry, x: number, y: number, out: number, colour: string): void => { k.add(g.rotateY(Math.PI).translate(x, y, zOf(x) - out - (k.lod && out >= 0.05 ? 0.2 : 0)), colour); };
  for (const x of MARKET_BAYS.portals) put(near ? outline({ y: 0, w: 1.95, h: 3.8, top: 'round' }, 0, 3) : plane(1.95, 3.8).translate(0, 1.9, 0), x, 0.35, 0.06, green);
  for (const x of MARKET_BAYS.windows) {
    if (near) { put(outline({ y: 0, w: 1.75, h: 3.3, top: 'round' }, 0.25, 3), x, 9.9, 0.05, ivory); put(plane(2.2, 3), x, 7.5, 0.05, ivory); k.box(x, zOf(x) - 0.2, 2.2, 0.4, 9.55, 9.75, ivory); put(plane(1.9, 0.8), x, 10.2, 0.42, iron); }
    put(near ? outline({ y: 0, w: 1.75, h: 3.3, top: 'round' }, 0, 3) : plane(1.75, 3.2).translate(0, 1.6, 0), x, 9.9, 0.09, glass); put(plane(1.7, 2.6), x, 7.5, 0.09, glass);
    if (near) for (const [y, h] of [[11.4, 3], [7.5, 2.6]]) { put(plane(0.1, h), x, y, 0.12, bar); put(plane(1.7, 0.1), x, y + h * 0.15, 0.12, bar); }
  }
  put(plane(10.8, 0.75), 0, 14.4, 0.07, gold);
  for (const x of MARKET_BAYS.blind) {
    put(plane(3, 0.75), x, 14.4, 0.07, gold);
    if (near) for (const [y, h] of [[7.4, 2.4], [11.6, 3.3]]) { put(plane(2.6, h), x, y, 0.06, ivory); put(plane(2.25, h - 0.35), x, y, 0.09, mint); }
  }
  for (const x of [...MARKET_BAYS.pilasters, ...MARKET_BAYS.columns]) {
    const round = Math.abs(x) < 4, z = zOf(x) - (round ? 0.35 : 0.1);
    if (round) { k.add(new THREE.CylinderGeometry(0.42, 0.5, Y.order - Y.floor, near ? 9 : 5, 1, true).translate(x, (Y.floor + Y.order) / 2, z), ivory); k.box(x, z, 1.1, 1, Y.string, Y.floor, ivory); }
    else put(plane(0.95, Y.order - Y.string), x, (Y.order + Y.string) / 2, 0.12, ivory);
    if (near) k.prism(x, z, 0.55, 4, Y.order, Y.capital, gold, 0.8); else put(plane(1.1, Y.capital - Y.order), x, (Y.order + Y.capital) / 2, round ? 0.8 : 0.16, gold);
  }
}

/** krytá předsíň, schodiště, terasa na konzolách a litinový balkon jednoho boku */
function terrace(k: TowerKit, s: 1 | -1): void {
  const near = !k.lod, T = TERRACE, P = PORCH, low = -k.under, wall = 12.75, mid = (P.x0 + P.x1) / 2;
  const slab = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, c: string): void => { k.box(s * (x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, y0, y1, c); };
  slab(P.x0, P.x1, P.z0, P.z1, P.beam, P.top, ivory); slab(wall, T.x, T.z0, T.z1, 4.95, Y.terrace, ivory);
  // schody a jejich zděné zábradlí
  const { z0, z1, foot } = STAIR, X = s * P.x1, I = s * P.x0, flip = (q: number[][]): number[][] => s > 0 ? q : q.map((p) => [9, 10, 11, 6, 7, 8, 3, 4, 5, 0, 1, 2].map((i) => p[i]));
  quads(k, flip([[I, foot, z1, X, foot, z1, X, Y.terrace, z0, I, Y.terrace, z0]]), step);
  quads(k, flip([[X, low, z1, X, low, z0, X, Y.terrace + 0.95, z0, X, foot + 0.95, z1]]), ivory);
  if (near) quads(k, flip([[X, foot + 0.95, z1, X, Y.terrace + 0.95, z0, X - s * 0.3, Y.terrace + 0.95, z0, X - s * 0.3, foot + 0.95, z1], [X - s * 0.3, foot, z1, X - s * 0.3, foot + 0.95, z1, X - s * 0.3, Y.terrace + 0.95, z0, X - s * 0.3, Y.terrace, z0]]), rustic);
  for (const z of [P.z0 + 0.3, P.z1 - 0.3]) slab(P.x1 - 0.6, P.x1, z - 0.3, z + 0.3, low, P.beam, ivory);
  if (k.lod > 1) return;
  // plná balustráda se sloupky, volutové konzoly pod terasou
  const rail = (x: number, a: number, b: number): number[][] => [[x, Y.terrace, b, x, Y.terrace, a, x, Y.rail, a, x, Y.rail, b]];
  quads(k, flip(rail(s * T.x, T.z0, T.z1)), rustic);
  if (near) {
    quads(k, flip([[s * (T.x - 0.25), Y.terrace, T.z0, s * (T.x - 0.25), Y.terrace, T.z1, s * (T.x - 0.25), Y.rail, T.z1, s * (T.x - 0.25), Y.rail, T.z0], [s * T.x, Y.rail, T.z1, s * T.x, Y.rail, T.z0, s * (T.x - 0.25), Y.rail, T.z0, s * (T.x - 0.25), Y.rail, T.z1]]), ivory);
    for (const z of T.posts) { slab(T.x - 0.35, T.x + 0.08, z - 0.25, z + 0.25, Y.terrace, Y.rail + 0.1, ivory); quads(k, [[s * wall, 3.1, z - 0.2, s * wall, 3.1, z + 0.2, s * (T.x - 0.2), 4.95, z + 0.2, s * (T.x - 0.2), 4.95, z - 0.2]].flatMap((q) => s > 0 ? [[...q.slice(9), ...q.slice(6, 9), ...q.slice(3, 6), ...q.slice(0, 3)]] : [q]), rustic); }
  }
  // litinový balkon na osmi sloupcích a dva krajní na konzolách
  slab(wall, IRON.x, IRON.z0, IRON.z1, Y.balcony - 0.45, Y.balcony, iron);
  for (const [a, b] of IRON.wings) slab(wall, IRON.small, a, b, Y.balcony - 0.25, Y.balcony, ivory);
  if (!near) return;
  for (const z of IRON.posts) k.add(new THREE.CylinderGeometry(0.08, 0.14, Y.balcony - 0.45 - Y.rail, 4, 1, true).translate(s * (IRON.x - 0.12), (Y.rail + Y.balcony - 0.45) / 2, z), iron);
  for (const y of [Y.balcony + 0.12, Y.balcony + 0.95]) { slab(IRON.x - 0.05, IRON.x, IRON.z0, IRON.z1, y, y + 0.06, iron); for (const [a, b] of IRON.wings) slab(IRON.small - 0.05, IRON.small, a, b, y, y + 0.06, iron); }
  for (let z = IRON.z0; z < IRON.z1 + 0.1; z += 0.92) { const x = s * IRON.x; quads(k, flip([[x, Y.balcony, z + 0.05, x, Y.balcony, z - 0.05, x, Y.balcony + 0.98, z - 0.05, x, Y.balcony + 0.98, z + 0.05]]), iron); }
}

/** portikus k Rytířské: vjezd mezi pilíři, dvojice korintských sloupů, nápis a štít */
function portico(k: TowerKit): void {
  const near = !k.lod, zf = 38.3, g = GATE;
  // tmavý vjezd: ustupující stěna je naznačená plochou, v Ultra se otevírá doopravdy
  k.add((near ? outline(WIN.gate, 0, 5) : plane(2.9, 3.9).translate(0, 1.95, 0)).translate(0, 0.1, zf + 0.04), shade);
  if (near) { k.add(plane(2 * g.half, Y.floor - Y.band).translate(0, (Y.floor + Y.band) / 2, zf + 0.03), mint); for (const e of [-1, 1]) for (const [w, y0, y1, d] of [[3.05, Y.plinth, Y.band, 0.12], [3.2, Y.band, Y.string, 0.25], [3.05, Y.string, Y.floor, 0.12]]) k.box(e * (g.half + 1.525), zf - 0.3 + d / 2, w, 0.6 + d, y0, y1, ivory); }
  for (const x of COLUMNS.x) {
    const { z, r } = COLUMNS;
    k.add(new THREE.CylinderGeometry(r * 0.86, r, Y.order - Y.floor, near ? 12 : k.lod > 1 ? 4 : 6, 1, true).translate(x, (Y.floor + Y.order) / 2, z), ivory);
    if (near) { k.add(new THREE.CylinderGeometry(r, r * 1.3, 0.35, 10, 1, true).translate(x, Y.floor + 0.17, z), gold); k.add(new THREE.CylinderGeometry(r * 1.05, r * 0.85, 0.7, 8, 1, true).translate(x, Y.order + 0.35, z), gold); k.prism(x, z, r * 1.15, 4, Y.order + 0.6, Y.capital, gold, r * 1.65); }
    else k.add(new THREE.CylinderGeometry(r * 1.45, r * 0.9, Y.capital - Y.order, 4, 1, true).rotateY(Math.PI / 4).translate(x, (Y.order + Y.capital) / 2, z), gold);
  }
  gable(k, [CORNICE.find(([x, z]) => x > 0 && z > 39)![0], zf + EAVE], [-CORNICE.find(([x, z]) => x > 0 && z > 39)![0], zf + EAVE], Y.eaves - 0.05, Y.portico + 0.05, 0.02, ivory);
  if (near) { motto(k); k.add(new THREE.CircleGeometry(0.55, 6).translate(0, 19.25, zf + EAVE + 0.12), '#8d3a33'); }
}

export function estatesTheatre(k: TowerKit): void {
  const near = !k.lod, far = k.lod > 1, low = -k.under;
  // kolize: obrys zdí, předsíně se schodištěm a pilíře portiku jsou jeho součástí
  k.wall(PLAN.flat(), Y.eaves);
  k.wall([11, -28, 12.9, -28, 12.9, -22.6, 11, -22.6], Y.string); // přístavek k Ovocnému trhu
  for (const s of [-1, 1]) k.wall([[s * PORCH.x0, STAIR.z0], [s * PORCH.x1, STAIR.z0], [s * PORCH.x1, PORCH.z1], [s * PORCH.x0, PORCH.z1]].flat(), PORCH.top);
  // přízemí s pásovou rustikou, patro, kladí a římsa
  const lip = outset(PLAN, 0.14), sill = outset(PLAN, 0.24);
  if (near) skirt(k, lip, low, lip, Y.plinth, plinth);
  skirt(k, PLAN, low, PLAN, far ? Y.band : 5.15, rustic);
  if (far) skirt(k, PLAN, Y.band, PLAN, Y.floor, ivory); else { skirt(k, sill, Y.band, sill, Y.string, ivory); skirt(k, PLAN, 5.15, PLAN, Y.floor, ivory); }
  skirt(k, UPPER, Y.floor, UPPER, Y.capital, mint);
  if (near) for (const y of [1.7, 2.6, 3.5, 4.4]) { const q = outset(PLAN, 0.012); skirt(k, q, y, q, y + 0.06, plinth); }
  skirt(k, PLAN, Y.capital, PLAN, Y.cornice, ivory);
  if (near) { const a = outset(PLAN, 0.1), b = outset(PLAN, 0.28); skirt(k, a, Y.frieze, b, Y.frieze + 0.35, bar); skirt(k, b, Y.frieze + 0.35, b, Y.cornice, gold); skirt(k, b, Y.cornice, CORNICE, Y.cornice + 0.1, ivory); skirt(k, CORNICE, Y.cornice + 0.1, CORNICE, Y.eaves, ivory); }
  else { if (!far) skirt(k, PLAN, Y.frieze, outset(PLAN, 0.28), Y.cornice, gold); skirt(k, far ? PLAN : outset(PLAN, 0.28), Y.cornice, CORNICE, far ? Y.eaves : Y.cornice + 0.2, ivory); if (!far) skirt(k, CORNICE, Y.cornice + 0.2, CORNICE, Y.eaves, ivory); }
  // podlaha a podhled za sloupy portiku
  quads(k, [[-5, Y.floor, 38.3, 5, Y.floor, 38.3, 5.15, Y.floor, 35.1, -5.15, Y.floor, 35.1], [-5.15, Y.capital, 35.1, 5.15, Y.capital, 35.1, 5, Y.capital, 38.3, -5, Y.capital, 38.3]], ivory);
  // jevištní věž a větrací nástavby se štíty
  for (const v of [STAGE, ...VENTS]) {
    skirt(k, v.p, v.foot, v.p, v.eaves, v === STAGE ? '#d9cfb8' : metal);
    const [, , [x, z1]] = v.p, z0 = v.p[0][1];
    quads(k, [[-x, v.eaves, z1, x, v.eaves, z1, 0, v.ridge, z1, 0, v.ridge, z1], [x, v.eaves, z0, -x, v.eaves, z0, 0, v.ridge, z0, 0, v.ridge, z0]], v === STAGE ? '#d9cfb8' : metal);
  }
  // krytina: líce se otočí vzhůru podle normály
  for (const [skin, colour] of [['tile', tile], ['metal', metal]] as const) {
    const pos: number[] = [], A = new THREE.Vector3(), B = new THREE.Vector3();
    for (const r of roofs()) if (r.skin === skin) for (let i = 1; i < r.p.length - 1; i++) {
      const [a, b, c] = [r.p[0], r.p[i], r.p[i + 1]]; A.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(B.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]));
      if (A.y >= 0) pos.push(...a, ...b, ...c); else pos.push(...a, ...c, ...b);
    }
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); k.add(g, colour, skin === 'metal' ? 0.3 : 0);
  }
  // boční a zadní štíty
  const S = SIDE_GABLE, x = 12.75 + EAVE;
  for (const s of [-1, 1] as const) gable(k, [s * x, S.z - s * S.half], [s * x, S.z + s * S.half], Y.eaves, S.top, 0.08, ivory);
  gable(k, [-REAR_GABLE.half - 0.7, -38.3 - EAVE], [REAR_GABLE.half + 0.7, -38.3 - EAVE], Y.eaves, REAR_GABLE.top, 0.06, ivory);
  // nízký přístavek k Ovocnému trhu na východním boku (OSM), v modelu IPR chybí
  k.box(11.95, -25.3, 1.9, 5.4, low, Y.string, rustic);
  portico(k);
  for (const s of [-1, 1] as const) terrace(k, s);
  if (far) return;
  for (const f of FACES) openings(k, f);
  market(k);
}

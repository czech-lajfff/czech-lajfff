// Kostel Nejsvětějšího Salvátora v Klementinu (1578–1602, kupole 1648–1649, portikus Carlo Lurago a Francesco Caratti 1653, sochy
// Jan Jiří Bendl 1659, věže František Maxmilián Kaňka 1714) v nízké až vysoké úrovni. Rozměry sdílí s Ultra v klementinumPlan.ts.
import * as THREE from 'three';
import type { TowerKit } from './towerModels';
import { quads, skirt } from './nationalTheatre';
import { frame, outset, type XZ } from './nationalTheatrePlan';
import { CHURCH, FRONT, gableLine, octagon, rect4 } from './klementinumPlan';

const plaster = '#c5bba4', trim = '#d0c6af', stucco = '#b4a88e', roof = '#a5573d', copper = '#74b09c', green = '#4f8574', glass = '#474c4d', figure = '#625d53', door = '#4a4038', gold = '#d1a94c';
const at3 = (p: XZ, y: number): number[] => [p[0], y, p[1]];
const tris = (k: TowerKit, list: number[][], colour: string): void => { const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(list.flat(), 3)); g.computeVertexNormals(); k.add(g, colour); };

/** okno s půlkruhovým záklenkem od paty v počátku, `r` poloviční šířka */
function round(r: number, spring: number): THREE.BufferGeometry {
  const p = [new THREE.Vector2(-r, 0), new THREE.Vector2(r, 0)];
  for (let i = 0; i <= 5; i++) p.push(new THREE.Vector2(r * Math.cos(i / 5 * Math.PI), spring + r * Math.sin(i / 5 * Math.PI)));
  return new THREE.ShapeGeometry(new THREE.Shape(p));
}

/** průčelí s portikem v místním rámci čela, otočené k západu */
function facade(k: TowerKit): void {
  const start = k.group.children.length, near = !k.lod, F = FRONT, low = -k.under, z1 = F.wall;
  const flat = (s: number, y0: number, y1: number, w: number, z: number, colour: string): void => { k.add(new THREE.PlaneGeometry(w, y1 - y0).translate(s, (y0 + y1) / 2, z), colour); };
  const arch = (w: number, spring: number, y0: number, seg: number): THREE.Path => { const p = new THREE.Path(); p.moveTo(-w / 2, y0); p.lineTo(w / 2, y0); p.lineTo(w / 2, spring); p.absarc(0, spring, w / 2, 0, Math.PI, false); p.closePath(); void seg; return p; };
  if (k.lod > 1) { // z dálky hranol portiku s tmavými oblouky
    quads(k, [[-F.half, low, 0, F.half, low, 0, F.half, F.parapet, 0, -F.half, F.parapet, 0], [F.half, low, 0, F.half, low, z1, F.half, F.parapet, z1, F.half, F.parapet, 0], [-F.half, low, z1, -F.half, low, 0, -F.half, F.parapet, 0, -F.half, F.parapet, z1], [-F.half, F.parapet, 0, F.half, F.parapet, 0, F.half, F.parapet, z1, -F.half, F.parapet, z1]], plaster);
    for (const a of F.arches) flat(a.s, 0.3, a.spring + a.w * 0.4, a.w * 0.92, 0.06, '#7d7566');
  } else {
    const n = near ? 5 : 3, shape = new THREE.Shape([[-F.half, low], [F.half, low], [F.half, F.cornice], [-F.half, F.cornice]].map(([x, y]) => new THREE.Vector2(x, y)));
    for (const a of F.arches) shape.holes.push(new THREE.Path(arch(a.w, a.spring, low + 0.02, n).getPoints(n).map((p) => new THREE.Vector2(p.x + a.s, p.y))));
    k.add(new THREE.ShapeGeometry(shape, n), plaster);
    // boky portiku, ostění oblouků a strop
    quads(k, [[F.half, low, 0, F.half, low, z1, F.half, F.cornice, z1, F.half, F.cornice, 0], [-F.half, low, z1, -F.half, low, 0, -F.half, F.cornice, 0, -F.half, F.cornice, z1]], plaster);
    // V závětří portiku je méně oblohového světla než na průčelí.
    // Zadní omítka zůstává za portály a okny, před stěnou lodi.
    flat(0, low, F.order + 0.1, 2 * F.half, z1, '#786f60');
    for (const a of F.arches) {
      // Vynechat práh, zachovat poslední úsek zpět k patě levého ostění.
      const pts = arch(a.w, a.spring, low, n).getPoints(n).slice(1);
      quads(k, pts.slice(1).map((q, i) => {
        const p = pts[i];
        return [a.s + p.x, p.y, 0, a.s + q.x, q.y, 0, a.s + q.x, q.y, z1, a.s + p.x, p.y, z1];
      }), '#938774');
    }
    // kladí s římsou a balustráda
    k.box(0, 0.05 + z1 / 2, F.half * 2 + 0.3, -z1 + 0.4, F.order + 0.1, F.cornice - 0.4, trim); k.box(0, 0.1 + z1 / 2, F.half * 2 + 1.2, -z1 + 1.1, F.cornice - 0.4, F.parapet, trim);
    k.box(0, -0.1, F.half * 2, 0.4, F.parapet, F.rail, near ? stucco : trim);
    for (const s of F.pilasters) { if (!near) { flat(s, low, F.order, 0.95, 0.12, trim); continue; } k.box(s, 0, 0.92, 0.5, F.pedestal, F.order, trim); k.box(s, 0, 1.2, 0.8, low, F.pedestal, stucco); k.box(s, 0, 1.15, 0.7, F.order - 0.75, F.order, stucco); k.box(s, -0.1, 0.95, 0.55, F.parapet, F.rail + 0.05, trim); }
    // portály a okna v podloubí
    for (const a of F.arches) { flat(a.s, 0.1, a.s ? 3.1 : 4.4, a.s ? 1.5 : 2.5, z1 + 0.1, door); flat(a.s, a.s ? 5.6 : 6.4, a.s ? 7.4 : 7.9, a.s ? 1.5 : 2.4, z1 + 0.1, glass); if (near) { flat(a.s, 0, a.s ? 3.4 : 4.9, a.s ? 2.1 : 3.6, z1 + 0.05, '#b08a77'); tris(k, [[a.s - (a.s ? 1.4 : 2.3), a.s ? 3.5 : 5, z1 + 0.15, a.s + (a.s ? 1.4 : 2.3), a.s ? 3.5 : 5, z1 + 0.15, a.s, a.s ? 4.2 : 6, z1 + 0.15]], trim); } }
  }
  // štítová stěna nad portikem
  const line = gableLine(k.lod > 1 ? 2 : near ? 6 : 3), z = z1 + 0.05, back = z - 1.1, face = [[-F.half, F.parapet - 0.6], [F.half, F.parapet - 0.6], [F.half, F.shoulder[1]], ...[...line].reverse(), [-F.half, F.shoulder[1]]] as XZ[];
  for (const e of [0, 1]) k.add(new THREE.ShapeGeometry(new THREE.Shape(face.map(([x, y]) => new THREE.Vector2(x, y)))).rotateY(e * Math.PI).translate(0, 0, e ? back : z), plaster);
  const top = [[F.half, F.parapet], [F.half, F.shoulder[1]], ...[...line].reverse(), [-F.half, F.shoulder[1]], [-F.half, F.parapet]] as XZ[];
  quads(k, top.slice(1).map((q, i) => { const p = top[i]; return [p[0], p[1], z, p[0], p[1], back, q[0], q[1], back, q[0], q[1], z]; }), stucco);
  { const h = F.gableHalf, y = F.gable, o = z + 0.35; quads(k, [[-h, y - 0.1, o, h, y - 0.1, o, h, y, o, -h, y, o]], trim); tris(k, [[-h, y, o, h, y, o, 0, F.apex, o], [h, y, back, -h, y, back, 0, F.apex, back]], trim); quads(k, [[-h, y - 0.1, o, -h, y - 0.1, back, h, y - 0.1, back, h, y - 0.1, o], [h, y, o, h, y, back, 0, F.apex, back, 0, F.apex, o], [0, F.apex, o, 0, F.apex, back, -h, y, back, -h, y, o]], k.lod ? trim : '#6c665b'); }
  if (k.lod > 1) k.box(0, z - 0.4, 0.8, 0.8, F.apex - 0.4, F.statue + 2.3, figure);
  else {
    const saint = (s: number, y: number, zz: number, h: number): void => { const c = (r0: number, r1: number, y0: number, y1: number, sides: number): void => { k.add(new THREE.CylinderGeometry(r1, r0, y1 - y0, sides, 1, true).translate(s, (y0 + y1) / 2, zz), figure); }; if (!near) { c(0.42, 0.18, y, y + h, 3); return; } c(0.4, 0.26, y, y + h * 0.8, 5); c(0.2, 0.1, y + h * 0.78, y + h, 4); };
    for (const [s, y, fore] of F.saints) { const base = y + (fore ? 0.1 : 0); if (!fore) k.box(s, z - 0.35, 0.7, 0.7, y > 20 ? F.gable + (F.apex - F.gable) * (1 - Math.abs(s) / F.gableHalf) - 0.35 : F.shoulder[1], base, trim); saint(s, base, fore ? -0.1 : z - 0.35, fore ? 2.1 : 2); }
    k.box(0, z - 0.4, 1, 0.8, F.apex - 0.4, F.statue, trim); saint(0, F.statue, z - 0.4, 2.35);
    // nika se sochou, okno a pilastry štítu
    flat(0, 13.4, 15.4, 2.3, z + 0.06, glass); flat(0, 16, 19.2, 1.5, z + 0.12, stucco);
    if (near) { flat(0, 15.7, 19.8, 3, z + 0.06, trim); saint(0, 16.3, z + 0.3, 2); for (const s of [-5, -3.7, 3.7, 5]) { flat(s, F.parapet, 20.9, 0.95, z + 0.07, trim); flat(s, 19.2, 20.2, 1.1, z + 0.1, stucco); } for (const e of [-1, 1]) flat(e * 7.2, 14.1, 15.9, 1.5, z + 0.06, stucco); tris(k, [[-4.4, F.gable + 0.35, z + 0.42, 4.4, F.gable + 0.35, z + 0.42, 0, F.apex - 0.6, z + 0.42]], stucco); }
  }
  const g = new THREE.Group(); g.add(...k.group.children.slice(start)); g.position.set(F.x, 0, F.z); g.rotation.y = -Math.PI / 2; k.group.add(g);
}

/** okap lodi bez přesahu do průčelí */
const eaves = (o: number): XZ[] => outset(CHURCH.nave, o).map(([x, z]): XZ => [Math.max(x, CHURCH.west), z]);

export function salvator(k: TowerKit): void {
  const C = CHURCH, near = !k.lod, low = -k.under, nave = C.nave, far = k.lod > 1;
  // kolize: loď, pilíře a boky portiku; pod oblouky se projde
  k.wall(nave.flat(), C.eaves);
  { const X = (o: number): number => FRONT.x - o, blocks: [number, number][] = [[-FRONT.half, -8.75], [-5.75, -2.9], [2.9, 5.75], [8.75, FRONT.half]]; for (const [a, b] of blocks) k.wall(rect4(X(0.35), X(-1.1), a + FRONT.z, b + FRONT.z).flat(), FRONT.cornice); for (const e of [-1, 1]) k.wall(rect4(X(0), C.west, FRONT.z + e * FRONT.half - 0.3, FRONT.z + e * FRONT.half + 0.3).flat(), FRONT.cornice); }
  for (const [x, z] of C.towers) k.wall(rect4(x - C.towerHalf, x + C.towerHalf, z - C.towerHalf, z + C.towerHalf).flat(), C.towerTop);
  // loď
  skirt(k, nave, low, nave, C.eaves, plaster);
  if (!far) { const eave = eaves(0.45); quads(k, nave.slice(1).map((q, i) => { const p = nave[i]; return [...at3(p, C.eaves - 0.9), ...at3(eave[i], C.eaves - 0.1), ...at3(eave[i + 1], C.eaves - 0.1), ...at3(q, C.eaves - 0.9)]; }), trim); }
  const o = far ? 0 : 0.45, eave = eaves(o), a0: XZ = [C.terrace, eave[0][1]], a9: XZ = [C.terrace, eave[9][1]], W: number[] = [C.hip, C.ridge, 0.1], E: number[] = [C.east, C.ridge, -0.1], y = C.eaves - 0.1;
  tris(k, [[...at3(eave[1], y), ...at3(a0, y), ...W], [...at3(eave[1], y), ...W, ...E], [...at3(eave[8], y), ...E, ...W], [...at3(eave[8], y), ...W, ...at3(a9, y)], [...at3(a9, y), ...W, ...at3(a0, y)], ...[1, 2, 3, 4, 5, 6, 7].map((i) => [...at3(eave[i], y), ...E, ...at3(eave[i + 1], y)])], roof);
  quads(k, [[...at3(eave[0], y), ...at3(eave[9], y), ...at3(a9, y), ...at3(a0, y)]], '#7a7f80');
  // kupole nad křížením
  { const { x, z, r, foot, eaves, tip, cross } = C.drum, p = octagon(x, z, r), q = octagon(x, z, r + 0.5); skirt(k, p, foot, p, eaves, plaster); if (!far) skirt(k, p, eaves - 0.7, q, eaves, trim); tris(k, q.map((a, i) => [...at3(a, eaves), x, tip, z, ...at3(q[(i + 1) % 8], eaves)]), copper);
    if (!far) for (let i = 0; i < 8; i++) { const a = p[i], b = p[(i + 1) % 8], { f, yaw } = { f: frame(a, b), yaw: frame(a, b).yaw }, m = k.add(new THREE.PlaneGeometry(1.7, 3.6), glass); m.rotation.y = yaw; m.position.set((a[0] + b[0]) / 2 + 0.07 * f.v, 25.5, (a[1] + b[1]) / 2 - 0.07 * f.u); }
    k.add(new THREE.CylinderGeometry(0.02, 0.09, cross - tip + 0.3, 3, 1, true).translate(x, (cross + tip) / 2, z), gold); if (near) k.add(new THREE.IcosahedronGeometry(0.32, 0).translate(x, tip + 0.6, z), gold); }
  // dvojice věží
  for (const [x, z] of C.towers) {
    const h = C.towerHalf, p = rect4(x - h, x + h, z - h, z + h); skirt(k, p, far ? C.eaves : low, p, C.towerTop, plaster);
    if (!far) for (const [y0, d] of near ? [[22.6, 0.2], [C.belfry - 0.2, 0.2], [C.towerTop - 0.6, 0.5]] : [[C.towerTop - 0.6, 0.5]]) { const q = outset(p, d); skirt(k, p, y0, q, y0 + 0.4, trim); quads(k, q.map((a, i) => [...at3(a, y0 + 0.4), ...at3(p[i], y0 + 0.6), ...at3(p[(i + 1) % 4], y0 + 0.6), ...at3(q[(i + 1) % 4], y0 + 0.4)]), trim); }
    for (let i = 0; i < 4; i++) { const f = frame(p[i], p[(i + 1) % 4]), m = k.add(near ? round(0.8, 2.3) : new THREE.PlaneGeometry(1.6, 3).translate(0, 1.5, 0), glass); m.rotation.y = f.yaw; m.position.set((p[i][0] + p[(i + 1) % 4][0]) / 2 + 0.06 * f.v, 25.2, (p[i][1] + p[(i + 1) % 4][1]) / 2 - 0.06 * f.u); }
    const S = C.spire, list = far ? [S[0], S[3], S[6], S[8], S[15]] : near ? S : [S[0], S[3], S[5], S[7], S[8], S[10], S[12], S[15]], n = far ? 4 : near ? 8 : 6;
    for (let i = 1; i < list.length; i++) k.add(new THREE.CylinderGeometry(list[i][0], list[i - 1][0], list[i][1] - list[i - 1][1], n, 1, true).rotateY(Math.PI / n).translate(x, (list[i][1] + list[i - 1][1]) / 2, z), near && i === 7 ? glass : green);
    k.add(new THREE.CylinderGeometry(0.02, 0.06, C.cross - 42.2, 3, 1, true).translate(x, (C.cross + 42.2) / 2, z), gold); if (near) { k.add(new THREE.IcosahedronGeometry(0.28, 0).translate(x, 42.4, z), gold); k.box(x, z, 0.08, 0.7, 43.4, 43.52, gold); }
  }
  // jižní a severní stěna: pilastry a obloukové okno v každém poli
  if (!far) for (const e of [-1, 1]) { const z = e > 0 ? 11.6 : -11.2, B = C.buttress; for (const [i, x] of B.entries()) { if (near) { if (e > 0) k.box(x, z, 1.05, 0.7, low, C.eaves - 1, trim); } if (i + 1 < B.length) { const m = k.add(near ? round(1.15, 4) : new THREE.PlaneGeometry(2.3, 4.9).translate(0, 2.45, 0), glass); m.rotation.y = e > 0 ? 0 : Math.PI; m.position.set((x + B[i + 1]) / 2, 10.6, z + e * 0.07); } } }
  facade(k);
}

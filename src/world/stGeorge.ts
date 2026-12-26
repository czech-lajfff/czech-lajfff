// Bazilika svatého Jiří v nízké až vysoké úrovni. Rozměry jsou v stGeorgePlan.ts (sdílí je Ultra), osa x vede od západního
// portálu k apsidě.
import * as THREE from 'three';
import { distantTower } from './distantTower';
import { AISLE, ANNEX, APSE, CHAPEL, FRONT, LUDMILA, NAVE, NORTH, ROOFS, SQUARE, TOWER, TOWERS_AT, TURRET } from './stGeorgePlan';
import type { TowerKit } from './towerModels';

const limestone = '#e5dcc9', tile = '#a4513b', ochre = '#b95d4e', trim = '#f2d9b2', dark = '#494543', band = '#85503d', stone = '#b7a587';

/** deska průčelí v rovině stěny (u od osy portálu k jihu, y) */
function front(k: TowerKit, x: number, profile: number[][], color: string, depth: number) {
  const shape = new THREE.Shape(profile.map(([u, y]) => new THREE.Vector2(FRONT.z + u, y)));
  k.add(new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(x, 0, 0), color);
}

export function stGeorge(k: TowerKit) {
  k.matteOnly = true;
  const wall = (p: number[], h: number) => k.wall(p, h);
  const box = (x0: number, x1: number, z0: number, z1: number, h: number, color: string, solid = true) => {
    if (k.lod < 2) k.box((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, -k.under, h, color);
    if (solid) wall([x0, z0, x1, z0, x1, z1, x0, z1], h);
  };
  const N = NAVE, A = APSE, C = CHAPEL, fx = FRONT.x + 1.4, mid = (C.z0 + C.z1) / 2;
  // obrys hlavní a příčné lodi, k východu zakrytý kaplí sv. Ludmily a jižní věží
  const plan = [[N.x0, N.n0], [N.x1, N.n1], [N.x1, 4.9], [13.9, 4.9], [13.9, 7.5], [6.7, 7.5], [6.7, 5.65], [N.x0, N.s0]] as [number, number][];
  wall(plan.flat(), N.eave);
  wall(Array.from({ length: 12 }, (_, i) => [A.x + A.r * Math.cos((i * Math.PI) / 6), A.z + A.r * Math.sin((i * Math.PI) / 6)]).flat(), A.eave);
  wall(LUDMILA.plan.concat([[13.8, 4.3]]).flat(), LUDMILA.eave);
  box(N.x0, NORTH.x1, NORTH.z0, -3, NORTH.eave, limestone);
  box(N.x0, ANNEX.x1, 5, AISLE.z, AISLE.eave, limestone); box(ANNEX.x0, ANNEX.x1, AISLE.z - 0.2, ANNEX.z1, AISLE.eave, limestone);
  box(C.x0, C.x1, C.z0, C.z1, C.eave, '#e6d6b8');
  box(FRONT.x, fx, FRONT.z + FRONT.n, FRONT.z + FRONT.s, FRONT.side, ochre);
  for (const t of TOWERS_AT) box(t.x - t.w / 2, t.x + t.w / 2, t.z - t.d / 2, t.z + t.d / 2, TOWER.eave, limestone);
  if (k.lod === 2) {
    // Od 200 m zůstává hřeben, nestejně široké věže a barva průčelí i s krémovými poli.
    // Jen líce, které jsou zvenku vidět: červené průčelí, kaple pod pultem a apsida jako klín
    const y0 = -k.under, face = (color: string, ...polygons: number[][][]) => {
      const list = polygons.flatMap((p) => p.slice(2).flatMap((q, i) => [...p[0], ...p[i + 1], ...q]));
      k.add(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(list, 3)), color).geometry.computeVertexNormals();
    };
    const x = FRONT.x - 0.25, f = (u: number, y: number) => [x, y, FRONT.z + u], g = (u: number, y: number) => [x - 0.3, y, FRONT.z + u], { n, s, top } = FRONT;
    face('#b47667', [f(n, y0), f(s, y0), f(s, 12.5), f(0, top), f(n, 12.5)]);
    face(trim, [g(-3.6, 17.3), g(3.6, 17.3), g(0, 19.7)]); face(dark, [g(-0.8, 8.2), g(0.8, 8.2), g(0.8, 11.7), g(-0.8, 11.7)]);
    // Světlé svislé výplně mezi červenými pilastry, jako na blízkém průčelí.
    // V siluetě musí mít výplně větší odstup než 5 cm, jinak se z 850 m
    // v hloubkovém bufferu střídají s červenou plochou štítu.
    for (const u of [-6.35, -3.03, 3.03, 6.35]) {
      const outer = Math.abs(u) > 4, r = outer ? 0.77 : 0.55, top = outer ? 10.5 : 12.5;
      face('#efdfc4', [g(u - r, 3.5), g(u + r, 3.5), g(u + r, top), g(u - r, top)]);
    }
    // Sanktusník za štítem. Čtyři boky lucerny a dvě úrovně měděné báně.
    const t = TURRET, point = (i: number, r: number, y: number) =>
      [t.x + r * Math.cos(i * Math.PI / 2), y, t.z + r * Math.sin(i * Math.PI / 2)];
    for (let i = 0; i < 4; i++) {
      const j = i + 1, a = point(i, t.r, t.eave), b = point(j, t.r, t.eave);
      const c = point(i, t.r + 0.3, t.eave + 1.1), d = point(j, t.r + 0.3, t.eave + 1.1);
      face('#507267', [point(i, t.r, 16), a, b, point(j, t.r, 16)]);
      face('#7b9d8b', [a, c, d, b], [c, [t.x, t.top, t.z], d]);
    }
    const c0 = C.eave, c1 = C.lantern.y;
    face('#e6d6b8', [[x, y0, C.z0], [x, y0, C.z1], [x, c0, C.z1], [x, c1, C.z0]], [[x, y0, C.z1], [C.x1, y0, C.z1], [C.x1, c0, C.z1], [x, c0, C.z1]], [[C.x1, y0, C.z1], [C.x1, y0, C.z0], [C.x1, c1, C.z0], [C.x1, c0, C.z1]]);
    face('#544944', [[x, c0, C.z1], [C.x1, c0, C.z1], [C.x1, c1, C.z0], [x, c1, C.z0]]);
    k.hipRoof(-1.2, 0.8, 43.4, 15.8, 40, 12.5, N.ridge, tile);
    const e0 = A.x, e1 = A.x + A.r + 0.3, r = A.r, y1 = A.eave;
    const w0 = x, w1 = 20, z0 = FRONT.z + n, z1 = 8.7, h = 12.5;
    face(limestone, [[w0, y0, z1], [w1, y0, z1], [w1, h, z1], [w0, h, z1]], [[w1, y0, z1], [w1, y0, z0], [w1, h, z0], [w1, h, z1]], [[w1, y0, z0], [w0, y0, z0], [w0, h, z0], [w1, h, z0]]);
    face(limestone, [[e0, y0, r], [e1, y0, 0], [e1, y1, 0], [e0, y1 + 1, r]], [[e1, y0, 0], [e0, y0, -r], [e0, y1 + 1, -r], [e1, y1, 0]], [[e0, y1 + 1, r], [e1, y1, 0], [e0, y1 + 1, -r]]);
    for (const t of TOWERS_AT) {
      const { x, z } = t, a = t.w / 2, b = t.d / 2;
      distantTower(k, [[x - a, z - b], [x + a, z - b], [x + a, z + b], [x - a, z + b]], TOWER.eave, [x, TOWER.top, z], limestone, '#d7cdb8');
      // Dvě řady sdružených oken splynou v jeden tmavší pruh. Stejně jako na
      // západním průčelí v dálce nestačí několik centimetrů k oddělení od zdi.
      for (const [nx, nz, d] of [[1, 0, a], [-1, 0, a], [0, 1, b], [0, -1, b]]) {
        const p = (u: number, y: number) => [x + nx * (d + 0.3) + nz * u, y, z + nz * (d + 0.3) - nx * u];
        face('#8d8475', [p(-1.25, 21.6), p(1.25, 21.6), p(1.25, 27.1), p(-1.25, 27.1)]);
      }
    }
    return;
  }
  // lodě s kaplí sv. Ludmily: stěny po okap, přesah střech nad nimi zavírají podhledy
  const mass = (p: [number, number][], h: number) => k.add(new THREE.ExtrudeGeometry(new THREE.Shape(p.map(([x, z]) => new THREE.Vector2(x, -z))), { depth: h + k.under, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, -k.under, 0), limestone);
  mass(plan, N.eave);
  const roofs: number[] = [];
  for (const p of ROOFS) {
    const up = (p[1][2] - p[0][2]) * (p[2][0] - p[0][0]) - (p[1][0] - p[0][0]) * (p[2][2] - p[0][2]) > 0, q = up ? p : [...p].reverse();
    for (let i = 1; i + 1 < q.length; i++) roofs.push(...q[0], ...q[i], ...q[i + 1]);
  }
  // podhledy okapů: hrana střechy a líc zdi pod ní po směru, ve kterém je vnějšek vpravo
  const soffits: number[] = [], soffit = (y: number, wallY: number, edge: number[][], face: number[][]) => {
    for (let i = 0; i + 1 < edge.length; i++) {
      const [a, b] = [edge[i], edge[i + 1]].map(([x, z]) => [x, y, z]), [c, d] = [face[i], face[i + 1]].map(([x, z]) => [x, wallY - 0.02, z]);
      soffits.push(...a, ...c, ...b, ...b, ...c, ...d);
    }
  };
  soffit(15.3, N.eave, [[-22.4, 6.8], [6.4, 6.1], [6.4, 7.5]], [[N.x0, N.s0 - 0.02], [6.72, 5.63], [6.72, 7.5]]);
  soffit(15.3, N.eave, [[20.2, -4.9], [-22.4, -3.6]], [[20.2, N.n1 + 0.02], [N.x0, N.n0 + 0.02]]);
  soffit(13.3, NORTH.eave, [[12.2, -7], [-22.4, -7.5]], [[12.2, NORTH.z0 + 0.02], [N.x0, NORTH.z0 + 0.02]]);
  soffit(9.9, AISLE.eave, [[-22.4, 9.1], [2.9, 9.1], [2.9, 14.2], [7.1, 14.2]], [[N.x0, AISLE.z - 0.02], [3.22, AISLE.z - 0.02], [3.22, ANNEX.z1 - 0.02], [7.1, ANNEX.z1 - 0.02]]);
  soffit(14.1, LUDMILA.eave, [[13.8, 11.6], [21.8, 11.6], [23.7, 8.95], [23.7, 6.05], [20.8, 3.95]], LUDMILA.plan.map(([x, z]) => [x - (x > 14 ? 0.02 : 0), z]));
  k.add(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(soffits, 3)), trim).geometry.computeVertexNormals();
  const cover = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(roofs, 3)); cover.computeVertexNormals(); k.add(cover, tile);
  const gable = k.add(new THREE.ShapeGeometry(new THREE.Shape([[-4.4, 15], [4.9, 15.2], [0, N.ridge], [-4.7, 16.4]].map(([a, b]) => new THREE.Vector2(a, b)))), limestone); gable.rotation.y = Math.PI / 2; gable.position.x = N.x1;
  // západní konec střech přesahuje průčelí do stran i nad boční díly, bez zdi by tudy bylo vidět skrz
  const west = k.add(new THREE.ShapeGeometry(new THREE.Shape([[-7.5, 9], [9.1, 9], [9.1, 9.9], [6.8, 11.6], [6.8, 15.3], [N.r0, N.ridge], [-3.6, 15.3], [-3.6, 14.8], [-7.5, 13.3]].map(([z, y]) => new THREE.Vector2(z, y)))), limestone); west.rotation.y = -Math.PI / 2; west.position.x = N.x0;
  mass(LUDMILA.plan.concat([[13.8, 4.3]]), LUDMILA.eave);
  k.prism(A.x, A.z, A.r, 12, -k.under, A.eave, limestone);
  k.spire(A.x, A.z, A.r + 0.35, 12, A.eave, A.top, '#c7bfad');
  // okna závěru jako ploché výplně: kaple sv. Ludmily a apsida, na stejných osách jako v Ultra
  const pane = (x: number, z: number, nx: number, nz: number, width: number, y: number, h: number, tip: number) => {
    const r = width / 2, m = k.add(new THREE.ShapeGeometry(new THREE.Shape([[-r, 0], [r, 0], [r, h], [0, h + tip], [-r, h]].map(([a, b]) => new THREE.Vector2(a, b)))), dark);
    m.rotation.y = Math.atan2(nx, nz); m.position.set(x + nx * 0.03, y, z + nz * 0.03);
  };
  LUDMILA.plan.slice(1).forEach(([x1, z1], i) => {
    const [x0, z0] = LUDMILA.plan[i], len = Math.hypot(x1 - x0, z1 - z0), nx = -(z1 - z0) / len, nz = (x1 - x0) / len;
    for (const t of i ? [0.5] : [0.3, 0.74]) pane(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, nx, nz, 0.95, 8, 3.3, 0.8);
  });
  for (const deg of [-60, 0, 60]) { const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180), d = A.r * Math.cos(Math.PI / 12); pane(A.x + c * d, A.z + s * d, c, s, 0.5, 6, 2, 0.25); }
  // kaple sv. Jana Nepomuckého přisazená k západnímu čelu
  const L = C.lantern;
  k.hipRoof((C.x0 + C.x1) / 2, mid, 9, 7.2, 2.4, C.eave, L.y + 0.2, '#544944');
  k.prism(L.x, L.z, 1.3, 8, L.y - 0.8, L.eave, limestone);
  k.spire(L.x, L.z, 1.7, 8, L.eave, L.top - 0.6, '#7b9d8b');
  if (k.lod < 2) { const t = TURRET; k.prism(t.x, t.z, t.r, 6, 19, t.eave, '#7b9d8b'); k.spire(t.x, t.z, t.r + 0.3, 6, t.eave, t.top - 1.4, '#7b9d8b'); }

  // Štítová zeď: vykrojené boční díly přecházejí do užšího patra se štítem.
  const c = FRONT.cornice, up = FRONT.upper, e = FRONT.eave, s = FRONT.side;
  front(k, fx, [[FRONT.n, s], [FRONT.n, 12], [-6.2, 12.3], [-4.9, c], [-up, c], [-up, e], [up, e], [up, c], [4.9, c], [6.2, 12.3], [FRONT.s, 12], [FRONT.s, s]], ochre, 1.4);
  front(k, fx, [[-up - 0.6, e - 0.1], [0, FRONT.top], [up + 0.6, e - 0.1]], band, 1.6);
  front(k, FRONT.x - 0.2, [[-3.6, e + 0.15], [0, FRONT.top - 0.7], [3.6, e + 0.15]], trim, 0.04);
  for (const [a, b] of [[FRONT.n - 0.1, -1.3], [1.3, FRONT.s + 0.1]]) k.box(FRONT.x - 0.16, FRONT.z + (a + b) / 2, 0.52, b - a, s - 0.4, s, ochre);
  // okna nad jižní lodí na stejných osách jako v Ultra
  const slant = (N.s0 - 5.65) / (6.7 - N.x0);
  for (const d of [5, 12.2, 19.4, 26]) { const m = k.add(new THREE.PlaneGeometry(0.9, 1.7), dark); m.rotation.y = Math.atan(slant); m.position.set(N.x0 + d, 13.45, N.s0 - slant * d + 0.04); }
  const w = FRONT.x - 0.02;
  if (k.lod < 2) {
    /** pole omítky, okno nebo dveře: jediná plocha těsně před lícem */
    const panel = (z0: number, u: number, width: number, y0: number, y1: number, color: string, out = 0.03) => {
      const m = k.add(new THREE.PlaneGeometry(width, y1 - y0), color); m.rotation.y = -Math.PI / 2; m.position.set(FRONT.x - out, (y0 + y1) / 2, z0 + u);
    };
    const archPanel = (z0: number, u: number, y: number, width: number, h: number, out: number) => {
      const r = width / 2, shape = new THREE.Shape().moveTo(-r, 0).lineTo(r, 0).lineTo(r, h - r).absarc(0, h - r, r, 0, Math.PI, false).closePath();
      const mesh = k.add(new THREE.ShapeGeometry(shape, k.lod ? 3 : 6), dark);
      mesh.rotation.y = -Math.PI / 2; mesh.position.set(FRONT.x - out, y, z0 + u);
    };
    const F = FRONT.z, near = k.lod === 0;
    /** nízký výstupek průčelí: z větší dálky jen plocha před lícem */
    const raised = (z0: number, u: number, depth: number, width: number, y0: number, y1: number, color: string, out: number) => near ? void k.box(FRONT.x - out + depth / 2, z0 + u, depth, width, y0, y1, color) : panel(z0, u, width, y0, y1, color, out / 3);
    // Červené pilastry, mezi nimi krémová pole s okny a jehlancovými výplněmi, kamenný portál a sokl.
    for (const u of [-4.27, -1.84, 1.84, 4.27]) { const big = Math.abs(u) > 3; if (near) k.box(w - 0.12, F + u, big ? 0.7 : 0.35, 1, 2.7, c - 0.2, ochre); if (big) panel(F, u, 0.62, 6.1, 10.9, trim, near ? 0.51 : 0.03); }
    raised(F, -0.3, 0.3, 15.9, -k.under, 2.8, '#a5836c', 0.17);
    panel(F, 0, 2.6, 8.05, 12.45, trim); panel(F, 0, 2.3, 13.6, 16.6, trim, 0.05);
    raised(F, 0, 0.24, 2.4, 0, 7.1, stone, 0.24); panel(F, 0, 1.66, 0, 5.5, '#563e34', 0.26);
    front(k, FRONT.x - 0.16, [[-1.4, 7.1], [0, 7.95], [1.4, 7.1]], stone, 0.2);
    archPanel(F, 0, 8.25, 1.56, 3.45, 0.07); archPanel(F, 0, 13.75, 1.3, 1.75, 0.09);
    for (const q of [-1, 1]) {
      const u = q * 3.03, v = q * 6.35;
      for (const [y0, y1] of [[3.6, 5.65], [5.8, 7.95]]) { panel(F, u, 1.26, y0, y1, trim); panel(F, u, 0.78, y0 + 0.28, y1 - 0.28, ochre, 0.06); }
      panel(F, u, 1.36, 8.1, 12.5, trim); archPanel(F, u, 8.3, 0.8, 1.9, 0.07);
      panel(F, q * 2.95, 1.44, 13.8, 16.5, trim, 0.05); panel(F, q * 2.95, 0.85, 14.15, 15.45, ochre, 0.09);
      panel(F, v, 1.84, 3.4, 10.5, trim); panel(F, v, 0.95, 6.2, 7.7, ochre, 0.06); panel(F, v, 0.88, 8.75, 9.95, dark, 0.06); panel(F, v, 1.2, 4.2, 5.15, ochre, 0.06);
    }
    k.box(w - 0.2, F, 0.8, 9.9, e - 0.5, e - 0.1, band); k.box(w - 0.3, F, 0.9, 10.6, c - 0.35, c, band);
    panel(mid, 0, 3.6, 0, 5.9, stone, 0.05); archPanel(mid, 0, SQUARE, 2, 3.5, 0.08); archPanel(mid, 0, 6, 1.64, 2.55, 0.05);
    for (const u of [-2.74, 2.74]) panel(mid, u, 0.92, 0, 9.9, ochre, 0.04);
    raised(mid, 0, 0.3, 6.6, 9.6, C.eave, band, 0.25);
  }
  for (const t of TOWERS_AT) {
    const { x, z } = t;
    k.box(x, z, t.w + 0.4, t.d + 0.4, TOWER.eave - 0.35, TOWER.eave + 0.1, '#c7bfad');
    k.hipRoof(x, z, t.w, t.d, 0, TOWER.eave + 0.1, TOWER.stone + 0.6, '#d7cdb8');
    k.spire(x, z, 0.22, 4, TOWER.stone + 0.3, TOWER.top, dark);
    // Sdružená románská okna: půlkruhové záklenky na úzkých sloupcích.
    for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const y of [21.65, 25.05]) for (let i = 0; i < 3; i++) {
      const u = (i - 1) * 0.86, r = 0.36, h = (nx ? t.w : t.d) / 2 + 0.025;
      const o = new THREE.Shape().moveTo(-r, 0).lineTo(r, 0).lineTo(r, 1.6).absarc(0, 1.6, r, 0, Math.PI, false).closePath(), m = k.add(new THREE.ShapeGeometry(o, k.lod ? 2 : 5), '#4a433a');
      m.rotation.y = Math.atan2(nx, nz); m.position.set(x + nx * h + nz * u, y, z + nz * h - nx * u);
    }
  }
}

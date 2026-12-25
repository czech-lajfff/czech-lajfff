// Národní divadlo v nízké až vysoké úrovni. Půdorys, výšky a osy oken jsou v nationalTheatrePlan.ts (sdílí je Ultra).
import * as THREE from 'three';
import type { TowerKit } from './towerModels';
import type { TheatreNightPart } from './theatreNightProfile';
import {
  ATTIC_FIGURES, CROWN, DOME, DRUM, LOGGIA, LOGGIA_ARCHES, LOGGIA_COLUMNS, PAVILION, PLAN, PORCH, PYLONS, SOUTH, UPPER, WALLS, WIN, Y,
  frame, outset, type Wall, type Win, type XZ,
} from './nationalTheatrePlan';

const stone = '#c8b19a', trim = '#d3bfa7', plinth = '#ac9986', upper = '#cfb79d', shadow = '#4a3f36', glass = '#3d4146';
const band = '#947d66', slate = '#474c55', star = '#b7b190', gold = '#edc058', copper = '#7da593', bronze = '#6f9c8b', statue = '#7d6d58', leadRoof = '#4d4c4c';

const nightPart = (mesh: THREE.Mesh, part: TheatreNightPart): THREE.Mesh => { mesh.userData.theatreNightPart = part; return mesh; };
const flatten = (p: XZ[]): number[] => p.flat();
const mid = (p: XZ[]): XZ => [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];

/** plocha ze čtyřúhelníků [a, b, c, d], proti směru hodin při pohledu z líce */
export function quads(k: TowerKit, list: number[][], colour: string): THREE.Mesh {
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(list.flatMap((q) => [0, 1, 2, 0, 2, 3].flatMap((i) => q.slice(i * 3, i * 3 + 3))), 3));
  g.computeVertexNormals();
  return k.add(g, colour);
}
/** plášť mezi dvěma obrysy stejného počtu rohů */
export const skirt = (k: TowerKit, low: XZ[], y0: number, high: XZ[], y1: number, colour: string): THREE.Mesh =>
  quads(k, low.map((p, i) => { const j = (i + 1) % low.length, q = low[j], r = high[j], s = high[i]; return [p[0], y0, p[1], s[0], y1, s[1], r[0], y1, r[1], q[0], y0, q[1]]; }), colour);

/** nízká valbová střecha nad obrysem s hřebenem mezi středy protějších stran */
function hip(k: TowerKit, p: XZ[], y0: number, y1: number, inset: number): void {
  const [cx, cz] = mid(p), top = p.map(([x, z]): XZ => [cx + (x - cx) * inset, cz + (z - cz) * inset]);
  skirt(k, p, y0, top, y1, copper);
  k.add(new THREE.ShapeGeometry(new THREE.Shape(top.map(([x, z]) => new THREE.Vector2(x, -z)))).rotateX(-Math.PI / 2).translate(0, y1, 0), copper);
}

export function outline(w: Win, grow: number, segments: number): THREE.BufferGeometry {
  const a = w.w / 2 + grow, y0 = -grow, y1 = w.h + grow;
  if (!w.top) return new THREE.PlaneGeometry(2 * a, y1 - y0).translate(0, (y0 + y1) / 2, 0);
  if (w.top === 'oval') return new THREE.CircleGeometry(1, segments * 2).scale(a, w.h / 2 + grow, 1).translate(0, w.h / 2, 0);
  const s = new THREE.Shape().moveTo(-a, y0).lineTo(a, y0).lineTo(a, y1 - a).absarc(0, y1 - a, a, 0, Math.PI, false);
  return new THREE.ShapeGeometry(s, segments);
}

/** okna jedné stěny; `recess` posune přízemí pod arkádou k zadní stěně */
function openings(k: TowerKit, wall: Wall, recess = 0): void {
  const { u, v, yaw, len } = frame(wall.a, wall.b);
  const put = (m: THREE.Mesh, s: number, y: number, out: number, part: TheatreNightPart = 'stone') => {
    m.rotation.y = yaw; m.position.set(wall.a[0] + s * u + out * v, y, wall.a[1] + s * v - out * u); nightPart(m, part);
  };
  if (k.lod > 1) {
    // z dálky splynou řady oken v tmavší pásy
    const rows = new Set(wall.bays.flatMap((b) => b[1])), first = wall.bays[0][0], last = wall.bays[wall.bays.length - 1][0];
    for (const kind of ['piano', 'mezzanine', 'drum'] as const) if (rows.has(kind)) put(k.add(new THREE.PlaneGeometry(last - first + 1.6, WIN[kind].h), band), Math.min(len - 1, (first + last) / 2), WIN[kind].y + WIN[kind].h / 2, 0.12);
    return;
  }
  for (const [s, kinds] of wall.bays) for (const kind of kinds) {
    const w: Win = WIN[kind], low = kind === 'door' || kind === 'arch', back = kind === 'portal' ? recess : 0;
    if (k.lod && kind === 'portal') continue;
    const seg = kind === 'hall' ? 5 : 4;
    if (!k.lod) put(k.add(outline(w, kind === 'hall' ? 0.22 : 0.26, seg), trim), s, w.y, 0.06 - back);
    put(k.add(outline(k.lod && w.top === 'oval' ? { ...w, top: undefined } : w, 0, k.lod ? 2 : w.top === 'oval' ? 3 : seg), low ? shadow : glass), s, w.y, 0.1 - back);
    if (k.lod) continue;
    if (w.hood === 'flat') put(k.add(new THREE.PlaneGeometry(w.w + 1, 0.42), trim), s, w.y + w.h + 0.55, 0.3);
    if (w.hood === 'tri') put(k.add(new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-w.w / 2 - 0.5, 0), new THREE.Vector2(w.w / 2 + 0.5, 0), new THREE.Vector2(0, 0.55)])), trim), s, w.y + w.h + 0.3, 0.2);
    // velká okna foyeru dělí kamenný pilíř a příčle pod lunetou
    if (kind === 'hall') {
      put(k.add(new THREE.PlaneGeometry(w.w, 0.5), trim), s, w.y + 4.1, 0.13);
      put(k.add(new THREE.PlaneGeometry(0.62, 4.1), trim), s, w.y + 2.05, 0.13);
    }
  }
  // pilastry hlavního řádu
  if (!k.lod && wall.order) for (const s of wall.order) {
    const drum = wall.a === DRUM[0] || wall.a === DRUM[1] || wall.a === DRUM[3], y0 = drum ? Y.drumSill : Y.rail, y1 = drum ? Y.drumCornice : Y.order;
    put(k.add(new THREE.PlaneGeometry(0.75, y1 - y0), trim), s, (y0 + y1) / 2, 0.05);
  }
}

/** arkáda k piazzettě: metr před stěnou, oblouky na sloupech před ustoupeným přízemím, nahoře pavlač */
function gallery(k: TowerKit, wall: Wall): void {
  const g = wall.gallery!, { u, v, yaw } = frame(wall.a, wall.b), h = g.bay / 2, r = h - 0.3, spring = 7.3, top = Y.string - spring, front = 1, n = 6;
  const put = (m: THREE.Mesh, s: number, y: number, out: number, part: TheatreNightPart = 'stone') => { m.rotation.y = yaw; m.position.set(wall.a[0] + s * u + out * v, y, wall.a[1] + s * v - out * u); nightPart(m, part); };
  const face = new THREE.Shape().moveTo(-h, 0).lineTo(-r, 0).absarc(0, 0, r, Math.PI, 0, true).lineTo(h, 0).lineTo(h, top).lineTo(-h, top);
  const spandrel = new THREE.ShapeGeometry(face, n), pts = Array.from({ length: n + 1 }, (_, i) => [r * Math.cos(i * Math.PI / n), r * Math.sin(i * Math.PI / n)]);
  const vault = pts.slice(1).flatMap(([x1, y1], i) => { const [x0, y0] = pts[i]; return [x0, y0, 0, x1, y1, 0, x1, y1, -0.7, x0, y0, 0, x1, y1, -0.7, x0, y0, -0.7]; });
  const intrados = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(vault, 3)); intrados.computeVertexNormals();
  const middle = g.from + g.bay * g.count / 2, wide = g.bay * g.count + 0.8;
  put(k.box(0, 0, wide, 3.6, -k.under, 2.6, plinth), middle, 0, front - 1.8);
  put(k.box(0, 0, wide, 0.3, 2.6, 3.6, trim), middle, 0, front - 0.15);
  put(k.box(0, 0, wide, front + 0.5, Y.string, Y.floor, trim), middle, 0, (front + 0.5) / 2, 'cornice');
  put(k.box(0, 0, wide, 0.3, Y.floor, Y.rail, trim), middle, 0, front + 0.1);
  for (let i = 0; i <= g.count; i++) {
    if (i < g.count) { put(k.add(spandrel, trim), g.from + (i + 0.5) * g.bay, spring, front); put(k.add(intrados, stone), g.from + (i + 0.5) * g.bay, spring, front); }
    put(k.add(new THREE.CylinderGeometry(0.28, 0.34, spring - 3.6, 6, 1, true), plinth), g.from + i * g.bay, (spring + 3.6) / 2, front - 0.35);
  }
}

export function bar(k: TowerKit, p: THREE.Vector3, q: THREE.Vector3, w: number, colour: string): THREE.Mesh {
  const d = q.clone().sub(p), m = k.add(new THREE.BoxGeometry(w, d.length(), w), colour);
  m.position.copy(p).add(q).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
}

function figure(k: TowerKit, x: number, z: number, y: number, h: number, colour: string, part: TheatreNightPart = 'stone'): void {
  nightPart(k.prism(x, z, h * 0.17, 5, y, y + h * 0.84, colour, h * 0.14), part);
  nightPart(k.prism(x, z, h * 0.085, 4, y + h * 0.82, y + h, colour, h * 0.07), part);
}

/** okřídlená Viktorie na voze a tři koně na vzepjatých nohou, čelem k Národní */
function triga(k: TowerKit, x: number, z: number): void {
  const y = Y.pylon + 0.1;
  const oval = (dx: number, dy: number, dz: number, w: number, h: number, d: number, tilt = 0) => {
    const m = k.add(new THREE.SphereGeometry(1, 6, 4), bronze);
    m.position.set(x + dx, y + dy, z + dz); m.scale.set(w, h, d); m.rotation.x = tilt;
    nightPart(m, 'triga');
  };
  if (k.lod > 1) { nightPart(k.box(x, z - 1, 3.6, 4, y, y + 2.6, bronze), 'triga'); nightPart(k.spire(x, z + 1.6, 1.3, 4, y, y + 6.2, bronze), 'triga'); return; }
  oval(0, 1.3, 1.9, 1.05, 1.1, 1.2);
  figure(k, x, z + 1.9, y + 2, 3.2, bronze, 'triga');
  // křídla a zdvižená ruka s věncem
  for (const e of [-1, 1]) nightPart(quads(k, [[x, y + 3.4, z + 2.2, x + e * 1.5, y + 4.2, z + 2.9, x + e * 1.7, y + 6.5, z + 2.7, x + e * 0.3, y + 4.9, z + 2.2], [x, y + 3.4, z + 2.2, x + e * 0.3, y + 4.9, z + 2.2, x + e * 1.7, y + 6.5, z + 2.7, x + e * 1.5, y + 4.2, z + 2.9]], bronze), 'triga');
  if (!k.lod) nightPart(bar(k, new THREE.Vector3(x + 0.3, y + 4.5, z + 1.8), new THREE.Vector3(x + 0.9, y + 6.4, z + 1), 0.22, bronze), 'triga');
  for (const dx of k.lod ? [0] : [-1.5, 0, 1.5]) {
    const lift = dx ? 0 : 0.35, w = k.lod ? 1.9 : 0.55;
    oval(dx, 2.1 + lift, -1.1, w, 0.75, 1.5, 0.3);
    oval(dx * 1.1, 3.3 + lift, -2.4, w * 0.6, 1, 0.45, -0.45);
    if (!k.lod) {
      oval(dx * 1.1, 4.1 + lift, -2.95, 0.26, 0.32, 0.7, 0.35);
      nightPart(bar(k, new THREE.Vector3(x + dx, y + 1.8, z), new THREE.Vector3(x + dx, y, z + 0.4), 0.28, bronze), 'triga');
      nightPart(bar(k, new THREE.Vector3(x + dx, y + 1.9 + lift, z - 2.1), new THREE.Vector3(x + dx, y + 1.5 + lift, z - 3.3), 0.24, bronze), 'triga');
    }
  }
}

/** báň podle prstenců IPR: břidlice s hvězdami, zlacená nároží, vikýře a hřebenová mříž */
function dome(k: TowerKit): void {
  const rings = k.lod > 1 ? [DOME[0], DOME[2], DOME[4]] : DOME, at = (p: XZ, y: number) => new THREE.Vector3(p[0], y, p[1]);
  for (let j = 1; j < rings.length; j++) {
    const lo = rings[j - 1], hi = rings[j];
    skirt(k, lo.p, lo.y, hi.p, hi.y, slate);
    if (k.lod < 2) for (let i = 0; i < 4; i++) nightPart(bar(k, at(lo.p[i], lo.y), at(hi.p[i], hi.y), 0.42, gold), 'crown');
    if (k.lod) continue;
    // čtyřcípé hvězdy šachovnicově po pásech, jeden trojúhelníkový pár na hvězdu
    const verts: number[] = [];
    for (let i = 0; i < 4; i++) {
      const a = at(lo.p[i], lo.y), b = at(lo.p[(i + 1) % 4], lo.y), c = at(hi.p[i], hi.y), d = at(hi.p[(i + 1) % 4], hi.y);
      const u = b.clone().sub(a).normalize(), n = c.clone().sub(a).cross(u).normalize(), w = n.clone().cross(u).normalize(), count = Math.round(a.distanceTo(b) / 2.4);
      if (w.y < 0) w.negate();
      for (let s = 0; s < count * 2; s++) {
        const row = s % 2, t = (s + 0.5) / (count * 2), p = a.clone().lerp(b, t).lerp(c.clone().lerp(d, t), row ? 0.75 : 0.25).addScaledVector(n, 0.07), r = 0.27;
        const q = [w, u, w, u].map((e, m) => p.clone().addScaledVector(e, m < 2 ? -r : r));
        // zvenku dole, vpravo, nahoře, vlevo
        for (const m of [0, 1, 2, 0, 2, 3]) verts.push(...q[m].toArray());
      }
    }
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(verts, 3)); g.computeVertexNormals();
    nightPart(k.add(g, star), 'stone');
  }
  const last = rings[rings.length - 1];
  nightPart(skirt(k, last.p, last.y, CROWN, Y.ledge, gold), 'crown');
  nightPart(k.poly(flatten(outset(CROWN, 0.25)), Y.ledge - 0.35, Y.ledge, gold), 'crown');
  if (k.lod > 1) { nightPart(k.poly(flatten(CROWN), Y.ledge, Y.crest - 0.5, gold), 'crown'); for (const [x, z] of CROWN) nightPart(k.spire(x, z, 0.4, 3, Y.ledge, Y.finial, gold), 'crown'); return; }
  // mříž: spodní a horní prut, palmety a čtyři nárožní hroty s makovicí
  for (let i = 0; i < 4; i++) {
    const a = CROWN[i], b = CROWN[(i + 1) % 4], f = frame(a, b), n = Math.round(f.len / (k.lod ? 6 : 1.75));
    nightPart(bar(k, at(a, Y.ledge + 1.05), at(b, Y.ledge + 1.05), 0.16, gold), 'crown');
    if (!k.lod) for (let j = 0; j < n; j++) {
      const t = (j + 0.5) / n, x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
      nightPart(k.spire(x, z, 0.36, 4, Y.ledge, Y.crest, gold), 'crown');
    }
    nightPart(k.prism(a[0], a[1], 0.34, 4, Y.ledge, 45.2, gold, 0.2), 'crown');
    if (!k.lod) nightPart(k.prism(a[0], a[1], 0.45, 6, 45.2, 46, gold, 0.3), 'crown');
    nightPart(k.spire(a[0], a[1], 0.2, 4, 45.2, Y.finial, gold), 'crown');
  }
  if (k.lod) return;
  // vikýře: čtyři k řece a na piazzettu, dva na jih a na sever
  for (const [i, n] of [[1, 4], [3, 4], [0, 2], [2, 2]] as const) {
    const a = DOME[2].p[i], b = DOME[2].p[(i + 1) % 4], f = frame(a, b);
    for (let j = 0; j < n; j++) {
      const s = f.len * (n === 4 ? 0.13 + j * 0.247 : 0.29 + j * 0.42), x = a[0] + s * f.u, z = a[1] + s * f.v;
      const shell = k.box(0, 0, 1.6, 1.9, -1, 0.75, bronze), pane = k.add(new THREE.CircleGeometry(0.52, 8), glass), ring = k.add(new THREE.CircleGeometry(0.72, 8), gold), cap = k.add(new THREE.CylinderGeometry(0.02, 0.95, 0.65, 4, 1).rotateY(Math.PI / 4), gold);
      for (const [m, y, out] of [[shell, 38.4, -0.2], [ring, 38.3, 0.78], [pane, 38.3, 0.81], [cap, 39.4, 0.1]] as const) { m.rotation.y = f.yaw; m.position.set(x + f.v * out, y, z - f.u * out); }
    }
  }
}

/** lodžie: bosované přízemí s pěti oblouky, nad ním sloupy před arkádou a za nimi stinná hloubka */
function loggia(k: TowerKit): void {
  const [a, b] = LOGGIA, f = frame(a, b), outer = flatten(LOGGIA);
  const put = (m: THREE.Mesh, s: number, y: number, out: number, part: TheatreNightPart = 'stone') => { m.rotation.y = f.yaw; m.position.set(a[0] + s * f.u + out * f.v, y, a[1] + s * f.v - out * f.u); return nightPart(m, part); };
  k.poly(outer, -k.under, Y.string, stone);
  k.poly(outer, Y.order - 0.6, Y.frieze, stone);
  for (const [y0, y1, o] of [[Y.string, Y.floor, 0.35], [Y.order - 0.6, Y.order, 0.15], [Y.frieze + 0.4, 22.6, 0.5], [22.6, Y.cornice, 1.1]]) nightPart(k.poly(flatten(outset(LOGGIA, o)), y0, y1, trim), 'cornice');
  if (k.lod > 1) { k.poly(outer, Y.floor, Y.order, plinth); return; }
  // zadní stěna lodžie je líc budovy, boky drží nárožní pilíře
  put(k.add(new THREE.PlaneGeometry(f.len - 1.6, Y.order - Y.floor), shadow), f.len / 2, (Y.floor + Y.order) / 2, -3.2);
  const wall = new THREE.Shape().moveTo(0, Y.floor).lineTo(f.len, Y.floor).lineTo(f.len, Y.order).lineTo(0, Y.order);
  for (const s of LOGGIA_ARCHES) wall.holes.push(new THREE.Path().moveTo(s - 1.4, Y.floor + 0.05).lineTo(s + 1.4, Y.floor + 0.05).lineTo(s + 1.4, 15.3).absarc(s, 15.3, 1.4, 0, Math.PI, false));
  const arches = k.add(new THREE.ShapeGeometry(wall, k.lod ? 2 : 5).translate(-f.len, 0, 0), stone);
  // osa tvaru běží proti směru stěny, oblouky jsou souměrné
  put(arches, 0, 0, -1.3);
  for (const s of LOGGIA_COLUMNS) {
    put(k.add(new THREE.CylinderGeometry(0.46, 0.55, 6.1, k.lod ? 5 : 9, 1, true), trim), s, 14.45, -0.6);
    if (!k.lod) { put(k.box(0, 0, 1.35, 1.25, 0, 0.95, trim), s, 17.45, -0.6); put(k.box(0, 0, 1.3, 1.3, 0, 1.1, trim), s, Y.floor, -0.6); }
  }
  for (const s of [0.75, f.len - 0.75]) put(k.box(0, 0, 1.3, 1.5, Y.floor, Y.order, trim), s, 0, -0.75);
  put(k.box(0, 0, f.len - 1, 0.35, Y.floor + 0.75, Y.floor + 1.05, trim), f.len / 2, 0, -0.35, 'cornice');
  // boční oblouky
  for (const [p, q] of [[LOGGIA[1], LOGGIA[2]], [LOGGIA[3], LOGGIA[0]]] as const) openings(k, { a: p, b: q, bays: [[3.9, ['door']]] });
  for (const s of LOGGIA_ARCHES) {
    if (!k.lod) put(k.add(outline({ w: 3, y: 0, h: 6.6, top: 'round' }, 0.35, 5), trim), s, 2.6, 0.06);
    put(k.add(outline({ w: 3, y: 0, h: 6.6, top: 'round' }, 0, k.lod ? 2 : 5), shadow), s, 2.6, 0.1);
  }
  // atika s balustrádou a deseti sochami: Apollón a Múzy
  k.parapet(flatten(outset(LOGGIA, -0.2)), Y.cornice, Y.attic, 0.35, trim);
  if (k.lod) return;
  for (const s of LOGGIA_COLUMNS) figure(k, a[0] + s * f.u, a[1] + 0.3, Y.attic, 2.6, statue);
  for (const x of [LOGGIA[0][0] + 0.3, LOGGIA[1][0] - 0.3]) for (const z of [-53.2, -49]) figure(k, x + (z > -50 ? (x < 0 ? 1.2 : -0.2) : 0), z, Y.attic, 2.6, statue);
}

export function nationalTheatre(k: TowerKit): void {
  const recess = 2.8, plan = flatten(PLAN);
  if (!k.lod) {
    // přízemí ustupuje za arkádu na piazzettě, patro je jejím stropem
    const e = WALLS.east, f = frame(e.a, e.b), g = e.gallery!, at = (s: number, out: number): XZ => [e.a[0] + s * f.u + out * f.v, e.a[1] + s * f.v - out * f.u];
    const s0 = g.from, s1 = g.from + g.bay * g.count;
    k.poly(flatten([PLAN[0], PLAN[1], at(s0, 0), at(s0, -recess), at(s1, -recess), at(s1, 0), ...PLAN.slice(2)]), -k.under, Y.string, stone);
    k.poly(plan, Y.string, Y.cornice, stone);
    gallery(k, e);
  } else k.poly(plan, -k.under, Y.cornice, stone);
  k.wall(plan, Y.cornice);
  // průběžné římsy: kordon nad přízemím, architráv, konzolová římsa
  for (const [y0, y1, out] of k.lod > 1 ? [[22.3, Y.cornice, 1]] : [[Y.string, Y.floor, 0.35], [Y.order - 0.5, Y.order, 0.18], [Y.frieze + 0.2, 22.6, 0.45], [22.6, Y.cornice, 1.1]]) {
    if (k.lod && y0 < 20 && y0 > 12) continue;
    nightPart(k.poly(flatten(outset(PLAN, out)), y0, y1, trim), 'cornice');
  }
  for (const wall of Object.values(WALLS)) openings(k, wall, wall.gallery ? recess : 0);

  // pultová střecha mezi atikou a nástavbou, atiková balustráda po obou podélných stranách
  skirt(k, [PLAN[0], PLAN[1], PLAN[2], PLAN[8]], Y.cornice, DRUM, 26.2, leadRoof);
  for (const [i, j] of [[1, 2], [8, 0]]) {
    const a = PLAN[i], b = PLAN[j], f = frame(a, b), t0 = i === 1 ? 7.4 / f.len : 0, t1 = i === 1 ? 1 : 1 - 7.4 / f.len;
    const p = (t: number, o: number): XZ => [a[0] + (b[0] - a[0]) * t + f.v * o, a[1] + (b[1] - a[1]) * t - f.u * o];
    if (k.lod < 2) k.poly(flatten([p(t0, 0.3), p(t1, 0.3), p(t1, -0.1), p(t0, -0.1)]), Y.cornice, Y.attic + 0.4, trim);
  }
  if (!k.lod) for (const [s, n] of ATTIC_FIGURES) {
    const w = WALLS.west, f = frame(w.a, w.b), x = w.a[0] + s * f.u - 0.6 * f.v, z = w.a[1] + s * f.v + 0.6 * f.u;
    if (n > 1) k.box(x, z, 1.1, 3.6, Y.cornice, Y.attic + 0.9, trim);
    for (let i = 0; i < n; i++) figure(k, x, z + (i - (n - 1) / 2) * 1.15, Y.attic + (n > 1 ? 0.9 : 0.4), i === 1 ? 2.6 : 2.1, statue);
  }

  // nástavba s devíti okny, korunní římsou a balustrádou
  nightPart(k.poly(flatten(DRUM), Y.cornice, Y.drum, upper), 'attic');
  nightPart(k.poly(flatten(outset(DRUM, 0.75)), Y.drumCornice, Y.drum, trim), 'cornice');
  k.parapet(flatten(outset(DRUM, 0.45)), Y.drum, Y.drumRail, 0.3, trim);
  if (!k.lod) for (const [x, z] of outset(DRUM, 0.3)) nightPart(k.spire(x, z, 0.42, 5, Y.drumRail, 37.2, gold), 'crown');
  for (const w of Object.values(UPPER)) openings(k, w);
  dome(k);

  // zadní pavilon a jižní křídlo s měděnými valbami za balustrádou
  k.poly(flatten(PAVILION), Y.cornice, Y.pavilion, upper);
  nightPart(k.poly(flatten(outset(PAVILION, 0.6)), Y.pavilionCornice, Y.pavilion, trim), 'cornice');
  k.parapet(flatten(outset(PAVILION, 0.2)), Y.pavilion, Y.pavilionRail, 0.3, trim);
  hip(k, outset(PAVILION, -1.2), Y.pavilion, Y.pavilionRoof, 0.3);
  k.parapet(flatten(outset(SOUTH, -0.1)), Y.cornice, Y.attic + 0.1, 0.3, trim);
  hip(k, outset(SOUTH, -2), Y.cornice, Y.southRoof, 0.35);
  if (!k.lod) for (const [a, b, list, y] of [[PLAN[6], PLAN[7], [4.1, 13.5], Y.pavilion], [PLAN[4], PLAN[5], [4.9, 14.7], Y.cornice]] as const) {
    const f = frame(a, b);
    for (const s of list) { const x = a[0] + s * f.u, z = a[1] + s * f.v; k.prism(x, z, 0.55, 4, y, y + 1.5, trim); k.spire(x, z, 0.45, 4, y + 1.5, y + 4, trim); }
  }

  // pylony s trigami
  for (const p of PYLONS) {
    const [x, z] = mid(p);
    k.poly(flatten(p), Y.cornice, Y.pylon, stone);
    nightPart(k.poly(flatten(outset(p, 0.35)), 27.6, Y.pylon, trim), 'cornice');
    triga(k, x, z);
  }

  // krytý nájezd z nábřeží
  k.poly(flatten(PORCH), -k.under, Y.string, stone);
  nightPart(k.poly(flatten(outset(PORCH, 0.3)), Y.string, Y.floor, trim), 'cornice');
  k.wall(flatten(PORCH), Y.string);
  k.parapet(flatten(outset(PORCH, -0.1)), Y.floor, Y.rail, 0.3, trim);
  const river = frame(PORCH[1], PORCH[2]).len;
  openings(k, { a: PORCH[1], b: PORCH[2], bays: [0.2, 0.5, 0.8].map((t) => [river * t, ['door']]) });
  for (const [a, b] of [[PORCH[0], PORCH[1]], [PORCH[2], PORCH[3]]]) openings(k, { a, b, bays: [[frame(a, b).len / 2, ['door']]] });

  k.wall(flatten(LOGGIA), Y.string);
  loggia(k);
  for (const mesh of k.group.children) mesh.userData.theatreNightPart ??= 'stone';
}

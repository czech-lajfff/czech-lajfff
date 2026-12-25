// Dům U Kamenného zvonu podrobně (rozměry a zdroje v world/stoneBell.ts): průčelí z pískovcových kvádrů, okna s kružbami,
// odsekané vimperky, výklenky po sochách, portál, podsebití, strmá břidlicová střecha a kamenný zvon v nároží.
import * as THREE from 'three';
import { STONE_BELL as B } from '../../stoneBell';
import { COPPER, GLASS, IRON, SLATE, hipRoof, slab, window } from './gothic';
import { KIND, LAYER, at, ellipse, foil, gothicArch, gothicTop, jambs, offset, shift, type Mason, type P2, type Profile, type Stone } from './mason';

const STONE: Stone = { color: '#c9b083', kind: KIND.ashlar, soot: 0.12 }, TRIM: Stone = { color: '#d0ba90', soot: 0.12 }, NICHE: Stone = { color: '#b39a70', soot: 0.3 }, ROUGH: Stone = { color: '#b89f74', soot: 0.22 };
const PLASTER: Stone = { color: '#d3b795', layer: LAYER.stucco, soot: 0.24 }, PARAPET: Stone = { color: '#d5c3a0', soot: 0.16 }, LEDGE: Stone = { ...SLATE, color: '#5b5a56' }, DOOR: Stone = { color: '#3b3029', layer: LAYER.wood }, VOID: Stone = { color: '#0d0c0b', kind: KIND.paint };
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const tr = (m4: THREE.Matrix4, x: number, y: number, z = 0) => m4.clone().multiply(at(x, y, z));
const hash = (x: number, y: number) => { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v); };
const HOOD: Profile = [[-0.02, 0], [-0.02, 0.06], [0.05, 0.1], [0.11, 0.07], [0.15, 0]];

export function stoneBell(m: Mason): void {
  const [NW, NE, SE, SW] = B.plan, plan = [...B.plan] as P2[]; // zadní dvě nároží, pravé a levé přední
  // zadní a severní stěna jsou zčásti za sousedy
  const side = (a: P2, b: P2) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return { m: at((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2, Math.atan2(-(b[1] - a[1]) / l, (b[0] - a[0]) / l)), w: l }; };
  for (const [a, b] of [[NE, NW], [NW, SW]] as [P2, P2][]) { const s = side(a, b); m.wall(s.m, slab(s.w, -m.under, B.top - 0.4), [], PLASTER); }
  const front = side(SW, SE), south = side(SE, NE), cx = (SW[0] + SE[0]) / 2;
  facade(m, front.m, front.w, cx);
  lane(m, south.m, south.w);
  // kordonové římsy s břidlicí
  for (const y of [B.course1, B.course2]) m.course(plan, [[0, -0.16], [0.07, -0.1], [0.15, -0.02], [0.16, 0.03]], y, TRIM);
  for (const y of [B.course1, B.course2]) m.course(plan, [[0.18, 0.02], [0.19, 0.05], [0, 0.16]], y, LEDGE);
  m.course(plan, [[0.1, -m.under], [0.1, 0.42], [0, 0.5]], 0, STONE);
  // podsebití: římsa, parapet s lištami, krycí deska, žlab za ním
  const y0 = B.battlement, up = offset(plan, 0.2);
  m.course(plan, [[0, -0.12], [0.05, -0.08], [0.1, 0.02], [0.24, 0.12], [0.27, 0.2], [0.2, 0.3]], y0, PARAPET);
  m.course(plan, [[0.3, 0.17], [0.31, 0.22], [0.2, 0.3]], y0, LEDGE);
  m.prism(up, y0 + 0.26, B.top - 0.1, PARAPET, false);
  m.course(plan, [[0.2, -0.12], [0.28, -0.1], [0.29, -0.02], [0.05, 0.03], [-0.3, 0]], B.top, LEDGE); m.course(plan, [[-0.3, 0], [-0.3, -0.5], [-1.4, -0.55]], B.top, LEDGE);
  const ring = [front, south, side(NE, NW), side(NW, SW)];
  m.fine(() => { for (const s of ring) { const n = Math.round(s.w / 0.74); for (let i = 0; i <= n; i++) { const f = tr(s.m, (i / n - 0.5) * (s.w + 0.28), 0, 0.2), q = slab(0.13, y0 + 0.34, B.top - 0.12); m.plate(f, q, [], 0, 0.1, TRIM); m.reveal(f, q, 0.1, 0, PARAPET); } } });
  roof(m);
  // kamenný zvon na krakorci v jižním nároží a odrazný kámen pod ním
  const bx = 6.02, bz = 6.08, { y, r } = B.bell;
  m.loft(bx, bz, [[0, y + 0.03], [r * 0.8, y + 0.03], [r * 0.98, y], [r * 1.02, y + 0.04], [r * 0.86, y + 0.12], [r * 0.7, y + 0.26], [r * 0.62, y + 0.45], [r * 0.56, y + 0.58], [r * 0.36, y + 0.68], [r * 0.16, y + 0.71], [r * 0.18, y + 0.84], [0, y + 0.86]], 24, { color: '#6d6353', soot: 0.35 }, 0, true);
  m.box(bx - 0.12, bz - 0.12, 0.3, 0.3, y + 0.7, B.course1 - 0.1, TRIM, Math.PI / 4);
  m.loft(bx + 0.12, bz + 0.18, [[0.3, -m.under], [0.3, 0.1], [0.26, 0.85], [0.2, 1.05], [0.08, 1.14], [0, 1.15]], 14, { color: '#a99a80', soot: 0.3 }, 0, true);
}

/** kamenné průčelí k náměstí */
function facade(m: Mason, f: THREE.Matrix4, w: number, cx: number): void {
  const holes: P2[][] = [];
  for (const [fl, y0] of [[0, B.course1 + B.sill], [1, B.course2 + B.sill]] as const) {
    for (const wx of B.windows) {
      const x = wx - cx, g = tr(f, x, y0);
      holes.push(window(m, f, x, y0, B.winW, B.winH, TRIM, { depth: 0.75, splay: 0.3, k: 0.95, trim: HOOD, sill: false, bars: 6 }));
      rosette(m, tr(g, 0, 0, -0.52), fl);
      // sloupky s hlavicemi v ostění
      for (const e of [-1, 1]) for (const [o, z] of [[0.05, -0.42], [0.2, -0.16]]) { const sx = e * (B.winW / 2 + o); m.rod(V(sx, -0.02, z).applyMatrix4(g), V(sx, B.winH - 0.12, z).applyMatrix4(g), 0.05, TRIM, 8); m.fine(() => { const p = V(sx, B.winH - 0.06, z).applyMatrix4(g); m.loft(p.x, p.z, [[0.05, p.y - 0.08], [0.055, p.y - 0.05], [0.09, p.y + 0.06], [0.1, p.y + 0.1], [0, p.y + 0.11]], 8, TRIM); }); }
      vimperk(m, g, wx * 3 + fl);
    }
    for (const nx of B.niches) {
      const x = nx - cx, arch = trefoilArch(0.7, 1.95), g = tr(f, x, y0 + 0.05);
      holes.push(shift(arch, x, y0 + 0.05));
      m.reveal(g, arch, 0, -0.3, NICHE); m.panel(g, arch, -0.3, STONE);
      m.fine(() => {
        m.trim(g, jambs(arch).slice(0, -1), [[0, 0], [0, 0.04], [0.06, 0.05], [0.1, 0]], TRIM);
        // hlavicová konzola po soše, ulámaná
        const k = 0.8 + 0.3 * hash(nx, fl), p = V(0, 0.62, -0.12).applyMatrix4(g);
        m.loft(p.x, p.z, [[0.02, p.y - 0.34], [0.12 * k, p.y - 0.24], [0.17 * k, p.y - 0.08], [0.24 * k, p.y], [0.24 * k, p.y + 0.07], [0, p.y + 0.08]], 9, NICHE, hash(nx, 4) * 2);
        for (let i = 0; i < 5; i++) m.crocket(at(p.x, p.y - 0.14, p.z, (i - 2) * 0.7).multiply(at(0, 0, 0.1 * k)), 0.16, NICHE);
        // odsekaný baldachýn nad výklenkem
        chiselled(m, tr(g, 0, 2.45), 0.5 + 0.2 * hash(nx, 9), 1.2 + 0.6 * hash(nx, 2), nx * 5 + fl);
      });
    }
  }
  // portál: tři odstupněná ostění, tympanon, překlad a dveře
  const P = B.portal, px = P.x - cx, o = gothicArch(P.w, P.spring, 0.85, 12), out = offset(o, 0.42).map(([a, b]) => [a, Math.max(b, 0)] as P2), mid = offset(o, 0.2).map(([a, b]) => [a, Math.max(b, 0)] as P2), g = tr(f, px, 0);
  holes.push(shift(out, px, 0));
  m.reveal(g, out, 0, -0.22, TRIM); m.wall(g, out, [mid], TRIM, -0.22); m.reveal(g, mid, -0.22, -0.5, TRIM); m.wall(g, mid, [o], TRIM, -0.5); m.reveal(g, o, -0.5, -0.95, TRIM);
  for (const [p, z] of [[out, 0], [mid, -0.22], [o, -0.5]] as [P2[], number][]) m.trim(tr(g, 0, 0, z), jambs(p).slice(0, -1), [[-0.05, 0], [-0.07, 0.05], [0, 0.09], [0.06, 0.05], [0.09, 0]], TRIM);
  const lintel = P.spring - 0.35;
  m.panel(g, o.map(([a, b]) => [a, Math.max(b, lintel)] as P2), -0.72, { ...PLASTER, color: '#dcc6a8' });
  m.trim(tr(g, 0, lintel, -0.72), [[-P.w / 2, 0], [P.w / 2, 0]], [[-0.16, 0], [-0.16, 0.14], [0.06, 0.16], [0.1, 0]], TRIM);
  for (const e of [-1, 1]) m.panel(g, shift(slab(0.16, 0, lintel), e * (P.w / 2 - 0.08), 0), -0.72, TRIM);
  m.panel(g, slab(P.w, 0, lintel), -0.94, VOID);
  { // pravé křídlo zavřené, levé otevřené dovnitř
    const leaf = shift(slab(0.84, 0.08, lintel - 0.12), 0.42, 0); m.panel(g, leaf, -0.84, DOOR);
    m.fine(() => { for (const y of [0.25, 1.25, 2.25]) m.trim(g, shift(slab(0.6, 0, 0.8), 0.42, y), [[0, -0.84], [0, -0.8], [0.05, -0.8], [0.06, -0.84]], DOOR, true); m.ball(...V(0.1, 1.15, -0.78).applyMatrix4(g).toArray(), 0.035, IRON, 8); });
  }
  m.wall(f, slab(w, -m.under, B.battlement), holes, STONE);
  m.box(P.x, B.face + 0.25, 3.0, 0.9, -0.4, 0.13, { color: '#9b9080', soot: 0.2 });
  // zazděný segmentový oblouk vlevo od portálu a kapsy po krakorcích
  m.fine(() => {
    m.trim(f, Array.from({ length: 9 }, (_, i) => { const a = 0.55 + i / 8 * (Math.PI - 1.1); return [-3.6 - cx + Math.cos(a) * 1.25, 3.95 + Math.sin(a) * 0.95] as P2; }), [[0, 0.002], [0, 0.03], [0.26, 0.03], [0.26, 0.002]], ROUGH);
    for (const [x, y] of [[0.7, 6.05], [-3.9, 6.2], [3.9, 5.9]]) m.panel(f, shift(slab(0.13, 0, 0.17), x - cx, y), 0.004, VOID);
    for (let i = 0; i < 7; i++) chiselled(m, tr(f, -5.2 + i * 1.75, 16.9 + 0.35 * hash(i, 3)), 0.5 + 0.5 * hash(i, 5), 0.6, i * 7);
  });
  // vyrovnávky zdiva: jednotlivé kvádry jiného odstínu mírně před lícem
  m.fine(() => { for (let i = 0; i < 46; i++) { const x = (hash(i, 1) - 0.5) * (w - 0.9), y = 0.6 + hash(i, 2) * 5.6, bw = 0.45 + hash(i, 3) * 0.45, c = new THREE.Color('#c9b083').multiplyScalar(0.72 + 0.5 * hash(i, 4)); if (Math.abs(x - px) < 1.9 + bw / 2 && y < 6.4) continue; const q = shift(slab(bw, 0, 0.3), x, Math.round(y / 0.33) * 0.33); m.plate(f, q, [], 0, 0.014, { color: '#' + c.getHexString(), soot: 0.2 }); m.reveal(f, q, 0.014, 0, TRIM); } });
}

/** výklenek s trojlistým záklenkem */
function trefoilArch(w: number, hs: number): P2[] {
  const a = w / 2, p: P2[] = [[-a, 0], [a, 0], [a, hs]];
  for (let i = 0; i <= 5; i++) { const t = -0.2 + i / 5 * 1.5; p.push([a * 0.42 + Math.cos(t) * a * 0.58, hs + 0.06 + Math.sin(t) * a * 0.62]); }
  p.push([a * 0.34, hs + a * 0.75]); p.push([0, hs + a * 1.55]);
  const n = p.length; for (let i = n - 2; i > 2; i--) p.push([-p[i][0], p[i][1]]);
  p.push([-a, hs]);
  return p;
}

/** kružba: dva lancety s jeptiškou a v hlavici kruh ze čtyřlistů (1. patro), nebo trojlist se čtyřlistem (2. patro) */
function rosette(m: Mason, g: THREE.Matrix4, floor: number): void {
  const w = B.winW, hs = B.winH, t = 0.085, cw = (w - t * 3) / 2, arch = gothicArch(w, hs, 0.95, 10), holes: P2[][] = [], y = hs - (floor ? 0.12 : 0.42);
  for (const e of [-1, 1]) holes.push(shift(trefoilArch(cw, y - 0.05), e * (cw + t) / 2, 0));
  if (floor) { holes.push(foil(0, y + 0.9, 0.31, 4, 5)); for (const e of [-1, 1]) holes.push(foil(e * 0.36, y + 0.53, 0.2, 3, 5, Math.PI / 2 + e * 0.4)); }
  else { const c = y + 0.92; for (let i = 0; i < 5; i++) { const a = Math.PI / 2 + i * Math.PI * 2 / 5; holes.push(foil(Math.cos(a) * 0.32, c + Math.sin(a) * 0.32, 0.185, 4, 5, a)); } holes.push(foil(0, c, 0.13, 5, 3)); for (const e of [-1, 1]) holes.push(foil(e * 0.42, y + 0.36, 0.09, 3, 3)); }
  m.fine(() => {
    m.plate(g, arch, holes, -0.07, 0.07, TRIM);
    for (const e of [-1, 0, 1]) m.rod(V(e * (w / 2 - t / 2), 0, 0.07).applyMatrix4(g), V(e * (w / 2 - t / 2), y, 0.07).applyMatrix4(g), 0.035, TRIM, 6);
    if (!floor) m.trim(g, ellipse(0, y + 0.92, 0.52, 0.52, 24), [[-0.03, 0.07], [0, 0.12], [0.03, 0.07]], TRIM, true);
  });
}

/** odsekaný vimperk nad oknem: slabý trojúhelný obrys a prolomený trojlistý hrot */
function vimperk(m: Mason, g: THREE.Matrix4, seed: number): void {
  const y = B.winH + gothicTop(B.winW, 0.95) * 0.35, top = B.winH + 2.35, W = 1.12;
  m.fine(() => {
    m.trim(g, [[W, y], [0, top], [-W, y]], [[-0.05, 0.002], [-0.04, 0.03], [0.04, 0.035], [0.05, 0.002]], ROUGH);
    // slepý hrot s nosy nad vrcholem oblouku
    const h = trefoilArch(0.36, 0.12), q = tr(g, 0, B.winH + gothicTop(B.winW + 0.6, 0.95) + 0.05); m.panel(q, h, 0.012, NICHE); m.trim(q, jambs(h).slice(0, -1), [[0, 0.01], [0, 0.07], [0.07, 0.08], [0.1, 0.01]], TRIM);
    for (const e of [-1, 1]) for (let i = 0; i < 4; i++) { const t = (i + 0.6) / 4.4; chiselled(m, tr(g, e * W * (1 - t), y + (top - y) * t - 0.1), 0.26, 0.3, seed * 11 + i * 3 + e); }
    chiselled(m, tr(g, 0, top - 0.15), 0.42, 0.7, seed * 5);
  });
}

/** drsná plocha po odsekané výzdobě: trojúhelníkový ostrov s nerovným povrchem */
function chiselled(m: Mason, g: THREE.Matrix4, w: number, h: number, seed: number): void {
  const nx = 6, ny = 8, pos: number[] = [], idx: number[] = [];
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const v = j / ny, half = w / 2 * (1 - v * 0.8) * (0.75 + 0.5 * hash(seed + j, 3)), u = (i / nx - 0.5) * 2, edge = i === 0 || i === nx || j === 0 || j === ny;
    pos.push(...V(u * half, v * h, edge ? 0.003 : 0.012 + 0.04 * hash(seed + i * 3.1, j * 1.7)).applyMatrix4(g).toArray());
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i; idx.push(a, a + 1, a + nx + 1, a + 1, a + nx + 2, a + nx + 1); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); m.mesh(geo, null, ROUGH);
}

/** hladce omítnutá strana do Týnské ulice (fotografie 2005 a 2011: kvádry má jen průčelí a nároží): gotická okna v kamenném ostění, dole výloha a dveře */
function lane(m: Mason, f: THREE.Matrix4, w: number): void {
  const holes: P2[][] = [];
  for (const [z, y, ww, hs] of [[3.6, B.course1 + 0.3, 1.0, 2.5], [-2.2, B.course1 + 0.3, 1.0, 2.2], [3.4, B.course2 + 0.3, 0.95, 2.4], [-3, B.course2 + 0.3, 0.6, 1.9], [-4.6, B.course2 + 0.3, 0.6, 1.9]]) holes.push(window(m, f, -z, y, ww * 0.72, hs, TRIM, { depth: 0.6, splay: 0.26, k: 0.95, bars: 4, lights: 1, trim: [[0, 0], [0, 0.012], [0.16, 0.012], [0.17, 0]] }));
  for (const [z, y, ww, h] of [[-0.4, 1.0, 0.9, 2.2], [-3.6, 0, 1.1, 2.5]]) { const q = shift(slab(ww, 0, h), -z, y); holes.push(q); m.reveal(f, q, 0, -0.35, TRIM); m.panel(f, q, -0.33, y ? GLASS : DOOR); m.trim(f, y ? q : jambs(q).slice(0, -1), [[0, 0], [0, 0.03], [0.14, 0.03], [0.15, 0]], TRIM, y > 0); }
  m.wall(f, slab(w, -m.under, B.battlement), holes, PLASTER);
  // kamenné nároží zatažené do uličky
  for (let i = 0; i < 40; i++) { const y = 0.5 + i * 0.44, l = (i % 2 ? 0.45 : 0.85) + 0.45 * hash(i, 6); if (Math.abs(y + 0.22 - B.course1) < 0.35 || Math.abs(y + 0.22 - B.course2) < 0.35 || y > 17.6) continue; const q: P2[] = [[-w / 2, y], [-w / 2 + l, y], [-w / 2 + l, y + 0.43], [-w / 2, y + 0.43]]; m.plate(f, q, [], 0, 0.012, { ...STONE, kind: KIND.plain, color: '#' + new THREE.Color('#c9b083').multiplyScalar(0.8 + 0.35 * hash(i, 8)).getHexString() }); m.reveal(f, q, 0.012, 0, TRIM); }
  // obnažený kámen kolem oken a soklu, kde omítka končí nepravidelně
  m.fine(() => { for (const [z, y0, h, half] of [[3.6, B.course1 + 0.35, 3.1, 0.62], [-2.2, B.course1 + 0.35, 2.8, 0.62], [3.4, B.course2 + 0.35, 3.0, 0.6], [-3, B.course2 + 0.35, 2.3, 0.45], [-4.6, B.course2 + 0.35, 2.3, 0.45]]) for (let j = 0; j * 0.36 < h - 0.5; j++) for (const e of [-1, 1]) { const l = 0.12 + 0.24 * hash(j * 3 + e, z * 7 + y0), x0 = -z + e * half, q: P2[] = [[Math.min(x0, x0 + e * l), y0 + j * 0.36], [Math.max(x0, x0 + e * l), y0 + j * 0.36], [Math.max(x0, x0 + e * l), y0 + j * 0.36 + 0.35], [Math.min(x0, x0 + e * l), y0 + j * 0.36 + 0.35]]; m.plate(f, q, [], 0, 0.01, { ...STONE, kind: KIND.plain, color: '#' + new THREE.Color('#c9b083').multiplyScalar(0.85 + 0.3 * hash(j, z)).getHexString() }); } });
}

function roof(m: Mason): void {
  const w = 10.9, d = 10.5, y0 = B.top - 0.45, y1 = B.ridge, r = 3.8, slope = (y1 - y0) / (d / 2);
  hipRoof(m, 0, 0, w, d, r, y0, y1, { ...SLATE, color: '#50565b' });
  m.box(0, 0, r + 0.15, 0.26, y1 - 0.06, y1 + 0.07, COPPER);
  for (const e of [-1, 1]) m.rod(V(e * (r / 2 - 0.1), y1, 0), V(e * (r / 2 - 0.1), y1 + 1.9, 0), 0.02, IRON, 5, 0.008);
  // ploché střešní vikýřky s měděným lemem, vpředu i do uličky
  const hatch = (f: THREE.Matrix4) => { const q = f; m.mesh(new THREE.BoxGeometry(0.72, 0.09, 0.62), q.clone().multiply(at(0, 0.36, 0.1)), COPPER); m.mesh(new THREE.BoxGeometry(0.62, 0.3, 0.5), q.clone().multiply(at(0, 0.2, 0.06)), VOID); for (const e of [-1, 1]) m.mesh(new THREE.BoxGeometry(0.06, 0.34, 0.56), q.clone().multiply(at(e * 0.33, 0.18, 0.08)), COPPER); };
  m.fine(() => {
    for (const [x, y] of [[-1.9, 24.3], [1.5, 24.1], [0.2, 27.6], [0.4, 20.8]]) hatch(at(x, y, (y1 - y) / slope, 0));
    const sx = (w - r) / 2 / (y1 - y0); for (const [z, y] of [[2.2, 21.4], [-0.8, 21.6], [0.4, 25.5]]) hatch(at(r / 2 + (y1 - y) * sx, y, z, Math.PI / 2));
  });
}

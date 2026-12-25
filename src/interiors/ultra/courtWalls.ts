// Zdi rajského dvora Anežského kláštera v Ultra: dvojice lomených oken s kruhovou rozetou, opěráky, okénka patra, okap a střecha.
// Členění odpovídá fotografiím z let 2007, 2009 a 2018 (docs/ULTRA.md); počet oken a rozměry určuje půdorys místnosti ve hře.
import * as THREE from 'three';
import { at, type Surface, type UltraBuilder } from '../../city/ultra/ultraBuilder';
import { BRICK, hedge, HEDGE_TOP, ivy, PANTILE } from './courtGarden';
import { arch } from './roomChurch';

const STONE: Surface = { color: '#c2b08d', wood: -0.65, rough: 0.8 }, FRAME: Surface = { color: '#d3c4a4', wood: -0.6, rough: 0.8 }, PLASTER: Surface = { color: '#ddd2bb', wood: -0.4, rough: 0.88 }, BRICKS: Surface = { color: '#8c6553', wood: BRICK, rough: 0.92 };
const SILL: Surface = { color: '#b7a07a', wood: -0.6, rough: 0.8 }, TIMBER: Surface = { color: '#3a281d', rough: 0.8 }, GUTTER: Surface = { color: '#3b3834', metal: 0.4, rough: 0.55 }, BARS: Surface = { color: '#262524', metal: 0.4, rough: 0.6 }, PANE: Surface = { color: '#171d22', rough: 0.12 };

/** okno ambitu: dva lomené otvory ve vzdálenosti `side` od osy a čtyřlist v kruhu nad nimi; stejná čísla čte i světlo v shaderu */
export const PAIR = { side: 0.72, half: 0.47, foot: 0.94, spring: 2.95, rise: 0.82 }, ROSE = { y: 4.5, r: 0.5, lobe: 0.2, off: 0.245 };
/** o kolik se ostění rozevírá k líci zdi a jak daleko od líce je sklo */
const SPLAY = 0.17, GLASS = 0.18;
type Pt = [number, number];
const put = (m: THREE.Matrix4, x: number, y: number, z = 0, rx = 0, ry = 0, rz = 0) => m.clone().multiply(at(x, y, z, rx, ry, rz));

const lancet = (u: number, grow: number): Pt[] => { const r = PAIR.half + grow, n = 13; return [[u - r, PAIR.foot - grow * 0.5], [u - r, PAIR.spring], ...Array.from({ length: n }, (_, i): Pt => { const t = Math.sin(((i + 1) / (n + 1) - 0.5) * Math.PI); return [u + t * r, PAIR.spring + (PAIR.rise + grow) * arch(t)]; }), [u + r, PAIR.spring], [u + r, PAIR.foot - grow * 0.5]]; };
const circle = (u: number, r: number, n = 32): Pt[] => Array.from({ length: n }, (_, i): Pt => [u - Math.cos(i / n * Math.PI * 2) * r, ROSE.y + Math.sin(i / n * Math.PI * 2) * r]);
const quatrefoil = (u: number): Pt[] => Array.from({ length: 48 }, (_, i): Pt => { const a = i / 48 * Math.PI * 2, f = ((a + Math.PI / 4) % (Math.PI / 2)) - Math.PI / 4, r = ROSE.off * Math.cos(f) + Math.sqrt(ROSE.lobe ** 2 - (ROSE.off * Math.sin(f)) ** 2); return [u - Math.cos(a) * r, ROSE.y + Math.sin(a) * r]; });
const outlines = (u: number): ((grow: number) => Pt[])[] => [(g) => lancet(u - PAIR.side, g), (g) => lancet(u + PAIR.side, g), (g) => circle(u, ROSE.r + g * 0.75)];
const path = (p: Pt[]) => p.map(([x, y]) => new THREE.Vector2(x, y));

/** šikmý pás ostění mezi dvěma obrysy ve hloubkách `za` a `zb`, lícem do otvoru */
function reveal(b: UltraBuilder, m: THREE.Matrix4, a: Pt[], za: number, c: Pt[], zb: number): void {
  const pos: number[] = [], idx: number[] = [], n = a.length;
  for (let i = 0; i <= n; i++) { const k = i % n; pos.push(...a[k], za, ...c[k], zb); if (i) { const q = i * 2; idx.push(q - 2, q - 1, q, q, q - 1, q + 1); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  b.add(g, m, FRAME);
}

/** zeď mezi ambitem a dvorem s okny v místech `us` (souměrných kolem nuly); `m` má z do ambitu */
export function courtWall(b: UltraBuilder, m: THREE.Matrix4, half: number, top: number, thick: number, us: readonly number[]): void {
  const shape = new THREE.Shape([new THREE.Vector2(-half, 0), new THREE.Vector2(half, 0), new THREE.Vector2(half, top), new THREE.Vector2(-half, top)]), tracery = (u: number) => { const s = new THREE.Shape(path(circle(u, ROSE.r + 0.01))); s.holes.push(new THREE.Path(path(quatrefoil(u)))); return s; };
  for (const u of us) for (const o of outlines(u)) shape.holes.push(new THREE.Path(path(o(SPLAY))));
  const g = new THREE.ShapeGeometry(shape); b.add(g, m, PLASTER); b.add(g, put(m, 0, 0, -thick, 0, Math.PI), PLASTER);
  for (const u of us) {
    for (const o of outlines(u)) { reveal(b, m, o(SPLAY), 0, o(0), -GLASS + 0.03); reveal(b, m, o(0), -GLASS + 0.03, o(0), -GLASS - 0.03); reveal(b, m, o(0), -GLASS - 0.03, o(SPLAY), -thick); }
    b.add(new THREE.ExtrudeGeometry(tracery(u), { depth: 0.07, bevelEnabled: false }), put(m, 0, 0, -GLASS - 0.035), FRAME);
  }
}

/** zasklení s mřížkou z tenkých prutů; skla jdou do průhledného materiálu */
export function courtGlazing(b: UltraBuilder, glass: UltraBuilder, m: THREE.Matrix4, u: number): void {
  for (const e of [-1, 1]) {
    const x = u + e * PAIR.side, z = -GLASS, crown = (dx: number) => PAIR.spring + PAIR.rise * Math.sqrt(Math.max(0, 1 - (dx / PAIR.half) ** 2)) * 0.9;
    glass.add(new THREE.ShapeGeometry(new THREE.Shape(path(lancet(x, 0)))), put(m, 0, 0, z), { color: '#dfeae6' });
    const edge = new THREE.Shape(path(lancet(x, 0.005))); edge.holes.push(new THREE.Path(path(lancet(x, -0.036)))); b.add(new THREE.ExtrudeGeometry(edge, { depth: 0.04, bevelEnabled: false }), put(m, 0, 0, z - 0.02), BARS);
    // rozteče a tloušťky změřené na fotografii z roku 2009: silnější příčel v patě oblouku, pod ní dvě slabší, šest svislých prutů
    for (const [y, t] of [[1.65, 0.018], [2.32, 0.018], [2.98, 0.034]]) b.box(put(m, x, y, z), PAIR.half * 2, t, 0.02, BARS);
    for (let i = -2.5; i <= 2.5; i++) { const dx = i * 0.134, h = crown(dx) - PAIR.foot; b.box(put(m, x + dx, PAIR.foot + h / 2, z), 0.01, h, 0.01, BARS); }
  }
  glass.add(new THREE.ShapeGeometry(new THREE.Shape(path(circle(u, ROSE.r, 20)))), put(m, 0, 0, -GLASS), { color: '#dfeae6' });
}

/** opěrák: klín s šikmým lícem, nahoře zapuštěný do zdi; z = 0 na zdi, ven do dvora */
function buttress(b: UltraBuilder, m: THREE.Matrix4, u: number, w: number, foot: number, head: number, h: number, s: Surface): void {
  const side = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(foot, 0), new THREE.Vector2(head, h), new THREE.Vector2(0, h + head * 0.5)]);
  // bokorys leží v rovině x, vytáhne se do šířky
  b.add(new THREE.ExtrudeGeometry(side, { depth: w, bevelEnabled: false }), put(m, u + w / 2, 0, 0, 0, -Math.PI / 2), s);
}

/** líc zdi do dvora; `brick` = cihlové opěráky, jinak kamenné se soklem */
function facade(b: UltraBuilder, m: THREE.Matrix4, half: number, eave: number, us: readonly number[], brick: boolean): void {
  b.box(put(m, 0, 5.47, 0.035), half * 2, 0.045, 0.1, { color: '#5b5348', wood: -0.6, rough: 0.7 }); b.box(put(m, 0, 5.42, 0.02), half * 2, 0.06, 0.06, FRAME); b.box(put(m, 0, 0.17, 0.02), half * 2, 0.34, 0.06, STONE);
  us.forEach((u, i) => {
    const y = 6.7, w = 0.42, h = 0.95;
    if (!brick && i === 1) {
      // větší okno s cihlovým ostěním
      const r = 0.36, line = (g: number): THREE.Vector2[] => [new THREE.Vector2(-r - g, 6.15 - g * 0.6), new THREE.Vector2(r + g, 6.15 - g * 0.6), ...Array.from({ length: 13 }, (_, k) => new THREE.Vector2(Math.cos(k / 12 * Math.PI) * (r + g), 7.05 + Math.sin(k / 12 * Math.PI) * (r + g)))], ring = new THREE.Shape(line(0.2));
      ring.holes.push(new THREE.Path(line(0))); b.add(new THREE.ExtrudeGeometry(ring, { depth: 0.03, bevelEnabled: false }), put(m, u, 0, 0), { ...BRICKS, wood: -0.6 }); b.add(new THREE.ShapeGeometry(new THREE.Shape(line(0))), put(m, u, 0, 0.004), PANE);
      for (const e of [-0.18, 0, 0.18]) b.box(put(m, u + e, 6.72, 0.02), 0.014, 1.25, 0.014, BARS);
      return;
    }
    b.box(put(m, u, y, 0), w, h, 0.012, PANE);
    for (const e of [-1, 1]) { b.box(put(m, u + e * (w / 2 + 0.07), y, 0.012), 0.14, h + 0.28, 0.05, SILL); b.box(put(m, u, y + e * (h / 2 + 0.07), 0.012), w, 0.14, 0.05, SILL); }
    for (const e of [-0.13, -0.045, 0.045, 0.13]) b.box(put(m, u + e, y, 0.02), 0.012, h, 0.012, BARS);
  });
  for (const u of [-half + 0.3, -2.05, 2.05, half - 0.3]) {
    const corner = Math.abs(u) > 3;
    if (brick) { if (!corner) buttress(b, m, u, 1.02, 0.95, 0.24, 5.9, BRICKS); continue; }
    buttress(b, m, u, corner ? 0.5 : 0.62, corner ? 0.4 : 0.6, corner ? 0.24 : 0.36, 4.9, STONE); b.box(put(m, u, 0.36, corner ? 0.24 : 0.34), corner ? 0.62 : 0.76, 0.72, corner ? 0.5 : 0.7, STONE);
  }
  if (brick) for (const u of us) hedge(b, put(m, u, 0, 0.3), 1.75, HEDGE_TOP, 0.42);
  // podbití, krokve, žlab a svod
  b.box(put(m, 0, eave - 0.03, 0.24), half * 2, 0.04, 0.5, TIMBER); b.box(put(m, 0, eave - 0.13, 0.03), half * 2, 0.18, 0.08, TIMBER);
  for (let i = -8; i <= 8; i++) b.box(put(m, i * half / 8.5, eave - 0.11, 0.24), 0.08, 0.13, 0.44, TIMBER);
  const pipe = (x: number, y: number, z: number) => new THREE.Vector3().setFromMatrixPosition(put(m, x, y, z));
  b.tube([pipe(-half + 0.5, eave - 0.03, 0.5), pipe(half - 0.5, eave - 0.03, 0.5)], 0.065, GUTTER, 8, 1);
}

/** střecha nad ambitem od okapu nahoru: řady prejzů kreslí shader, geometrie má jen jejich stupně */
function roof(b: UltraBuilder, m: THREE.Matrix4, half: number, eave: number, vent: number): void {
  const rows = 17, step = 0.25, rise = 0.225, over = 0.5, tile: Surface = { color: '#7c4b3c', wood: PANTILE, rough: 0.88 };
  for (let r = 0; r < rows; r++) {
    const z = over - r * step, y = eave + 0.02 + r * rise, a = half - z, c = a + step, pos = [-a, y + 0.035, z, a, y + 0.035, z, c, y + rise, z - step, -c, y + rise, z - step, -a, y - 0.005, z, a, y - 0.005, z], t = 0.92 + 0.16 * b.rnd();
    const g = new THREE.BufferGeometry(), slope = Math.hypot(step, rise); g.setAttribute('position', new THREE.Float32BufferAttribute([...pos, pos[0], pos[1], pos[2], pos[3], pos[4], pos[5]], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([...Array.from({ length: 4 }, () => [0, step / slope, rise / slope]).flat(), ...Array.from({ length: 4 }, () => [0, 0, 1]).flat()], 3)); g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 7, 4, 7, 6]);
    b.add(g, m, tile, () => t);
  }
  const y = eave + 1.5, z = -1.05;
  b.box(put(m, vent, y, z), 0.72, 0.62, 0.9, TIMBER); b.box(put(m, vent, y - 0.02, z + 0.451), 0.52, 0.4, 0.01, PANE); for (let i = 0; i < 4; i++) b.box(put(m, vent, y - 0.17 + i * 0.1, z + 0.46, 0.5), 0.52, 0.012, 0.05, TIMBER);
  b.box(put(m, vent, y + 0.36, z + 0.02, 0.18), 0.92, 0.06, 1.15, { ...tile, wood: -0.6 });
}

/** čtyři líce dvora s půlkami `x`, `z`; na jih a východ cihlové opěráky s plůtky, na sever a západ kamenné s břečťanem */
export function courtFacades(b: UltraBuilder, x: number, z: number, eave: number, xs: readonly number[], zs: readonly number[]): void {
  const sides: [THREE.Matrix4, number, readonly number[], boolean, number][] = [[at(0, 0, z, 0, Math.PI), x, xs, true, 2.2], [at(x, 0, 0, 0, -Math.PI / 2), z, zs, true, -2.4], [at(0, 0, -z), x, xs, false, -1.8], [at(-x, 0, 0, 0, Math.PI / 2), z, zs, false, 2]];
  for (const [m, half, us, brick, vent] of sides) { facade(b, m, half, eave, us, brick); roof(b, m, half, eave, vent); }
  const [north, west] = [sides[2][0], sides[3][0]];
  ivy(b, north, -x, 7.3); ivy(b, west.clone().multiply(new THREE.Matrix4().makeScale(-1, 1, 1)), -z, 6.9);
  // svody v rozích
  for (const [e, f] of [[1, 1], [1, -1]]) b.tube([[0.5, eave - 0.05], [0.2, eave - 0.5], [0.12, eave - 0.8], [0.12, 0.1]].map(([d, y]) => new THREE.Vector3(e * (x - d), y, f * (z - d))), 0.045, GUTTER, 7, 14);
}

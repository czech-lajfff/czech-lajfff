// Adventní smrk Ultra: přesleny větví z karet s jehličím, řetězy žárovek zavěšené na koncích větví, skleněné koule,
// hvězda a dřevěná ohrádka. Rozměry drží běžný strom (world/adventTree.ts): poloměr do 5 m, hvězda ve 23 m.
import * as THREE from 'three';
import { at, mulberry, SprigBuilder, UltraBuilder } from './ultraBuilder';
import type { Bulb } from './ultraMaterials';
import { type Clump, snowClumps } from './ultraSnow';

export const TREE_HEIGHT = 23;
const BASE = 0.95, TOP = 22.3;
/** obrys koruny ve výšce y */
export const crownRadius = (y: number): number => Math.max(0, 0.1 + 4.75 * Math.pow(Math.max(0, 1 - (y - BASE) / (TOP - BASE)), 0.88));

const UP = new THREE.Vector3(0, 1, 0);

/** jednoduchá mřížka po 1 m na hledání nejbližších bodů */
class Grid {
  private cells = new Map<string, THREE.Vector3[]>();
  add(p: THREE.Vector3): void { const k = this.key(p.x, p.y, p.z), c = this.cells.get(k); if (c) c.push(p); else this.cells.set(k, [p]); }
  private key(x: number, y: number, z: number): string { return `${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`; }
  *near(p: THREE.Vector3): Generator<THREE.Vector3> {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) yield* this.cells.get(this.key(p.x + i, p.y + j, p.z + k)) ?? [];
  }
}

interface Twig { p: THREE.Vector3; d: THREE.Vector3; len: number; tone: number }

export interface UltraTree {
  /** jehličí v náhodném pořadí karet */
  foliage: THREE.BufferGeometry;
  /** kmen, jádro koruny, ohrádka, dárky a hvězda */
  solid: THREE.BufferGeometry;
  /** skleněné koule: poloha, poloměr, barva */
  baubles: { p: THREE.Vector3; r: number; color: string }[];
  bulbs: Bulb[];
  /** chomáče sněhu na horních větvičkách */
  snow: THREE.BufferGeometry;
}

export function buildTree(): UltraTree {
  const rnd = mulberry(1224), twigs: Twig[] = [], tips: THREE.Vector3[] = [], hooks: THREE.Vector3[] = [];
  // koule visí na jehličí poslední větvičky, ne až za její špičkou
  const hook = () => { const w = twigs[twigs.length - 1]; hooks.push(w.p.clone().addScaledVector(w.d, w.len * 0.6)); };
  const dir = new THREE.Vector3(), side = new THREE.Vector3(), p = new THREE.Vector3(), d = new THREE.Vector3();
  let turn = 0;
  for (let y = BASE + 0.25; y < TOP - 0.2;) {
    const R = crownRadius(y), t = (y - BASE) / (TOP - BASE), n = Math.round(5 + R * 3);
    turn += 1.9;
    const reach = 0.93 + rnd() * 0.14;
    for (let i = 0; i < n; i++) {
      const a = turn + ((i + (rnd() - 0.5) * 0.55) / n) * Math.PI * 2, L = R * reach * (0.84 + rnd() * 0.24);
      // dole větve klesají a špičkou se zvedají, u vrcholu míří šikmo vzhůru
      const rise = -0.2 + t * 0.85 + (rnd() - 0.5) * 0.14, sag = 0.16 * (1 - t);
      dir.set(Math.sin(a), 0, Math.cos(a)); side.set(dir.z, 0, -dir.x);
      const y0 = y + (rnd() - 0.5) * 0.35, point = (s: number, out: THREE.Vector3) => out.copy(dir).multiplyScalar(s * L).setY(y0 + (rise * s - sag * Math.sin(s * Math.PI)) * L * 0.6);
      const step = 0.3 / Math.max(L, 0.3);
      for (let s = L > 1.6 ? 0.3 : 0.08; s < 1.0001; s += step) {
        point(s, p);
        const depth = s * L / Math.max(R, 0.3), tone = 0.2 + 0.85 * THREE.MathUtils.smoothstep(depth, 0.35, 1);
        d.copy(dir).setY(rise * 0.6 - sag * Math.cos(s * Math.PI)).normalize();
        twigs.push({ p: p.clone(), d: d.clone().addScaledVector(UP, (rnd() - 0.5) * 0.3).normalize(), len: 0.62 + rnd() * 0.2, tone });
        const wing = Math.min(1.25, (1 - s) * L * 0.5 + 0.12);
        for (const k of [-1, 1]) {
          d.copy(dir).multiplyScalar(0.65).addScaledVector(side, k * 0.8).setY(rise * 0.3 - 0.16 - rnd() * 0.3).normalize();
          for (let q = 0; q < wing; q += 0.42) {
            const start = p.clone().addScaledVector(d, q);
            twigs.push({ p: start, d: d.clone().addScaledVector(dir, (rnd() - 0.3) * 0.5).normalize(), len: 0.52 + rnd() * 0.24, tone: tone * (0.86 + rnd() * 0.24) });
          }
          if (s > 0.7) { tips.push(p.clone().addScaledVector(d, wing + 0.3)); hook(); }
        }
      }
      tips.push(point(1, new THREE.Vector3()).addScaledVector(dir, 0.42));
      hook();
    }
    y += 0.34 + R * 0.075;
  }
  // vrcholový výhon
  for (let k = 0; k < 26; k++) { const a = rnd() * 7; twigs.push({ p: new THREE.Vector3(0, TOP - 1.2 + k * 0.05, 0), d: new THREE.Vector3(Math.sin(a) * 0.55, 0.8, Math.cos(a) * 0.55).normalize(), len: 0.5, tone: 0.9 }); }

  // řetězy ve šroubovici; žárovky sedí na nejbližší špičce větve
  const bulbs: Bulb[] = [], lights = new Grid(), tipGrid = new Grid();
  for (const q of tips) tipGrid.add(q);
  const warm = new THREE.Color(1, 0.55, 0.2).multiplyScalar(3.4), white = new THREE.Color(1, 0.74, 0.44).multiplyScalar(3.4);
  let angle = 0;
  for (let y = 1.15; y < TOP;) {
    const R = crownRadius(y), da = 0.27 / Math.max(R, 0.35);
    angle += da; y += da / (Math.PI * 2) * 0.72;
    const c = new THREE.Vector3(Math.sin(angle) * R * 1.03, y + Math.sin(angle * 5.3) * 0.2, Math.cos(angle) * R * 1.03);
    let best: THREE.Vector3 | null = null, bd = 0.32;
    for (const q of tipGrid.near(c)) { const e = q.distanceTo(c); if (e < bd) { bd = e; best = q; } }
    if (best) c.lerp(best, 0.75);
    lights.add(c);
    bulbs.push({ x: c.x, y: c.y, z: c.z, r: 0.024, color: rnd() < 0.7 ? warm : white, twinkle: rnd() < 0.12 ? rnd() + 0.01 : 0 });
  }

  // sníh leží jen na větvičkách, nad kterými nejsou další: sloupečky 0,25 m s výškami větviček
  const columns = new Map<string, number[]>(), column = (x: number, z: number, di: number, dk: number) => `${Math.floor(x * 4) + di},${Math.floor(z * 4) + dk}`;
  const middle = (w: Twig) => mid.copy(w.p).addScaledVector(w.d, w.len * 0.6);
  const mid = new THREE.Vector3();
  for (const w of twigs) { middle(w); const k = column(mid.x, mid.z, 0, 0), c = columns.get(k); if (c) c.push(mid.y); else columns.set(k, [mid.y]); }
  const open = (p: THREE.Vector3) => { let over = 0; for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) for (const y of columns.get(column(p.x, p.z, i, k)) ?? []) if (y > p.y + 0.09 && y < p.y + 1.3) over += i || k ? 0.35 : 1; return 1 / (1 + over * 0.22); };
  const clumps: Clump[] = [], heaps = new Grid(), snowRnd = mulberry(77);

  const sprigs = new SprigBuilder(5), roll = new THREE.Vector3(), out = new THREE.Vector3();
  for (const w of twigs) {
    middle(w);
    let warmth = 0;
    for (const q of lights.near(mid)) { const e = q.distanceToSquared(mid); warmth += 0.05 / (e + 0.05); }
    out.set(mid.x, 0, mid.z).normalize().setY(0.35).normalize();
    // karta natočená náhodně kolem své osy: koruna je plná z boku i zespodu
    roll.set(rnd() - 0.5, 0.45, rnd() - 0.5).addScaledVector(out, 0.5).normalize();
    const snowy = open(mid) * THREE.MathUtils.smoothstep(w.tone, 0.3, 0.85);
    sprigs.card(w.p, w.d, roll, out, w.len, w.tone, Math.min(1.6, warmth) * (0.35 + 0.65 * w.tone), 0.16, snowy);
    // chomáče nesmějí přikrýt žárovku
    if (w.tone < 0.7 || snowy < 0.5 || snowRnd() > snowy * 0.8) continue;
    let free = true;
    for (const q of heaps.near(mid)) if (q.distanceToSquared(mid) < 0.08) { free = false; break; }
    if (free) for (const q of lights.near(mid)) if (q.distanceToSquared(mid) < 0.02) { free = false; break; }
    if (!free) continue;
    const p = mid.clone().setY(mid.y + 0.015), k = 0.7 + snowRnd() * 0.6;
    heaps.add(p);
    clumps.push({ p, d: w.d.clone(), len: 0.19 * k, w: 0.085 * k, h: 0.05 * k });
  }

  const b = new UltraBuilder(9);
  b.lathe(at(0, 0, 0), [[0.34, 0], [0.3, 1.2], [0.2, 9], [0.05, 22.2], [0, 22.6]], { color: '#4a3626', rough: 0.95 }, 12);
  // tmavé jádro koruny, aby mezi větvemi neprosvítalo nebe
  const core: [number, number][] = [[0, 1.25]];
  for (let y = 1.35; y < TOP - 0.8; y += 1) core.push([crownRadius(y) * 0.52, y]);
  core.push([0, TOP - 0.7]);
  b.lathe(at(0, 0, 0), core, { color: '#0c1a0f', rough: 1 }, 14);
  // hvězda: osmicípá, zlacená, prosvětlená
  const star: THREE.Vector3[] = [];
  for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2, r = i % 4 === 0 ? 0.95 : i % 2 === 0 ? 0.62 : 0.24; star.push(new THREE.Vector3(Math.sin(a) * r, Math.cos(a) * r, 0)); }
  const sg = new THREE.BufferGeometry(), sp: number[] = [];
  for (let i = 0; i < 16; i++) for (const z of [0.17, -0.17]) { const q = star[i], r = star[(i + 1) % 16]; if (z > 0) sp.push(0, 0, z, r.x, r.y, 0, q.x, q.y, 0); else sp.push(0, 0, z, q.x, q.y, 0, r.x, r.y, 0); }
  sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3)); sg.computeVertexNormals();
  for (const ry of [0, Math.PI / 2]) b.add(sg, at(0, TREE_HEIGHT, 0, 0, ry), { color: '#ffb23e', metal: 0.6, rough: 0.3, glow: 2.4 });
  // ohrádka kolem paty: svislá prkna mezi dvěma ližinami
  const posts = 44, ring = 1.75;
  for (let i = 0; i < posts; i++) {
    const a = i / posts * Math.PI * 2;
    b.board(at(Math.sin(a) * ring, 0.46, Math.cos(a) * ring, 0, a, 0).multiply(at(0, 0, 0, 0, 0, Math.PI / 2)), 0.9 + b.rnd() * 0.05, 0.2, 0.03, { color: '#6b4a30' });
  }
  for (const y of [0.2, 0.74]) for (let i = 0; i < 22; i++) { const a = i / 22 * Math.PI * 2; b.board(at(Math.sin(a) * (ring + 0.035), y, Math.cos(a) * (ring + 0.035), 0, a, 0), 0.52, 0.09, 0.035, { color: '#4d3423' }); }
  // dárky pod spodními větvemi
  const wraps = [['#8e1f22', '#d8b25a'], ['#d8cfbd', '#8e1f22'], ['#1f4d38', '#d8b25a'], ['#b58a3c', '#7a1a1e'], ['#23415e', '#e4ded0']];
  for (let i = 0; i < 14; i++) {
    const a = i / 14 * Math.PI * 2 + b.rnd() * 0.3, r = 2.15 + b.rnd() * 0.45, w = 0.32 + b.rnd() * 0.3, h = 0.2 + b.rnd() * 0.32, dd = 0.28 + b.rnd() * 0.25, [paper, ribbon] = wraps[i % wraps.length];
    const m = at(Math.sin(a) * r, h / 2, Math.cos(a) * r, 0, b.rnd() * 3, 0), rib = { color: ribbon, rough: 0.35 };
    b.box(m, w, h, dd, { color: paper, rough: 0.5 });
    b.box(m, w * 0.14, h + 0.012, dd + 0.012, rib); b.box(m, w + 0.012, h + 0.012, dd * 0.14, rib);
    for (const k of [-1, 1]) b.add(new THREE.TorusGeometry(0.055, 0.016, 5, 10), m.clone().multiply(at(k * 0.05, h / 2 + 0.035, 0, 0.5, 0, k * 0.6)), rib);
  }

  // koule visí pod špičkami větví, dole větší
  const baubles: UltraTree['baubles'] = [], colors = ['#a3121a', '#a3121a', '#c8922e', '#c8922e', '#b8a58a', '#6d0f16'], used = new Grid();
  for (let guard = 0; baubles.length < 300 && guard < 6000; guard++) {
    const q = hooks[Math.floor(rnd() * hooks.length)];
    // nejnižší větvičky leží na dlažbě, koule by se zabořila
    if (q.y < 0.5 || rnd() > (q.y < 3 ? 0.6 : 1)) continue;
    let ok = true;
    for (const o of used.near(q)) if (o.distanceTo(q) < 0.62) { ok = false; break; }
    if (!ok) continue;
    used.add(q);
    const r = (0.085 + rnd() * 0.075) * (1.1 - 0.35 * q.y / TOP);
    baubles.push({ p: new THREE.Vector3(q.x, q.y - r * 1.1, q.z), r, color: colors[Math.floor(rnd() * colors.length)] });
  }
  const solid = b.build();
  // pod větve k ohrádce a dárkům doletí jen poprašek
  solid.setAttribute('aCover', new THREE.BufferAttribute(new Float32Array(solid.getAttribute('position').count).fill(0.55), 1));
  return { foliage: sprigs.build(), solid, baubles, bulbs, snow: snowClumps(clumps) };
}

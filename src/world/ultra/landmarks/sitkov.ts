// Šítkovská vodárenská věž u Mánesa v Ultra (1588–1591, báň z 18. století): kvádrové zdivo po řádcích, okénka v ostění, kleštiny
// a osmiboká měděná báň s dlouhou špicí. Rozměry a náklon sdílí s běžným modelem (waterTowers.ts), kresba kvádrů je smyšlená.
import * as THREE from 'three';
import { TOWERS } from '../../landmarkRules';
import { SITKOV, sitkovLean } from '../../waterTowers';
import { COPPER, IRON } from './gothic';
import { KIND, LAYER, at, type Mason, type P2, type Profile, type Stone } from './mason';
import { V, block, tr } from './palace';

const STONE: Stone = { color: '#8a7660', kind: KIND.rubble, rough: 0.94, soot: 0.3 }, FRAME: Stone = { color: '#a8967c', rough: 0.92, soot: 0.22 }, BASE: Stone = { color: '#8f8a76', kind: KIND.ashlar, rough: 0.93, soot: 0.35 }, BAND: Stone = { color: '#8a7a64', rough: 0.92, soot: 0.42 };
const DARK: Stone = { color: '#191714', kind: KIND.paint, rough: 0.9 }, WOOD: Stone = { color: '#4a453c', layer: LAYER.wood, rough: 0.8, soot: 0.3 }, SKIN: Stone = { ...COPPER, color: '#475a53', rough: 0.55 }, GREEN: Stone = { ...COPPER, color: '#6d9c88', rough: 0.65 };
const TONES = ['#9c876c', '#7d6b55', '#8f7b63', '#a18e74', '#84705a', '#94806a'];
const rnd = (a: number, b: number, c = 0): number => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return s - Math.floor(s); };

export function sitkov(m: Mason): void {
  const { w, d, a } = TOWERS.find((t) => t.key === 'sitkovWater')!, [lx, lz] = sitkovLean(a), top = SITKOV.top, X = lx * top, Z = lz * top;
  // náklon: posun úměrný výšce od hladiny; nad korunou zdiva už je stálý
  const lean = new THREE.Matrix4().set(1, lx, 0, 0, 0, 1, 0, 0, 0, lz, 1, 0, 0, 0, 0, 1);
  m.box(0, 0, w + 0.24, d + 0.24, -3, 2.3, BASE); m.box(0, 0, w + 0.1, d + 0.1, 2.3, 2.42, BASE);
  for (let i = 0; i < 4; i++) {
    const side = i % 2 ? d : w, half = (i % 2 ? w : d) / 2, f = lean.clone().multiply(at(0, 0, 0, i * Math.PI / 2)).multiply(at(0, 0, half)), s = side / 2, holes: P2[][] = SITKOV.rows.map((y) => [[-0.36, y - 0.46], [0.36, y - 0.46], [0.36, y + 0.46], [-0.36, y + 0.46]]);
    m.wall(f, [[-s, 0], [s, 0], [s, top], [-s, top]], holes, STONE);
    // kvádry: řádky 0,42–0,5 m, každý kámen jiný odstín a vysazení
    m.fine(() => { let y = 2.5, r = 0; while (y < 34) { const h = 0.42 + 0.1 * rnd(r, i), skip = SITKOV.bands.some((b) => y + h > b && y < b + 0.17), win = SITKOV.rows.find((v) => y + h > v - 0.72 && y < v + 0.95); let x = -s + (r % 2 ? 0 : 0.25 * rnd(r, i, 4)); while (!skip && x < s - 0.08) { const l = Math.min(0.55 + 0.75 * rnd(r, x, i), s - x), t = rnd(x, r, i + 9); if (!(win && x + l > -0.7 && x < 0.7) && t > 0.22) { const e = 0.012 + 0.035 * rnd(x, i, r); block(m, f, x + 0.012, x + l - 0.012, y + 0.012, y + h - 0.012, 0, e, { ...STONE, kind: KIND.plain, color: TONES[Math.floor(t * 97) % TONES.length], soot: 0.16 + 0.3 * rnd(r, x, 3) }); } x += l; } y += h; r++; } });
    SITKOV.rows.forEach((y, j) => { const g = tr(f, 0, y), o: P2[] = [[-0.36, -0.46], [0.36, -0.46], [0.36, 0.46], [-0.36, 0.46]]; m.reveal(g, o, 0.03, -0.45, FRAME); m.panel(g, o, -0.43, DARK); for (const e of [-1, 1]) block(m, g, e > 0 ? 0.36 : -0.6, e > 0 ? 0.6 : -0.36, -0.5, 0.5, -0.02, 0.04, FRAME); block(m, g, -0.66, 0.66, 0.46, 0.9, -0.02, 0.05, FRAME); block(m, g, -0.64, 0.64, -0.66, -0.46, -0.02, 0.07, FRAME); m.fine(() => { for (const u of [-0.12, 0.12]) block(m, g, u - 0.015, u + 0.015, -0.46, 0.46, -0.2, -0.17, IRON); for (const v of [-0.15, 0.15]) block(m, g, -0.36, 0.36, v - 0.015, v + 0.015, -0.2, -0.17, IRON); });
      // litinové růžice kleštin
      if (j % 2 === 0) for (const e of j % 4 ? [-1] : [-1, 1]) { const c = V(e * 2.9, y - 1.1 + 0.3 * rnd(i, j), 0.05).applyMatrix4(f); m.fine(() => { m.ball(c.x, c.y, c.z, 0.13, IRON, 8); for (let q = 0; q < 4; q++) { const t = q * Math.PI / 4 + 0.4, p = V(Math.cos(t) * 0.24, Math.sin(t) * 0.24, 0).transformDirection(f).multiplyScalar(0.24); m.rod(c.clone().add(p), c.clone().sub(p), 0.03, IRON, 5); } }); } });
    const cord: Profile = [[0, 0], [0.1, 0.05], [0.13, 0.12], [0.02, 0.2]]; for (const y of SITKOV.bands) m.trim(f, [[s + 0.1, y], [-s - 0.1, y]], cord.map(([u, v]): P2 => [v, u]), BAND);
    // dřevěná římsa pod plechovou střechou
    block(m, f, -s - 0.22, s + 0.22, 34.0, 34.45, 0, 0.22, WOOD); block(m, f, -s - 0.55, s + 0.55, 34.45, 34.72, 0, 0.55, WOOD); m.fine(() => { for (let x = -s; x <= s; x += 0.55) block(m, f, x - 0.07, x + 0.07, 34.2, 34.5, 0.2, 0.62, WOOD); });
  }
  // prkenný arkýř pod římsou na straně k řece
  { const f = lean.clone().multiply(at(-w / 2, 0, d / 2 - 1.6, -Math.PI / 2)); block(m, f, -0.75, 0.75, 30.6, 34.6, 0, 0.8, WOOD); m.fine(() => { for (let x = -0.7; x < 0.75; x += 0.2) block(m, f, x, x + 0.17, 30.45 + 0.12 * rnd(x, 2), 34.5, 0.8, 0.825, WOOD); }); m.rod(V(-0.6, 30.6, 0.7).applyMatrix4(f), V(-0.6, 29.7, 0.02).applyMatrix4(f), 0.06, WOOD, 6); m.rod(V(0.6, 30.6, 0.7).applyMatrix4(f), V(0.6, 29.7, 0.02).applyMatrix4(f), 0.06, WOOD, 6); }
  // střecha: nízká stříška, báň, špice s makovicí a praporkem
  m.box(X, Z, w + 1.55, d + 1.55, 34.72, 34.95, { ...SKIN, color: '#3f4a45' });
  { const e = w / 2 + 0.77, g = d / 2 + 0.77, P = (x: number, y: number, z: number) => V(X + x, y, Z + z), t = 4.3; m.quad(P(-e, 34.95, g), P(e, 34.95, g), P(t, 36, t), P(-t, 36, t), SKIN); m.quad(P(e, 34.95, g), P(e, 34.95, -g), P(t, 36, -t), P(t, 36, t), SKIN); m.quad(P(e, 34.95, -g), P(-e, 34.95, -g), P(-t, 36, -t), P(t, 36, -t), SKIN); m.quad(P(-e, 34.95, -g), P(-e, 34.95, g), P(-t, 36, t), P(-t, 36, -t), SKIN); }
  const onion: P2[] = [[4.95, 35.6], [4.45, 36.1], [4.12, 36.6], [4.1, 36.95], [4.42, 37.6], [4.85, 38.3], [5.12, 39.1], [5.27, 39.9], [5.22, 40.6], [4.98, 41.3], [4.5, 42], [3.8, 42.7], [2.9, 43.3], [2.1, 43.75], [1.47, 44.15]], needle: P2[] = [[1.47, 44.15], [1.05, 44.6], [0.74, 45.15], [0.5, 45.9], [0.34, 46.8], [0.24, 47.8], [0.17, 48.8], [0.14, 49.05]];
  m.loft(X, Z, onion, 8, SKIN); m.loft(X, Z, needle, 8, GREEN);
  const rim = (r: number, k: number): THREE.Vector3 => { const t = (k + 0.5) * Math.PI / 4; return V(X + r * Math.sin(t), 0, Z + r * Math.cos(t)); };
  m.fine(() => {
    for (let k = 0; k < 8; k++) {
      for (let j = 0; j + 1 < onion.length; j++) { const p = rim(onion[j][0], k), q = rim(onion[j + 1][0], k); p.y = onion[j][1]; q.y = onion[j + 1][1]; m.rod(p, q, 0.05, j > 5 && j < 10 ? GREEN : SKIN, 5); }
      // zelené zatekliny a vodorovné drážky plechu
      const on = (j: number, u: number, o: number): THREE.Vector3 => { const p = rim(onion[j][0] + o, k).lerp(rim(onion[j][0] + o, k + 1), u); p.y = onion[j][1]; return p; };
      for (let c = 0; c < 9; c++) { const u = (c + 0.1) / 9, t = rnd(k, c, 5), j0 = 5 + Math.floor(rnd(k, c, 6) * 2), j1 = 8 + Math.floor(rnd(k, c, 7) * 5); if (t < 0.45) continue; for (let j = j0; j < j1; j++) m.quad(on(j, u, 0.012), on(j, u + 0.085, 0.012), on(j + 1, u + 0.085, 0.012), on(j + 1, u, 0.012), { ...GREEN, color: t > 0.75 ? '#7fae98' : '#5f8375' }); }
      for (let j = 4; j < onion.length - 1; j++) m.rod(on(j, 0, 0.01), on(j, 1, 0.01), 0.018, SKIN, 4);
    }
  });
  m.loft(X, Z, [[0.2, 48.95], [0.22, 49.05], [0.1, 49.12]], 10, GREEN); m.ball(X, 49.4, Z, 0.36, GREEN, 16); m.rod(V(X, 49.7, Z), V(X, 51.5, Z), 0.035, IRON, 6);
  { const flag: Stone = { color: '#8f8252', kind: KIND.gold, metal: 0.8, rough: 0.45 }, o: P2[] = [[0.04, 50.45], [0.62, 50.4], [0.95, 50.2], [0.85, 50.55], [1.1, 50.72], [0.85, 50.82], [0.98, 51.08], [0.62, 50.98], [0.04, 51.02]]; m.plate(at(X, 0, Z, 0.5), o, [], -0.015, 0.015, flag, true); }
}

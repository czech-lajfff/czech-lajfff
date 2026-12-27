// Vstup do I. nádvoří z Hradčanského náměstí v Ultra (#1411): osm pískovcových pilířů s mříží, zlacený oblouk brány mezi
// souboji gigantů, menší sousoší a dva vlajkové stožáry bez vlajek. Pilíře stojí ve výřezech obrysu nádvoří z OSM (1568419063)
// a v místě sousoší (uzel 1200986341), rozvržení je podle fotografií v docs/ultra-hrad.md. Místo monogramu a znaků jsou jen
// akantové rozviliny, strážní budky mají jednoduché šikmé pruhy. Rozměry a kolize má běžný model (castle/courtyardModels.ts GATE), vrata jsou otevřená.
import * as THREE from 'three';
import { sentryBox } from '../../castle/sentryBoxes';
import { GATE, gateSpan, pierYaw, sentryPosts } from '../../castle/courtyardModels';
import { GOLD, IRON } from './gothic';
import { KIND, at, type Mason, type P2, type Stone } from './mason';
import { leaf, turned, volute } from './ornament';
import { place, type Statues } from './statues';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const ATTIC: Stone = { color: '#ddd6c6', kind: KIND.plain, soot: 0.12 }, STONE: Stone = { color: '#a8946f', kind: KIND.ashlar, soot: 0.36 }, CAP: Stone = { color: '#978565', kind: KIND.ashlar, soot: 0.42 }, FIGURE: Stone = { color: '#7d725f', soot: 0.5 }, POLE: Stone = { color: '#7a5637', kind: KIND.paint, rough: 0.7 };

const figure = (m: Mason, st: Statues, id: string, f: THREE.Matrix4, s = FIGURE): void => { m.fine(() => place(m, st, id, f, s)); m.far(() => place(m, st, `${id}~`, f, s)); };
const size = (f: THREE.Matrix4, k: number) => f.multiply(new THREE.Matrix4().makeScale(k, k, k));

/** kovaná mříž délky `len` v rámci f (x podél, z k náměstí), pata y */
function grille(m: Mason, f: THREE.Matrix4, len: number, h: number): void {
  const P = (x: number, y: number, z = 0) => V(x, y, z).applyMatrix4(f), n = Math.max(3, Math.round(len / 0.17));
  for (const y of [0.25, 0.95, h - 0.35]) m.rod(P(0, y), P(len, y), 0.035, IRON, 4);
  m.far(() => m.panel(f, [[0, 0.1], [len, 0.1], [len, h], [0, h]], 0, { ...IRON, color: '#55575a' }));
  m.fine(() => {
    for (let i = 0; i <= n; i++) { const x = i / n * len; m.rod(P(x, 0.05), P(x, h - (i % 2 ? 0.18 : 0)), 0.018, IRON, 4); if (i % 2 === 0) m.rod(P(x, h), P(x, h + 0.2), 0.035, GOLD, 4, 0.004); }
    for (const x of [len / 2]) for (const e of [-1, 1]) { volute(m, f.clone().multiply(at(x + e * 0.32, h + 0.18, 0)), 0.24, 0.05, GOLD, 1.5, e); leaf(m, f.clone().multiply(at(x + e * 0.12, h + 0.2, 0)), 0.2, 0.5, 0.1, GOLD); }
  });
}

/** podrobný vstup v rámci památky `courtyardGate` (landmarkRules.ts): střed GATE.c, y = 0 ve výšce GATE.datum */
export function courtyardGate(m: Mason, st: Statues): void {
  const L = ([u, v]: readonly [number, number]): P2 => [u - GATE.c[0], v - GATE.c[1]];
  GATE.piers.forEach(({ p, w, h, y: foot, id }, i) => {
    const [x, z] = L(p), yaw = pierYaw(i), y = foot - GATE.datum;
    // čelo k náměstí (−u)
    m.box(x, z, w + 0.2, w + 0.2, y - 1.6, y + 0.45, CAP, yaw); m.box(x, z, w, w, y + 0.45, y + h, STONE, yaw);
    m.box(x, z, w + 0.16, w + 0.16, y + h, y + h + 0.14, CAP, yaw); m.box(x, z, w + 0.44, w + 0.44, y + h + 0.14, y + h + 0.34, CAP, yaw); m.box(x, z, w + 0.1, w + 0.1, y + h + 0.34, y + h + 0.5, CAP, yaw);
    const top = y + h + 0.48, f = at(x, top, z, yaw);
    // Kyj sahá v datech sochy do 2,53 m, dýka do 2,09 m. Nad pilířem mají mít oba obři 3,6–3,8 m.
    if (id === 'kyj' || id === 'dyka') {
      const k = id === 'kyj' ? 1 : -1;
      figure(m, st, `gigant-${id}`, size(f.clone().multiply(at(0.12 * k, 0, -0.35)), id === 'kyj' ? 1.5 : 1.72)); figure(m, st, k > 0 ? 'porazeny-a' : 'porazeny-b', size(f.clone().multiply(at(-0.18 * k, 0, 0.42, 0.5 * k)), 1.32));
    } else if (id === 'orel') figure(m, st, id, size(f, 0.92));
    else figure(m, st, id, size(f, 1.12));
  });
  GATE.spans.forEach((kind, i) => {
    const { u, v, len, yaw, y: foot, leaves } = gateSpan(i), [x0, z0] = L([u, v]), y = foot - GATE.datum, f = at(x0, y, z0, yaw);
    if (kind === 'mriz') { const c = V(len / 2, 0, 0).applyMatrix4(f); m.box(c.x, c.z, len, 0.42, y - 1.4, y + 0.35, CAP, yaw); grille(m, f.multiply(at(0, 0.35, 0)), len, 2.5); return; }
    for (const l of leaves) grille(m, f.clone().multiply(at(l.at, 0.05, 0)).multiply(at(0, 0, 0, l.yaw)), l.len, 2.9);
    if (kind !== 'brana') return;
    // zlacený nadpražní oblouk s rozvilinami a vázou uprostřed
    const Q = (t: number, r = 0): P2 => [len * t, 3.3 + 1.15 * Math.sin(Math.PI * t) + r];
    for (const r of [0, 0.62]) for (let j = 0; j < 14; j++) { const [x0, y0] = Q(j / 14, r), [x1, y1] = Q((j + 1) / 14, r); m.rod(V(x0, y0, 0).applyMatrix4(f), V(x1, y1, 0).applyMatrix4(f), 0.05, r ? GOLD : IRON, 5); }
    m.fine(() => { for (let j = 0; j < 12; j++) { const [x, y1] = Q((j + 0.5) / 12, 0.31), e = j < 6 ? 1 : -1; volute(m, f.clone().multiply(at(x, y1, 0)), 0.27, 0.07, GOLD, 1.6, e); leaf(m, f.clone().multiply(at(x, y1 + 0.24, 0)), 0.2, 0.42, 0.12, GOLD); } });
    const c = V(...Q(0.5, 0.62), 0).applyMatrix4(f); turned(m, c.x, c.z, c.y, [[0.22, 0], [0.14, 0.1], [0.3, 0.32], [0.34, 0.5], [0.16, 0.66], [0.24, 0.74], [0.08, 0.98], [0, 1.1]], GOLD, 12);
  });
  for (const { x, y, z, yaw } of sentryPosts) sentryBox(x, y, z, yaw, (g, color) => m.mesh(g, null, { color, kind: KIND.paint }));
  // dva hladké smrkové stožáry uvnitř nádvoří (obecný tvar, bez vlajek)
  for (const p of GATE.poles) { const [x, z] = L(p), y = (v: number) => v - GATE.datum; m.box(x, z, 1.1, 1.1, y(71), y(72.35), CAP); m.rod(V(x, y(72.3), z), V(x, y(97), z), 0.24, POLE, 12, 0.09); m.ball(x, y(97.1), z, 0.17, GOLD, 10); }
}

/** trofeje na atice nad branou: velká ve středu, menší po stranách, mezi nimi stojící postavy se nekreslí */
export function trophies(m: Mason, st: Statues, f: THREE.Matrix4, len: number): void {
  const put = (x: number, k: number, w: number, h: number) => {
    const g = f.clone().multiply(at(x, 0, 0)), p = V(0, 0, 0).applyMatrix4(g), yaw = Math.atan2(f.elements[8], f.elements[10]);
    m.box(p.x, p.z, w, 0.75, p.y - 0.1, p.y + h, ATTIC, yaw); const q = size(g.multiply(at(0, h, 0)), k); if (k > 1) figure(m, st, 'trofej', q); else place(m, st, 'trofej~', q, FIGURE);
  };
  put(0, 1.35, 4.6, 0.55);
  for (const e of [-1, 1]) { put(e * len * 0.24, 0.8, 1.6, 0.35); if (len > 30) put(e * len * 0.42, 0.8, 1.6, 0.35); }
}

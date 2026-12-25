// Ciferníky: římské číslice, minutové rysky a ručičky jako pohyblivé díly `hour…` a `minute…` (landmarkField.ts).
import * as THREE from 'three';
import { KIND, at, ellipse, type Mason, type P2, type Stone } from './mason';

const ROMAN = ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
const tr = (m4: THREE.Matrix4, x: number, y: number, z = 0) => m4.clone().multiply(at(x, y, z));
const spin = (m4: THREE.Matrix4, a: number) => m4.clone().multiply(new THREE.Matrix4().makeRotationZ(-a));
/** plochý čtyřúhelník v rovině rámce */
export function flat(m: Mason, m4: THREE.Matrix4, p: P2[], z: number, s: Stone): void { m.panel(m4, p, z, s); }
const bar = (ax: number, ay: number, bx: number, by: number, w: number): P2[] => { const l = Math.hypot(bx - ax, by - ay), u = -(by - ay) / l * w / 2, v = (bx - ax) / l * w / 2; return [[ax - u, ay - v], [bx - u, by - v], [bx + u, by + v], [ax + u, ay + v]]; };

/** římské číslo výšky h se spodkem v y = 0, silné a vlasové tahy jako na věžních hodinách */
export function roman(m: Mason, m4: THREE.Matrix4, text: string, h: number, s: Stone, z = 0.01): void {
  const w = { I: 0.24, V: 0.62, X: 0.62 } as Record<string, number>, total = [...text].reduce((a, c) => a + w[c], 0) * h * 0.72;
  let x = -total / 2;
  for (const c of text) {
    const q = w[c] * h * 0.72, thick = h * 0.13, thin = h * 0.05, a = x + q * 0.14, b = x + q * 0.86;
    if (c === 'I') flat(m, m4, bar(x + q / 2, 0, x + q / 2, h, thick), z, s);
    else if (c === 'V') { flat(m, m4, bar(a, h, x + q / 2, 0, thick), z, s); flat(m, m4, bar(b, h, x + q / 2, 0, thin), z + 0.002, s); }
    else { flat(m, m4, bar(a, h, b, 0, thick), z, s); flat(m, m4, bar(a, 0, b, h, thin), z + 0.002, s); }
    // patky
    for (const y of [0, h - thin]) flat(m, m4, [[x + q * 0.04, y], [x + q * 0.96, y], [x + q * 0.96, y + thin], [x + q * 0.04, y + thin]], z + 0.001, s);
    x += q;
  }
}

/** ciferník poloměru r se středem v počátku rámce; `id` rozliší ručičky */
export function clockFace(m: Mason, m4: THREE.Matrix4, r: number, id: string, face: Stone, ink: Stone, rim: Stone): void {
  flat(m, m4, ellipse(0, 0, r, r, 48), 0, face);
  m.trim(m4, ellipse(0, 0, r, r, 48), [[-0.02, 0.0], [-0.02, 0.05], [0.03, 0.08], [r * 0.06, 0.05], [r * 0.06, -0.02]], rim, true);
  m.fine(() => {
    for (let i = 0; i < 12; i++) roman(m, spin(m4, i * Math.PI / 6).multiply(at(0, r * 0.6, 0)), ROMAN[i], r * 0.25, ink);
    for (let i = 0; i < 60; i++) flat(m, spin(m4, i * Math.PI / 30), [[-r * (i % 5 ? 0.006 : 0.014), r * 0.89], [r * (i % 5 ? 0.006 : 0.014), r * 0.89], [r * (i % 5 ? 0.006 : 0.014), r * 0.965], [-r * (i % 5 ? 0.006 : 0.014), r * 0.965]], 0.01, ink);
  });
  const origin = new THREE.Matrix4();
  m.part(`hour${id}`, tr(m4, 0, 0, 0.05), () => {
    flat(m, origin, [[-r * 0.035, -r * 0.18], [r * 0.035, -r * 0.18], [r * 0.025, r * 0.36], [-r * 0.025, r * 0.36]], 0, ink);
    flat(m, origin, [[0, r * 0.58], [-r * 0.1, r * 0.42], [0, r * 0.34], [r * 0.1, r * 0.42]], 0.002, ink);
  });
  m.part(`minute${id}`, tr(m4, 0, 0, 0.08), () => {
    flat(m, origin, [[-r * 0.03, -r * 0.24], [r * 0.03, -r * 0.24], [r * 0.008, r * 0.88], [-r * 0.008, r * 0.88]], 0, ink);
    flat(m, origin, ellipse(0, 0, r * 0.06, r * 0.06, 12), 0.004, ink);
  });
}
export const DARK_FACE: Stone = { color: '#1d232c', kind: KIND.paint, rough: 0.55 };
export const PALE_INK: Stone = { color: '#d9d3bf', kind: KIND.paint, rough: 0.6 };

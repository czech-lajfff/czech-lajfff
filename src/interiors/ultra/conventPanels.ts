// Exponáty galerie Anežského kláštera v Ultra: reprodukce gotických desek (Cleveland Museum of Art) a skeny sádrových odlitků
// soch (Statens Museum for Kunst), obojí CC0 1.0, viz public/data/LICENSE-DATA.md. Nejsou to díla ze zdejší expozice NGP.
import * as THREE from 'three';
import { at, type Surface, type UltraBuilder } from '../../city/ultra/ultraBuilder';
import { ultraTexture } from '../../city/ultra/ultraTextures';
import { loadStatues, type Statues } from '../../world/ultra/landmarks/statues';

export interface Relics { atlas: THREE.Texture; statues: Statues }
/** stáhne se až při vstupu do kláštera, asi 2,6 MB */
export async function loadRelics(): Promise<Relics> {
  const [atlas, statues] = await Promise.all([ultraTexture('desky', true, false), loadStatues('klaster', import.meta.env.BASE_URL)]);
  return { atlas, statues };
}

const GILT: Surface = { color: '#c99a42', metal: 0.88, rough: 0.34 }, OAK: Surface = { color: '#4a2f1c', wood: 0, rough: 0.45 }, RED: Surface = { color: '#5e2119', rough: 0.5 };

/** výřez v atlasu desky.webp (u0, v0, u1, v1) a poměr šířky k výšce; vypisuje tools/ultra-convent/panels.mjs */
export const PAINTINGS = {
  annunciation: [0.00098, 0.50195, 0.18115, 0.99805, 0.726], death: [0.18311, 0.50195, 0.38306, 0.99805, 0.806], coronation: [0.38501, 0.50195, 0.56738, 0.99805, 0.735], calvary: [0.56934, 0.50195, 0.76758, 0.99805, 0.799],
  'passion-left': [0.76953, 0.50195, 0.91187, 0.99805, 0.574], barbara: [0.91382, 0.50195, 0.99072, 0.99805, 0.31], crucifixion: [0.00098, 0.00195, 0.23389, 0.49805, 0.939], 'passion-right': [0.23584, 0.00195, 0.37939, 0.49805, 0.579],
  baptist: [0.38135, 0.00195, 0.54907, 0.49805, 0.676], lamentation: [0.55103, 0.00195, 0.72754, 0.49805, 0.712], catherine: [0.72949, 0.00195, 0.81201, 0.49805, 0.333],
} as const;
export type Painting = keyof typeof PAINTINGS;

/** malba vysoká `h` v profilovaném rámu, střed v počátku matice, z = 0 na zdi; samotné plátno jde do `pictures` */
export function painting(b: UltraBuilder, pictures: UltraBuilder, m: THREE.Matrix4, id: Painting, h: number, red = false): void {
  const [u0, v0, u1, v1, aspect] = PAINTINGS[id], w = h * aspect, put = (x: number, y: number, z: number) => m.clone().multiply(at(x, y, z));
  b.box(put(0, 0, 0.025), w + 0.12, h + 0.12, 0.05, OAK);
  pictures.add(new THREE.PlaneGeometry(w, h), put(0, 0, 0.052), { color: '#ffffff' }, undefined, (i) => [i % 2 ? u1 : u0, i < 2 ? v1 : v0]);
  for (const [o, d, t, s] of [[0.012, 0.066, 0.024, GILT], [0.045, 0.082, 0.046, red ? RED : OAK], [0.076, 0.072, 0.018, GILT]] as const) for (const e of [-1, 1]) {
    b.box(put(e * (w / 2 + o), 0, d / 2), t, h + o * 2 + t, d, s); b.box(put(0, e * (h / 2 + o), d / 2), w + o * 2 + t, t, d, s);
  }
}

/** oltářík s Oplakáváním Krista, na křídlech sv. Barbora a sv. Kateřina */
export function triptych(b: UltraBuilder, pictures: UltraBuilder, m: THREE.Matrix4, h: number): void {
  const c = h * PAINTINGS.lamentation[4] / 2 + 0.1;
  painting(b, pictures, m, 'lamentation', h);
  for (const [e, id] of [[-1, 'barbara'], [1, 'catherine']] as const) {
    const wing = m.clone().multiply(at(e * c, 0, 0, 0, -e * 0.16)).multiply(at(e * (h * PAINTINGS[id][4] / 2 + 0.09), 0, 0));
    painting(b, pictures, wing, id, h);
    for (const y of [-0.62, 0.62]) b.box(m.clone().multiply(at(e * (c - 0.005), y * h / 2, 0.06)), 0.03, 0.11, 0.03, { color: '#2a2724', metal: 0.7, rough: 0.5 });
  }
}

/** socha, poloha soklu, natočení, výška podstavce nad soklem a barva patiny */
export const SCULPTURES: readonly { id: string; x: number; z: number; yaw: number; lift: number; color: string }[] = [
  { id: 'panna', x: 15.15, z: -7.1, yaw: -Math.PI / 2, lift: 0.46, color: '#cdbd9c' }, { id: 'kunhuta', x: 15.15, z: 0, yaw: -Math.PI / 2, lift: 0.08, color: '#c9b690' }, { id: 'panna2', x: 15.15, z: 7.1, yaw: -Math.PI / 2, lift: 0.46, color: '#c6b59a' },
  { id: 'ecclesia', x: 14.1, z: -10.8, yaw: 0, lift: 0.08, color: '#c8ad86' }, { id: 'gabriel', x: 14.1, z: 10.8, yaw: Math.PI, lift: 0.08, color: '#cfc3a8' },
];
const TOP = 0.84;

/** sokly na kolizích běžné podoby a menší podstavce pod sochami */
export function plinths(b: UltraBuilder): void {
  for (const s of SCULPTURES) {
    b.box(at(s.x, 0.05, s.z), 1.02, 0.1, 1.02, { color: '#2f2c29', rough: 0.55 }); b.box(at(s.x, 0.45, s.z), 0.9, 0.7, 0.9, { color: '#d9d4c8', wood: -0.3, rough: 0.6 }); b.box(at(s.x, 0.82, s.z), 0.96, 0.04, 0.96, { color: '#2f2c29', rough: 0.4 });
    const w = s.lift > 0.2 ? 0.34 : 0.68; b.box(at(s.x, TOP + s.lift / 2, s.z), w, s.lift, w, { color: '#3a3733', rough: 0.5 });
  }
}

/** všechny sochy jako jedna síť s atributy materiálu místnosti; kouty mají zastínění spočítané ze skenu */
export function sculptures(statues: Statues): THREE.BufferGeometry {
  const list = SCULPTURES.map((s) => { const st = statues.get(s.id); if (!st) throw new Error(`socha ${s.id}`); return { s, g: st.geometry }; });
  const n = list.reduce((k, { g }) => k + g.getAttribute('position').count, 0), t = list.reduce((k, { g }) => k + g.getIndex()!.count, 0);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), surf = new Float32Array(n * 4), idx = new Uint32Array(t), c = new THREE.Color();
  let v = 0, k = 0;
  for (const { s, g } of list) {
    const p = g.getAttribute('position'), q = g.getAttribute('normal'), index = g.getIndex()!, cs = Math.cos(s.yaw), sn = Math.sin(s.yaw), base = v;
    c.set(s.color);
    for (let i = 0; i < p.count; i++, v++) {
      const x = p.getX(i), z = p.getZ(i), nx = q.getX(i), nz = q.getZ(i), light = 0.3 + 0.7 * q.getW(i);
      pos.set([s.x + cs * x + sn * z, TOP + s.lift + p.getY(i), s.z + cs * z - sn * x], v * 3); nor.set([cs * nx + sn * nz, q.getY(i), cs * nz - sn * nx], v * 3);
      col.set([c.r * light, c.g * light * (0.97 + 0.03 * light), c.b * light * (0.93 + 0.07 * light)], v * 3); surf.set([-0.3, 0.78, 0, 0], v * 4);
    }
    for (let i = 0; i < index.count; i++) idx[k++] = base + index.getX(i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aSurf', new THREE.BufferAttribute(surf, 4)); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeBoundingSphere();
  return g;
}

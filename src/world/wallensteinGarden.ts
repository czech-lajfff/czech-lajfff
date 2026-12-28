import * as T from 'three';
import { mulberry32 } from '../core/util';
import { mergeGeos } from './Bridges';
import type { Collision, Seg } from './Collision';
import { WALLENSTEIN_ORIGIN } from './landmarkRules';
import { gardenOpen } from './gardenHours';

type Point = [number, number];
const stone = '#ccb89e', cream = '#efdfbf', rose = '#be8c6f', bronze = '#475448', iron = '#39423e';
const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.94 });

/** Všechny díly jedné vrstvy převede na jedinou geometrii s barvami vrcholů. */
class Parts {
  parts: T.BufferGeometry[] = [];
  add(g: T.BufferGeometry, color: string, x: number, y: number, z: number) {
    const c = new T.Color(color), a = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < a.length; i += 3) c.toArray(a, i);
    g.setAttribute('color', new T.BufferAttribute(a, 3));
    this.parts.push(g.translate(x, y, z));
  }
  box(x: number, y: number, z: number, w: number, h: number, d: number, c: string, angle = 0) {
    this.add(new T.BoxGeometry(w, h, d).rotateY(angle), c, x, y, z);
  }
  oval(x: number, y: number, z: number, w: number, h: number, d: number, c: string, lean = 0) {
    this.add(new T.SphereGeometry(1, 8, 4).scale(w, h, d).rotateZ(lean), c, x, y, z);
  }
  turned(x: number, y: number, z: number, top: number, base: number, h: number, c: string, n = 16) {
    this.add(new T.CylinderGeometry(top, base, h, n), c, x, y, z);
  }
  mesh() { return new T.Mesh(mergeGeos(this.parts), material); }
}

/** Postava na malbě: poloha a výška pasu v poli, měřítko, náklon (rad), barva roucha a strana, na kterou ukazuje paže. */
type Figure = [z: number, h: number, size: number, lean: number, robe: string, arm: number];
/** Šest polí zadní stěny: barva oblohy a země, postavy, rekvizity [z, h, šířka, výška, náklon, barva]. Volné kompozice
 * s válečníky, poutníky a ležící postavou připomínají výjevy z trojské války, nejsou kopiemi fresek. */
const PAINTINGS: { sky: string; land: string; figures: Figure[]; props: [number, number, number, number, number, string][] }[] = [
  { sky: '#9aa09a', land: '#85765c', figures: [[-.25, -.1, 1.1, .05, '#a56f55', 1]], props: [[1.0, .1, .06, 3.3, .08, '#5d4d3a'], [-1.0, -.6, .75, 1.0, .1, '#8a7440']] },
  { sky: '#a39a86', land: '#7d7358', figures: [[-1.05, 0, .92, -.12, '#697d80', 1], [.95, -.1, .98, .14, '#b08a4f', -1]], props: [[0, -1.35, 1.1, .5, 0, '#8d8371']] },
  { sky: '#8d9793', land: '#7a7f63', figures: [[-.9, -.55, .8, .35, '#8d5648', 1], [.55, .05, 1.02, -.05, '#d0bd97', -1]], props: [[1.65, .35, .5, 2.9, .04, '#6d7554']] },
  { sky: '#a8a08c', land: '#8a7a60', figures: [[-1.45, 0, .85, 0, '#5f7466', 1], [0, .12, .95, .1, '#a4604c', 1], [1.4, -.1, .82, -.1, '#7c7f8a', -1]], props: [] },
  { sky: '#97938a', land: '#75694f', figures: [[.1, -.75, .95, 1.15, '#c2a578', 1], [1.35, .1, .9, -.18, '#6b6f86', -1]], props: [[-1.5, .5, .9, 2.4, -.1, '#7b5a48']] },
  { sky: '#9ca6a6', land: '#6f8084', figures: [[-1.2, -.2, .86, .2, '#b5814f', 1]], props: [[.75, -.95, 2.3, .55, .06, '#64503b'], [.7, .45, .08, 2.6, .05, '#5d4d3a'], [1.1, .5, 1.1, 1.7, -.12, '#cdbf9f']] },
];

/** Nízký reliéf místo textury nebo originálu fresky; `z`, `h` = střed pole. */
function painting(p: Parts, n: number, x: number, h: number, z: number) {
  const { sky, land, figures, props } = PAINTINGS[n];
  p.box(x + .18, h, z, .12, 3.98, 4.8, sky);
  p.box(x + .2, h - 1.4, z, .13, 1.18, 4.8, land);
  for (const [dz, dh, w, tall, lean, color] of props) p.add(new T.BoxGeometry(.1, tall, w).rotateX(lean), color, x + .24, h + dh, z + dz);
  for (const [dz, dh, size, lean, robe, arm] of figures) {
    const part = (g: T.BufferGeometry, c: string, out: number) => p.add(g.scale(1, size, size).rotateX(lean), c, x + out, h + dh, z + dz);
    part(new T.ConeGeometry(.74, 2.1, 7, 1, true).scale(.13, 1, 1).translate(0, -.38, 0), robe, .27);
    part(new T.SphereGeometry(1, 6, 3).scale(.10, .46, .39).translate(0, .55, 0), '#b29876', .28);
    part(new T.SphereGeometry(1, 6, 4).scale(.10, .27, .21).translate(0, 1.15, 0), '#c9ac85', .31);
    part(new T.BoxGeometry(.08, .15, .85).rotateX(-arm * .5).translate(0, .62, arm * .6), '#b89c78', .31);
  }
}

/** Zastřešená lodžie Valdštejnské saly terreny (sdílený půdorys podlahy i vyloučení pouličních lamp). */
export const SALA_TERRENA = { x: 80, z: 10.5, width: 9, length: 32, front: 84, rear: 76 } as const;
export function inWallensteinLoggia(x: number, z: number): boolean {
  const [ox, oz] = WALLENSTEIN_ORIGIN;
  return Math.abs(x - (ox + SALA_TERRENA.x)) <= SALA_TERRENA.width / 2
    && Math.abs(z - (oz + SALA_TERRENA.z)) <= SALA_TERRENA.length / 2;
}

function loggia(p: Parts, y: number) {
  // Tři otevřené půlkruhové arkády. Čelo směřuje k východu; hloubka kleneb
  // a tmavší kazety odliší lodžii od sousedního paláce, jehož půdorys zachováváme.
  const { x: lx, z: cz, width, length, front, rear } = SALA_TERRENA;
  p.box(lx, y + .14, cz, width, .28, length, stone);
  p.box(rear + .5, y + 6.6, cz, 1, 13.2, 32, rose);
  for (const z of [-15, 15]) p.box(80, y + 7, cz + z, 8, 14, 1.3, cream);
  for (const z of [-15, -5, 5, 15]) {
    p.box(front, y + .65, cz + z, 1.8, 1.3, 2, stone);
    for (const shift of [-.50, .50]) p.turned(front, y + 4.4, cz + z + shift, .40, .48, 6.2, '#dfc5a2');
    for (const h of [1.35, 7.45, 7.7]) p.turned(front, y + h, cz + z, .98, 1, .25, cream);
    p.box(front, y + 8, cz + z, 2, .5, 2.1, stone);
  }
  for (const u of [-10, 0, 10]) {
    const s = new T.Shape();
    s.moveTo(-5, 8); s.lineTo(-4.3, 8);
    s.absarc(0, 8, 4.3, Math.PI, 0, true);
    s.lineTo(5, 8); s.lineTo(5, 14); s.lineTo(-5, 14); s.closePath();
    p.add(new T.ExtrudeGeometry(s, { depth: 7.8, bevelEnabled: false, curveSegments: 9 }).rotateY(Math.PI / 2), cream, rear, y, cz + u);
    // Klenáky a malované medailony na zadní stěně.
    for (let i = 0; i < 13; i++) {
      const a = (i + .5) * Math.PI / 13;
      p.add(new T.BoxGeometry(.8, 1.05, .26).rotateX(-a), i % 2 ? stone : '#dfc7a2',
        front, y + 8 + 4.66 * Math.sin(a), cz + u + 4.66 * Math.cos(a));
    }
    for (const h of [3.3, 8.6]) {
      const x = rear + 1.05, z = cz + u;
      p.box(x, y + h, z, .3, 4.5, 5.3, cream);
      painting(p, (u / 10 + 1) * 2 + (h < 5 ? 0 : 1), x, y + h, z);
    }
  }
  for (const [h, w, d] of [[13.4, 9, 32], [14.05, 9.7, 33], [14.45, 10, 33.5]])
    p.box(80, y + h, cz, w, .42, d, cream);
  // Skládaná tašková střecha a tři vikýře nad arkádami.
  for (const side of [-1, 1]) {
    const roof = new T.BoxGeometry(6.7, .3, 32.8).rotateZ(-side * .51);
    p.add(roof, '#a85b40', 80 + side * 2.85, y + 16.12, cz);
  }
  for (const z of [-10, 0, 10]) {
    p.box(83, y + 16.2, cz + z, 2.1, 2.3, 1.9, cream);
    p.box(84.09, y + 16.35, cz + z, .12, 1.02, .87, '#645548');
    for (const side of [-1, 1]) p.add(new T.BoxGeometry(2.5, .20, 1.55).rotateX(side * .5), stone, 83, y + 17.6, cz + z + side * .62);
  }
  for (const z of [-10, 10]) {
    p.box(front, y + 1.23, cz + z, .44, .22, 7.8, stone);
    for (let i = -6; i <= 6; i++) p.turned(front, y + .76, cz + z + i * .56, .13, .19, .75, cream, 6);
  }
}

function figure(p: Parts, x: number, y: number, z: number, pose: number) {
  p.box(x, y + .13, z, 1.34, .26, 1.34, stone);
  p.box(x, y + .77, z, .91, 1.08, .91, '#b9aa97');
  p.box(x, y + 1.4, z, 1.19, .24, 1.19, cream);
  const tilt = pose % 2 ? -.15 : .15;
  for (const k of [-1, 1]) p.oval(x + .14 * k, y + 1.97, z + .08 * k, .13, .48, .14, bronze, k * .14);
  p.oval(x, y + 2.55, z, .31, .43, .21, bronze, tilt);
  p.oval(x - .06, y + 3.1, z, .17, .22, .16, bronze);
  p.oval(x - .35, y + 2.64, z, .12, .34, .11, bronze, -.65);
  p.oval(x + .34, y + 2.82, z, .11, .44, .12, bronze, pose % 3 ? -.63 : .8);
  if (pose % 3 === 0) p.turned(x + .55, y + 2.57, z, .035, .035, 2.3, bronze, 6);
}

function peacock() {
  const p = new Parts();
  for (const s of [-1, 1]) p.turned(s * .09, .18, 0, .026, .032, .36, stone, 5);
  p.oval(0, .44, 0, .2, .24, .39, '#236a70');
  p.oval(0, .64, .23, .105, .32, .11, '#16789a');
  p.oval(0, .95, .25, .115, .11, .14, '#13659a');
  p.oval(0, .94, .39, .057, .044, .086, stone);
  for (let i = -1; i <= 1; i++) p.oval(.045 * i, 1.09, .24, .022, .09, .019, '#217e83', -.2 * i);
  for (let i = -5; i <= 5; i++) {
    const a = i * .20, x = Math.sin(a), y = Math.cos(a);
    p.oval(.43 * x, .43 + .45 * y, -.38, .094, .54, .064, i % 2 ? '#337648' : '#478d5b', -a);
    p.oval(.84 * x, .43 + .86 * y, -.32, .049, .075, .025, '#bcac61', -a);
    p.oval(.84 * x, .43 + .86 * y, -.292, .027, .039, .014, '#23577b', -a);
  }
  return mergeGeos(p.parts);
}

export function createWallensteinGarden(parent: T.Group, collision: Collision) {
  const [ox, oz] = WALLENSTEIN_ORIGIN, root = new T.Group();
  root.position.set(ox, 0, oz); root.name = 'valdstejnska'; parent.add(root);
  const height = (x: number, z: number) => collision.terrain.heightAt(ox + x, oz + z);
  const p = new Parts(), leaves = new Parts(), rnd = mulberry32(203);
  loggia(p, height(80, 10));
  // Štěrková alej mezi podstavci. Krátké navazující plochy kopírují výškové pole.
  const path = new T.PlaneGeometry(90, 4.2, 24, 1).rotateX(-Math.PI / 2);
  const pts = path.attributes.position;
  for (let i = 0; i < pts.count; i++) {
    const x = 130 + pts.getX(i), z = 8 - (x - 130) * .05 + pts.getZ(i);
    pts.setXYZ(i, x, height(x, z) + .075, z);
  }
  path.computeVertexNormals(); p.add(path, '#c7b695', 0, 0, 0);
  for (let i = 0; i < 4; i++) for (const side of [-1, 1]) {
    const x = 131.5 + i * 9.3, z = 7.75 - i * .5 + side * 2.85;
    figure(p, x, height(x, z), z, i + (side + 1));
  }
  // Venušina kašna na hlavní ose, Herkules s kentaurem a Herkules s drakem uprostřed rybníka.
  for (const [x, z, r] of [[103, 9.2, 3], [208.4, -46.7, 2.65], [253.3, -82.3, 2]]) {
    const y = height(x, z);
    p.turned(x, y + .16, z, r, r + .16, .5, stone);
    p.turned(x, y + .42, z, r - .26, r - .26, .05, '#648d85');
    figure(p, x, y + .43, z, 0);
    if (x > 200) {
      // Druhá silueta pod napřaženou rukou: centaur na kašně / drak na ostrůvku.
      p.oval(x + .56, y + 1.85, z, .68, .28, .25, bronze);
      for (const dx of [.18, .87]) for (const dz of [-.14, .14])
        p.oval(x + dx, y + 1.47, z + dz, .09, .38, .09, bronze, -.18);
      p.oval(x + 1.02, y + 2.18, z, .14, .42, .15, bronze, -.22);
      p.oval(x + 1.1, y + 2.62, z, .16, .17, .13, bronze);
    }
  }
  const py = height(253, -82);
  p.box(253, py + .08, -82, 45, .32, 46, stone, .63);
  p.box(253, py + .26, -82, 43.8, .08, 44.8, '#64877d', .63);
  // Umělá jeskyně: tmavý nepravidelný pás přechází do hustých převisů.
  for (let i = 0; i < 38; i++) {
    const x = 98 + i * .78, z = 73 + Math.min(i * .49, 9), h = 4 + rnd() * 2, y = height(x, z);
    p.box(x, y + h / 2, z, 1.25, h, 1.5, '#625f55');
    for (let j = 0; j < 4; j++) {
      const l = .6 + rnd() * 2.2;
      p.turned(x + (rnd() - .5) * .8, y + h - l / 2 - rnd() * 1.7, z - .7 - rnd() * .3, .16 + rnd() * .42, .015, l, j % 2 ? '#817a69' : '#716e62', 6);
    }
  }

  const fixed: Seg[] = [], gates: Seg[] = [];
  // Zjednodušený obrys OSM relace zahrady; palác a jízdárna již vlastní fasády mají.
  // Tři průchody mají stejnou šířku ve vykreslení a v prostorové mřížce.
  const edge = (a: Point, b: Point, wall: boolean, gate = false) => {
    const [x, z] = a, dx = b[0] - x, dz = b[1] - z, len = Math.hypot(dx, dz), angle = -Math.atan2(dz, dx);
    const y = height(x + dx / 2, z + dz / 2);
    (gate ? gates : fixed).push({ ax: ox + x, az: oz + z, bx: ox + b[0], bz: oz + b[1], base: y - 4, top: y + 3, id: -1 });
    if (gate) {
      for (let i = 0; i <= 12; i++) leaves.box(x + dx * i / 12, y + 1.4, z + dz * i / 12, .077, 2.8, .077, iron);
      for (const h of [.35, 2.28]) leaves.box(x + dx / 2, y + h, z + dz / 2, len, .11, .12, iron, angle);
    } else if (wall) {
      p.box(x + dx / 2, y + .97, z + dz / 2, len, 3.3, .52, '#d3bf9e', angle);
      p.box(x + dx / 2, y + 2.67, z + dz / 2, len, .18, .72, stone, angle);
    }
  };
  const border: Point[] = [[74, -19.6], [74, -17.8], [74, -15], [76, 26], [77, 60], [97, 60], [97, 73], [116, 85], [143, 85], [146, 74], [207.2, -8], [208.9, -10.3], [214, -17], [290.5, -72], [293, -73.8], [294, -75], [258, -125], [250, -119], [221, -95], [210, -90], [214, -84], [167, -50], [170, -11], [131, -8], [131, -22]];
  for (let i = 0; i < border.length; i++) edge(border[i], border[(i + 1) % border.length], i >= 6 && i <= 15, [1, 10, 13].includes(i));
  collision.addSegs('valdstejnska-obvod', fixed);
  root.add(p.mesh());
  const bars = leaves.mesh(); bars.name = 'valdstejnska-brany'; root.add(bars);
  const birds = new T.InstancedMesh(peacock(), material, 4), pose = new T.Object3D();
  // Známé meze čtyř okruhů; mimo záběr se nekreslí ani na slabším GPU.
  birds.boundingSphere = new T.Sphere(new T.Vector3(115, height(115, 18) + .8, 18), 22);
  root.add(birds);
  let minute = -1, lastDate: Date | undefined, open: boolean | undefined, phase = 0;
  return (dt: number, hours: number, date: Date, pos: T.Vector3) => {
    const m = Math.floor(hours * 60);
    if (date !== lastDate || minute !== m) {
      lastDate = date; minute = m;
      const next = gardenOpen({ y: date.getFullYear(), m: date.getMonth() + 1, d: date.getDate(), wd: date.getDay() }, hours);
      if (next !== open) {
        open = next; bars.visible = !open;
        if (open) collision.removeTile('valdstejnska-brany'); else collision.addSegs('valdstejnska-brany', gates);
      }
    }
    root.visible = Math.hypot(pos.x - ox - 170, pos.z - oz) < 260;
    if (!root.visible) return;
    phase += dt * .24;
    for (let i = 0; i < 4; i++) {
      const a = phase + i * 1.6, x = 99 + i * 11 + 1.7 * Math.cos(a), z = 16 + i % 2 * 4 + 1.7 * Math.sin(a);
      pose.position.set(x, height(x, z) + .018 * Math.sin(a * 20), z);
      pose.rotation.y = -a; pose.updateMatrix(); birds.setMatrixAt(i, pose.matrix);
    }
    birds.instanceMatrix.needsUpdate = true;
  };
}

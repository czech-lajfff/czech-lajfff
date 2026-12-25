// Výzdoba zhlaví Čechova mostu po proudu v Ultra: kamenná kartuš s bronzovým oválem, dvě trojhlavé hydry s ocasem ležícím
// na římse, voluty a maska pod nimi. Hydry L. Wurzel († 1913). Znak v oválu a hradební korunka se vynechávají.
// Místní osy: x podél mostu, y nahoru od římsy, z od mostu ven; jednotkou je polovina šířky pilíře.
import * as THREE from 'three';
import { KIND, type Mason, type P2, type Stone } from './mason';

type V3 = THREE.Vector3;
const v = (x: number, y: number, z: number): V3 => new THREE.Vector3(x, y, z);
// `KIND.bronze` je lesklý a skoro černý, zdejší bronz je celý pokrytý matnou měděnkou
const bronze = (color: string, metal = 0.1): Stone => ({ color, kind: KIND.paint, metal, rough: 0.72 });
/** v záhybech je bronz tmavší, na hřbetech, hlavách a hrudích je světlá měděnka; ovál je hnědý */
const DARK = bronze('#4c6156'), SCALE = bronze('#668878'), GREEN = bronze('#86ab9b'), MEDAL = bronze('#6b5440', 0.3);

/** hladká trubka proměnného poloměru body dráhy; `flat` ji zploští ve směru, který nejlépe odpovídá svislici */
export function tube(points: [number, number, number, number][], sides: number, sub = 4, flat = 1): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => v(x, y, z)), false, 'centripetal'), n = (points.length - 1) * sub;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], side = v(1, 0, 0), up = v(0, 1, 0), tan = v(0, 0, 1);
  const spots = Array.from({ length: n + 1 }, (_, i) => curve.getPoint(i / n));
  let run = 0;
  for (let i = 0; i <= n; i++) {
    tan.subVectors(spots[Math.min(n, i + 1)], spots[Math.max(0, i - 1)]).normalize();
    // rovnoběžný přenos osy, aby se trubka nekroutila
    if (i === 0) side.set(Math.abs(tan.x) > 0.9 ? 0 : 1, 0, Math.abs(tan.x) > 0.9 ? 1 : 0);
    side.addScaledVector(tan, -side.dot(tan)).normalize(); up.crossVectors(tan, side);
    if (i) run += spots[i].distanceTo(spots[i - 1]);
    const t = i / sub, k = Math.min(points.length - 2, Math.floor(t)), f = t - k, r = points[k][3] + (points[k + 1][3] - points[k][3]) * (f * f * (3 - 2 * f));
    for (let j = 0; j <= sides; j++) {
      const a = j / sides * Math.PI * 2, p = spots[i].clone().addScaledVector(side, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r * flat);
      pos.push(p.x, p.y, p.z); uv.push(a * r, run);
      if (i && j) { const q = i * (sides + 1) + j, o = q - sides - 1; idx.push(o - 1, o, q, o - 1, q, q - 1); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  // šev: první a poslední bod prstence sdílejí normálu
  const nor = g.getAttribute('normal'), a = v(0, 0, 0), b = v(0, 0, 0);
  for (let i = 0; i <= n; i++) {
    const p = i * (sides + 1), q = p + sides;
    a.fromBufferAttribute(nor, p).add(b.fromBufferAttribute(nor, q)).normalize();
    nor.setXYZ(p, a.x, a.y, a.z); nor.setXYZ(q, a.x, a.y, a.z);
  }
  return g;
}

/** `frame` převádí místní osy do os památky, `lip` je poloha líce zhlaví pod římsou v bodě x */
export function hydra(m: Mason, frame: THREE.Matrix4, half: number, stone: Stone, shade: number, lip: (x: number) => number): void {
  const paint = (s: Stone): Stone => ({ ...s, shade });
  const smooth = (g: THREE.BufferGeometry, s: Stone, mat = frame) => {
    const uv = g.getAttribute('uv');
    m.mesh(g, mat, paint(s), true, (i, p) => uv ? [uv.getX(i) * half, uv.getY(i) * half] : [p.x * half, p.y * half]);
  };
  const ball = (x: number, y: number, z: number, rx: number, ry: number, rz: number, s: Stone, seg = 8, mat = frame) =>
    m.mesh(new THREE.SphereGeometry(1, seg, Math.max(5, seg >> 1)).scale(rx, ry, rz).translate(x, y, z), mat, paint(s), true);
  /** deska s obrysem v rovině xy, sražená k líci */
  const slab = (outline: P2[], z0: number, z1: number, s: Stone, bevel = 0.02) => {
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y))), { depth: z1 - z0 - bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1, curveSegments: 4 });
    m.mesh(g.translate(0, 0, z0), frame, s);
  };
  const oval = (rx: number, ry: number, cy: number, n = 28): P2[] => Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2; return [rx * Math.cos(a), cy + ry * Math.sin(a)]; });
  const spiral = (cx: number, cy: number, r: number, side: number, turns: number, n: number, z: number, t: number, start = Math.PI / 2): [number, number, number, number][] =>
    Array.from({ length: n + 1 }, (_, i) => { const a = start + side * i / n * turns * Math.PI * 2, q = r * (1 - 0.86 * i / n); return [cx + q * Math.cos(a), cy + q * Math.sin(a), z, t * (1 - 0.4 * i / n)]; });

  // ---- kartuš ----
  slab([[-0.3, 0], [0.3, 0], [0.27, 0.34], [-0.27, 0.34]], -0.42, 0, stone);
  slab([[-0.24, 0.3], [0.24, 0.3], [0.33, 0.52], [0.34, 0.78], [0.27, 1.02], [0.14, 1.17], [-0.14, 1.17], [-0.27, 1.02], [-0.34, 0.78], [-0.33, 0.52]], -0.34, -0.03, stone, 0.04);
  const rim = oval(0.27, 0.36, 0.74);
  smooth(tube([...rim, rim[0], rim[1]].map(([x, y]) => [x, y, -0.02, 0.045]), 6, 1), stone);
  m.mesh(new THREE.SphereGeometry(1, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(0.24, 0.33, 0.07).translate(0, 0.74, -0.03), frame, paint(MEDAL), true);
  m.fine(() => {
    for (const side of [-1, 1]) {
      smooth(tube(spiral(side * 0.14, 1.11, 0.085, side, 1.5, 16, -0.03, 0.028, -Math.PI / 2), 6, 1), stone);
      smooth(tube(spiral(side * 0.1, 0.3, 0.085, -side, 1.3, 12, 0.02, 0.028), 5, 1), stone);
    }
    // patka oválu místo hradební korunky
    ball(0, 1.2, -0.12, 0.13, 0.06, 0.1, stone, 8);
    ball(0, 0.32, 0.03, 0.05, 0.1, 0.05, stone, 6);
  });

  // ---- hydry: pravá v místních osách, levá zrcadlově ----
  for (const side of [-1, 1]) {
    const mat = frame.clone().multiply(new THREE.Matrix4().makeScale(side, 1, 1).setPosition(0, 0, -0.2)), put = (g: THREE.BufferGeometry, s: Stone) => smooth(g, s, mat);
    // hruď vyklenutá od mostu, za ní smyčka těla a ocas podél římsy k pylonu
    put(tube([[0.53, -0.02, -0.18, 0.13], [0.54, 0.1, -0.13, 0.19], [0.56, 0.26, -0.11, 0.205], [0.58, 0.4, -0.15, 0.17], [0.6, 0.52, -0.19, 0.1]], 14, 3), DARK);
    const tail: [number, number, number, number][] = [[0.58, 0.1, -0.2, 0.13], [0.68, 0.16, -0.3, 0.145], [0.77, 0.36, -0.4, 0.14], [0.82, 0.46, -0.55, 0.135], [0.86, 0.34, -0.72, 0.13], [0.86, 0.14, -0.84, 0.115], [0.85, 0.07, -0.93, 0.09], [0.84, 0.08, -1.0, 0.072], [0.83, 0.065, -1.07, 0.056], [0.82, 0.05, -1.14, 0.042]];
    put(tube(tail, 10, 4), SCALE);
    // tři krky do vějíře, hlavy skloněné od mostu
    for (const [k, lean, high] of [[-1, 0, 1.02], [0, 0.18, 1.08], [1, 0.4, 0.94]] as const) {
      const x = 0.58 + k * 0.075, top = 0.56 + lean, z = -0.2 - (k + 1) * 0.04;
      put(tube([[x, 0.36, z + 0.02, 0.095], [x + lean * 0.3, 0.52, z + 0.06, 0.072], [x + (top - x) * 0.66, 0.72, z + 0.02, 0.058], [top, high - 0.06, z - 0.06, 0.052], [top + lean * 0.03, high + 0.07, z - 0.02, 0.054], [top + lean * 0.1, high + 0.08, z + 0.13, 0.055]], 9, 4), SCALE);
      const hx = top + lean * 0.1, hy = high + 0.075, hz = z + 0.13;
      put(tube([[hx, hy, hz - 0.05, 0.05], [hx, hy + 0.012, hz + 0.02, 0.092], [hx, hy - 0.005, hz + 0.1, 0.085], [hx + 0.01, hy - 0.045, hz + 0.19, 0.05], [hx + 0.01, hy - 0.07, hz + 0.225, 0.012]], 8, 2, 0.62), GREEN);
      m.fine(() => {
        put(tube([[hx, hy - 0.05, hz + 0.01, 0.055], [hx, hy - 0.095, hz + 0.08, 0.05], [hx + 0.005, hy - 0.15, hz + 0.145, 0.012]], 6, 2, 0.5), DARK);
        for (const e of [-1, 1]) {
          ball(hx + e * 0.058, hy + 0.04, hz + 0.07, 0.022, 0.02, 0.028, DARK, 6, mat);
          put(tube([[hx + e * 0.03, hy - 0.05, hz + 0.17, 0.009], [hx + e * 0.03, hy - 0.1, hz + 0.165, 0.001]], 4, 1), GREEN);
        }
        // hřeben na zadní straně krku
        for (let i = 0; i < 9; i++) {
          const t = i / 8, cx = x + (top - x) * t, cy = 0.52 + (high - 0.5) * t, cz = z - 0.02 - 0.09 * t * t, h = 0.03 + 0.016 * Math.sin(t * 3);
          put(new THREE.ConeGeometry(0.02, h * 2, 4).rotateX(-1.9).translate(cx, cy, cz - h * 0.5), GREEN);
        }
      });
    }
    // límec z tykadel pod krky a boule na hrudi
    m.fine(() => {
      for (const [x, y, r] of [[0.46, 0.3, 0.058], [0.65, 0.31, 0.062], [0.47, 0.15, 0.052], [0.64, 0.16, 0.056], [0.55, 0.04, 0.045]] as const) {
        const z = -0.1 + Math.sqrt(Math.max(0.01, 0.2 * 0.2 - (x - 0.555) ** 2)) - 0.02;
        ball(x, y, z, r, r, r, SCALE, 8, mat);
        ball(x, y - 0.005, z + r * 0.92, r * 0.42, r * 0.42, r * 0.35, GREEN, 6, mat);
      }
      for (let i = 0; i < 7; i++) {
        const a = -0.5 + i / 6 * (Math.PI + 1), c = Math.cos(a), s = Math.sin(a);
        put(tube([[0.58 + 0.13 * c, 0.4, -0.16 + 0.13 * s, 0.03], [0.58 + 0.21 * c, 0.42, -0.16 + 0.21 * s, 0.024], [0.58 + 0.26 * c, 0.5, -0.16 + 0.25 * s, 0.004]], 5, 2), DARK);
      }
      // hřeben smyčky a ocasu
      const curve = new THREE.CatmullRomCurve3(tail.map(([x, y, z]) => v(x, y, z)), false, 'centripetal');
      for (let i = 2; i < 30; i++) {
        const t = i / 31, p = curve.getPoint(t), d = curve.getTangent(t), up = v(0.35, 0, 0).addScaledVector(v(0, d.z, -d.y), -1).normalize(), k = t * 9, r = tail[Math.floor(k)][3] * (1 - k % 1) + tail[Math.floor(k) + 1][3] * (k % 1);
        const a = p.clone().addScaledVector(up, r * 0.9).addScaledVector(d, -0.045), b = a.clone().addScaledVector(d, 0.09), c = p.clone().addScaledVector(up, r * 1.34).addScaledVector(d, 0.03);
        for (const [e, f] of [[a, b], [b, a]]) { const g = new THREE.BufferGeometry().setFromPoints([e, f, c]); g.computeVertexNormals(); put(g, GREEN); }
      }
    });
    // blanité křídlo za krkem a ploutev na konci ocasu: žebrovaný vějíř viditelný z obou stran
    const fan = (root: V3, tips: V3[], s: Stone) => {
      const pos: V3[] = [];
      for (let i = 1; i < tips.length; i++) {
        const a = tips[i - 1], b = tips[i], mid = a.clone().add(b).multiplyScalar(0.5).lerp(root, 0.12).add(v(0, 0, -0.025));
        for (const t of [[root, a, mid], [root, mid, b]]) pos.push(t[0], t[1], t[2], t[0].clone(), t[2].clone(), t[1].clone());
      }
      const g = new THREE.BufferGeometry().setFromPoints(pos); g.computeVertexNormals(); put(g, s);
      m.fine(() => { for (const t of tips) put(tube([[root.x, root.y, root.z, 0.016], [t.x, t.y, t.z, 0.006]], 4, 1), GREEN); });
    };
    fan(v(0.7, 0.38, -0.2), [v(0.86, 0.68, -0.2), v(0.98, 0.7, -0.3), v(1.05, 0.62, -0.42), v(1.05, 0.5, -0.52), v(0.97, 0.38, -0.54)], SCALE);
    fan(v(0.62, 0.26, -0.28), [v(0.62, 0.62, -0.4), v(0.66, 0.6, -0.52), v(0.68, 0.48, -0.6)], DARK);
    fan(v(0.82, 0.05, -1.1), [v(0.95, 0.15, -1.22), v(0.94, 0.11, -1.3), v(0.85, 0.05, -1.27), v(0.76, 0.03, -1.3), v(0.7, 0.04, -1.21)], GREEN);
  }

  // ---- voluty a maska na zhlaví ----
  for (const side of [-1, 1]) {
    const z = lip(0.3) + 0.03, x = side * 0.29;
    m.mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.2, 24).rotateX(Math.PI / 2).translate(x, -0.27, z - 0.04), frame, stone);
    m.fine(() => smooth(tube(spiral(x, -0.27, 0.215, -side, 2.4, 40, z + 0.055, 0.034), 6, 1), stone));
  }
  const z = lip(0) + 0.05, y = -0.62;
  ball(0, y, z - 0.02, 0.15, 0.2, 0.12, SCALE, 16);
  m.fine(() => {
    ball(0, y - 0.01, z + 0.1, 0.026, 0.055, 0.045, SCALE, 6);
    ball(0, y - 0.105, z + 0.075, 0.045, 0.036, 0.024, bronze('#171a18'), 8);
    ball(0, y - 0.165, z + 0.055, 0.06, 0.035, 0.035, SCALE, 8);
    for (const e of [-1, 1]) {
      ball(e * 0.06, y + 0.035, z + 0.08, 0.03, 0.018, 0.016, bronze('#1d211e'), 6);
      ball(e * 0.065, y + 0.075, z + 0.078, 0.048, 0.016, 0.028, SCALE, 6);
      ball(e * 0.085, y - 0.04, z + 0.06, 0.04, 0.04, 0.03, SCALE, 6);
    }
    // prameny vlasů a hadi kolem obličeje
    for (let i = 0; i < 17; i++) {
      const a = -0.7 + i / 16 * (Math.PI + 1.4), c = Math.cos(a), s = Math.sin(a), w = i % 2 ? 0.022 : -0.022;
      smooth(tube([[0.115 * c, y + 0.155 * s, z + 0.055, 0.03], [0.165 * c - w * s, y + 0.21 * s + w * c, z + 0.06, 0.034], [0.2 * c + w * s, y + 0.25 * s - w * c, z + 0.03, 0.028], [0.215 * c - 2 * w * s, y + 0.265 * s + 2 * w * c, z - 0.03, 0.014]], 5, 2), i % 3 ? DARK : GREEN);
    }
  });
}

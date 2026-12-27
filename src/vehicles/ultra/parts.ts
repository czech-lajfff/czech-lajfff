// Sběr dílů vozidla Ultra do jedné geometrie. Každý vrchol nese číslo materiálu (`aInfo.x`), vzhled k němu dopočítá
// jediný shader (carMaterials.ts), takže celé auto je jeden draw call a skla druhý.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Patch, Surface } from './meshCutter';

/** materiály vozidel; pořadí odpovídá tabulce v carMaterials.ts */
export const MAT = {
  PAINT: 0, GLOSS: 1, PLASTIC: 2, GAP: 3, UNDER: 4, CHROME: 5, RUBBER: 6, RIM: 7, DISC: 8, HOUSING: 9, HEAD: 10, DRL: 11,
  TAIL: 12, BRAKE: 13, BLINK: 14, REVERSE: 15, PLATE: 16, TRIM_DARK: 17, SEAT: 18, MIRROR: 19, GRILLE: 20, GLASS: 21,
  GLASS_DARK: 22, COVER: 23, FRIT: 24, REFLECTOR: 25, SCREEN: 26, ACCENT: 27, ROOF_SIGN: 28, TRIM_SOFT: 29, GAUGE: 30, LINER: 31,
  LAK_RED: 32, LAK_CREAM: 33, LAK_WHITE: 34, LAK_GREY: 35, LAK_SILVER: 36, LAK_DARK: 37, LAK_BLUE: 38, LAK_WINE: 39, BELLOWS: 40,
  WALL: 41, FLOOR: 42, CABIN_LIGHT: 43, POLE: 44, SEAT_RED: 45, SEAT_BLUE: 46, STEEL: 47, ROOF_GEAR: 48, INSULATOR: 49, WOOD: 50,
  BEACON: 51, BEACON_ON: 52, SIGNAL_LIME: 53, SIGNAL_RED: 54, SIGNAL_GREEN: 55, SHUTTER: 56, DASH: 57, LEATHER: 58, WHEEL_WRAP: 59, BACKLIT: 60, NAV: 61,
  /** spára karoserie v laku; z dálky přejde do barvy laku, GAP zůstává černý */ SEAM: 62,
} as const;
/** příznak v čísle materiálu: díl vnitřku auta, světlo do něj jde jen okny */
export const INNER = 128;
export type MatId = (typeof MAT)[keyof typeof MAT];

type V3 = readonly [number, number, number];
/** svítilna podle `CarSpec.lights` (`head` = 1/2, `tail` = 3/4) a okno podle carDamageShader (1 čelní, 2 zadní, 4/8 boky) */
export interface PartTags { lamp?: 'head' | 'tail'; window?: 'front' | 'rear' | 'side'; uv?: (x: number, y: number, z: number) => readonly [number, number]; /** posun křídla dveří při plném otevření (m, x ven z vozu) */ slide?: V3 }

class Sink {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; mat: number[] = []; lamp: number[] = []; win: number[] = []; idx: number[] = []; slide: number[] = []; slides = false;

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(), n = this.mat.length;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    // materiál, svítilna a okno v jednom atributu s krokem 4 B: bajtové atributy by ANGLE na Macu kopíroval po jednom
    const info = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) { info[i * 4] = this.mat[i]; info[i * 4 + 1] = this.lamp[i]; info[i * 4 + 2] = this.win[i]; }
    g.setAttribute('aInfo', new THREE.BufferAttribute(info, 4));
    if (this.slides) g.setAttribute('aSlide', new THREE.BufferAttribute(new Float32Array(this.slide), 3));
    g.setIndex(new THREE.BufferAttribute(n > 65535 ? new Uint32Array(this.idx) : new Uint16Array(this.idx), 1));
    g.computeBoundingBox(); g.computeBoundingSphere();
    return g;
  }
}

export class Parts {
  readonly solid = new Sink();
  readonly glass = new Sink();
  /** další díly patří dovnitř auta (`INNER`) */ inner = false;
  private wheelSet: Parts | null = null;
  /** volant: samostatná síť, kterou shader otáčí */
  get steer(): Parts { return this.wheelSet ??= new Parts(); }

  private put(sink: Sink, pos: ArrayLike<number>, nor: ArrayLike<number>, uv: ArrayLike<number> | null, idx: ArrayLike<number>, mat: MatId, tags: PartTags, mirror: boolean): void {
    const base = sink.mat.length, n = pos.length / 3, s = mirror ? -1 : 1;
    for (let i = 0; i < n; i++) {
      const x = pos[i * 3] * s, y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      sink.pos.push(x, y, z);
      sink.nor.push(nor[i * 3] * s, nor[i * 3 + 1], nor[i * 3 + 2]);
      const t = tags.uv?.(pos[i * 3], y, z);
      sink.uv.push(t ? t[0] : uv ? uv[i * 2] : 0, t ? t[1] : uv ? uv[i * 2 + 1] : 0);
      sink.mat.push(this.inner ? mat + INNER : mat);
      sink.lamp.push(tags.lamp ? (tags.lamp === 'head' ? 1 : 3) + (x > 0 ? 1 : 0) : 0);
      sink.win.push(tags.window === 'front' ? 1 : tags.window === 'rear' ? 2 : tags.window ? (x > 0 ? 8 : 4) : 0);
    }
    const d = tags.slide;
    if (d) sink.slides = true;
    for (let i = 0; i < n; i++) sink.slide.push(d ? d[0] * s : 0, d ? d[1] : 0, d ? d[2] : 0);
    for (let i = 0; i < idx.length; i += 3) sink.idx.push(base + idx[i], base + idx[i + (mirror ? 2 : 1)], base + idx[i + (mirror ? 1 : 2)]);
  }

  /** část rozřezaného povrchu na obou bocích, nebo jen na jednom (`side` 1 = +x) */
  patch(s: Surface, patch: Patch, mat: MatId, tags: PartTags = {}, glass = false, side: -1 | 0 | 1 = 0): void {
    if (!patch.length) return;
    const map = new Map<number, number>(), pos: number[] = [], nor: number[] = [];
    const idx = patch.map((v) => {
      let k = map.get(v);
      if (k === undefined) {
        k = pos.length / 3; map.set(v, k);
        pos.push(s.pos[v * 3], s.pos[v * 3 + 1], s.pos[v * 3 + 2]); nor.push(s.nor[v * 3], s.nor[v * 3 + 1], s.nor[v * 3 + 2]);
      }
      return k;
    });
    for (const m of [false, true]) if (!side || m === side < 0) this.put(glass ? this.glass : this.solid, pos, nor, null, idx, mat, tags, m);
  }

  /** přidá díly `other` otočené kolem svislé osy v (±x, z): zadní hrana jde na obou bocích ven o úhel `a` */
  swing(other: Parts, x: number, z: number, a: number): void {
    const c = Math.cos(a), sn = Math.sin(a);
    for (const k of ['solid', 'glass'] as const) {
      const from = other[k], to = this[k], base = to.mat.length;
      for (let i = 0; i < from.mat.length; i++) {
        const o = i * 3, s = from.pos[o] < 0 ? -1 : 1, dx = from.pos[o] * s - x, dz = from.pos[o + 2] - z, nx = from.nor[o] * s, nz = from.nor[o + 2];
        to.pos.push(s * (x + dx * c - dz * sn), from.pos[o + 1], z + dx * sn + dz * c);
        to.nor.push(s * (nx * c - nz * sn), from.nor[o + 1], nx * sn + nz * c);
      }
      for (const f of ['uv', 'mat', 'lamp', 'win', 'slide'] as const) for (const v of from[f]) to[f].push(v);
      for (const i of from.idx) to.idx.push(base + i);
    }
  }

  /** hotová geometrie; `both` ji zrcadlí i na druhý bok */
  add(g: THREE.BufferGeometry, mat: MatId, tags: PartTags = {}, both = false, glass = false): this {
    const p = g.getAttribute('position'), n = p.count;
    const idx = g.index ? g.index.array : Array.from({ length: n }, (_, i) => i);
    for (const m of both ? [false, true] : [false]) {
      this.put(glass ? this.glass : this.solid, p.array, g.getAttribute('normal').array, g.getAttribute('uv')?.array ?? null, idx, mat, tags, m);
    }
    g.dispose();
    return this;
  }

  /** zaoblený kvádr se středem v `c` */
  box(size: V3, c: V3, mat: MatId, opts: { r?: number; rot?: V3; both?: boolean; seg?: number; glass?: boolean } & PartTags = {}): this {
    const r = Math.min(opts.r ?? 0.02, Math.min(...size) * 0.49), seg = opts.seg ?? 2;
    const g = seg ? new RoundedBoxGeometry(size[0], size[1], size[2], seg, r) : new THREE.BoxGeometry(...size);
    if (opts.rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...opts.rot)));
    g.translate(...c);
    return this.add(g, mat, opts, opts.both, opts.glass);
  }

  /** zaoblený kvádr s obecnou maticí */
  boxAt(size: V3, m: THREE.Matrix4, mat: MatId, r: number): this {
    return this.add(new RoundedBoxGeometry(size[0], size[1], size[2], 3, Math.min(r, Math.min(...size) * 0.49)).applyMatrix4(m), mat);
  }

  /** trubka podél lomené čáry */
  tube(points: readonly V3[], r: number, mat: MatId, opts: { both?: boolean; sides?: number; steps?: number; /** uzavře konce: do otevřené trubky je zblízka vidět a její rub patří k vnitřku vozu */ caps?: boolean } = {}): this {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'centripetal');
    if (opts.caps) for (const end of [0, 1]) {
      const g = new THREE.CircleGeometry(r, opts.sides ?? 6), out = curve.getTangentAt(end).multiplyScalar(end ? 1 : -1);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), out));
      const at = curve.getPointAt(end); g.translate(at.x, at.y, at.z);
      this.add(g, mat, {}, opts.both);
    }
    return this.add(new THREE.TubeGeometry(curve, opts.steps ?? points.length * 3, r, opts.sides ?? 6), mat, {}, opts.both);
  }
}

/** kolo: pneumatika s drážkami, ráfek s paprsky, brzdový kotouč; osa x, vnější strana +x, střed v počátku */
export interface WheelStyle { spokes: number; width: number; twin: number; cover?: boolean }

export function wheelParts(parts: Parts, r: number, w: number, style: WheelStyle, seg: number): void {
  const rim = r * (style.cover ? 0.66 : 0.72), h = w / 2;
  const lathe = (pts: readonly (readonly [number, number])[], mat: MatId) => {
    // profil (napříč, poloměr) → rotační plocha kolem osy x
    const g = new THREE.LatheGeometry(pts.map(([x, q]) => new THREE.Vector2(q, x)), seg);
    g.rotateZ(-Math.PI / 2);
    parts.add(g, mat);
  };
  const tread: [number, number][] = [];
  if (seg > 20) for (const x of [-0.45, 0, 0.45]) {
    const c = x * h;
    tread.push([c - 0.008, r], [c - 0.006, r - 0.008], [c + 0.006, r - 0.008], [c + 0.008, r]);
  }
  lathe([[-h + 0.012, rim], [-h - 0.002, rim + (r - rim) * 0.35], [-h + 0.002, rim + (r - rim) * 0.7], [-h + 0.018, r - 0.012], [-h + 0.036, r - 0.001], ...tread,
    [h - 0.036, r - 0.001], [h - 0.018, r - 0.012], [h - 0.002, rim + (r - rim) * 0.7], [h + 0.002, rim + (r - rim) * 0.35], [h - 0.01, rim]], MAT.RUBBER);
  // obruč: lesklý okraj a tmavý vnitřek
  lathe([[h - 0.004, rim + 0.004], [h - 0.001, rim - 0.004], [h - 0.012, rim - 0.014], [h - 0.05, rim - 0.022]], MAT.RIM);
  lathe([[h - 0.05, rim - 0.022], [-h + 0.02, rim - 0.024], [-h + 0.02, 0.01]], MAT.UNDER);
  if (style.cover) {
    lathe([[h - 0.02, rim - 0.012], [h - 0.004, rim - 0.05], [h - 0.012, rim * 0.6], [h - 0.004, 0.09], [h + 0.002, 0.05], [h + 0.003, 0.0001]], MAT.RIM);
    for (let i = 0; i < 9; i++) {
      const a = i * Math.PI * 2 / 9, q = rim * 0.76;
      parts.box([0.006, 0.05, 0.03], [h - 0.004, Math.cos(a) * q, Math.sin(a) * q], MAT.UNDER, { rot: [a, 0, 0], seg: seg > 20 ? 1 : 0, r: 0.003 });
    }
    return;
  }
  const disc = new THREE.CylinderGeometry(rim * 0.72, rim * 0.72, 0.022, seg); disc.rotateZ(Math.PI / 2); disc.translate(h - 0.095, 0, 0);
  parts.add(disc, MAT.DISC);
  parts.box([0.07, 0.17, 0.09], [h - 0.09, 0.02, -rim * 0.56], MAT.PLASTIC, { seg: seg > 20 ? 2 : 0, rot: [0.1, 0, 0] });
  // paprsky: zúžený nosník se zkosenými boky, k náboji zapuštěný
  const pos: number[] = [], st = seg > 20 ? [0.045, 0.1, rim * 0.62, rim - 0.014] : [0.045, rim - 0.014];
  const quad = (a: V3, b: V3, c: V3, d: V3) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let i = 0; i < style.spokes; i++) for (const t of style.twin ? [-style.twin, style.twin] : [0]) {
    const a0 = i * Math.PI * 2 / style.spokes;
    const ring = (q: number): V3[] => {
      const k = (q - 0.045) / (rim - 0.059), a = a0 + t * (0.55 + 0.45 * k);
      const wd = style.width * (1.15 - 0.3 * k), x = h - 0.034 + 0.024 * Math.sin(k * Math.PI * 0.5);
      const at = (o: number, xx: number): V3 => [xx, Math.cos(a) * q - Math.sin(a) * o, Math.sin(a) * q + Math.cos(a) * o];
      return [at(-wd, x - 0.034), at(-wd * 0.78, x - 0.004), at(-wd * 0.55, x), at(wd * 0.55, x), at(wd * 0.78, x - 0.004), at(wd, x - 0.034)];
    };
    const rings = st.map(ring);
    for (let s = 1; s < rings.length; s++) for (let k = 0; k < 5; k++) quad(rings[s - 1][k], rings[s - 1][k + 1], rings[s][k + 1], rings[s][k]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  // trojúhelníky mají mířit ven (+x)
  const nor = g.getAttribute('normal');
  let out = 0;
  for (let i = 0; i < nor.count; i++) out += nor.getX(i);
  if (out < 0) {
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i += 3) for (let k = 0; k < 3; k++) { const b = p.getComponent(i + 1, k); p.setComponent(i + 1, k, p.getComponent(i + 2, k)); p.setComponent(i + 2, k, b); }
    g.computeVertexNormals();
  }
  parts.add(g, MAT.RIM);
  const cap = new THREE.CylinderGeometry(0.03, 0.034, 0.012, Math.max(8, seg >> 1)); cap.rotateZ(-Math.PI / 2); cap.translate(h - 0.028, 0, 0);
  parts.add(cap, MAT.GLOSS);
  const hub = new THREE.CylinderGeometry(0.068, 0.08, 0.03, Math.max(8, seg >> 1)); hub.rotateZ(-Math.PI / 2); hub.translate(h - 0.05, 0, 0);
  parts.add(hub, MAT.RIM);
  if (seg > 20) for (let i = 0; i < 5; i++) {
    const a = (i + 0.5) * Math.PI * 2 / 5, b = new THREE.CylinderGeometry(0.008, 0.008, 0.01, 6);
    b.rotateZ(-Math.PI / 2); b.translate(h - 0.032, Math.cos(a) * 0.052, Math.sin(a) * 0.052);
    parts.add(b, MAT.CHROME);
  }
}

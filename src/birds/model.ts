// Vlastní modely sokola, rorýse a poštolky (#1806): jedna kostrová síť s barvami vrcholů (1 draw call), kosti pro
// hlavu, ocas, tři části každého křídla a nohy; složená křídla jsou morf, který je přiloží k bokům. Model hledí do +z, nahoru +y, levé křídlo je v +x. Rozměry v metrech.
import * as THREE from 'three';
import { BIRDS, type BirdId } from './species';

/** nízká, střední, vysoká, Ultra */
export type BirdDetail = 0 | 1 | 2 | 3;

export interface BirdPose {
  /** fáze mávnutí (rad) a jeho rozkmit 0–1 */ phase: number; flap: number;
  /** 0 = rozevřená křídla, 1 = přitažená k tělu do kapky (střemhlav) */ fold: number;
  /** 0 = za letu, 1 = sedí vzpřímeně se složenými křídly */ sit?: number;
  /** roztažení ocasu 0–1 */ tail: number;
  /** vysunutí nohou 0–1 (přistání, sed) */ legs: number;
}

export interface BirdModel { group: THREE.Group; mesh: THREE.SkinnedMesh; pose(p: BirdPose): void; dispose(): void;
  /** výška středu sedícího ptáka nad podložkou (m) */ stand: number }

/** náklon trupu sedícího ptáka od vodorovné (°) */
const UPRIGHT = 45;
/** o kolik se vsedě protáhnou běháky: kratší dělají z ptáka tučňáka */
const SIT_LEG = 1.35;
const BONE = { body: 0, head: 1, tail: 2, armL: 3, foreL: 4, handL: 5, armR: 6, foreR: 7, handR: 8, legL: 9, legR: 10 } as const;

interface Look {
  back: number; belly: number; head: number; throat: number; marks: number; bill: number; cere: number; feet: number;
  wingTop: number; wingTip: number; wingUnder: number; tail: number; tailBar: number;
  /** tělo: poloměr na výšku a na šířku jako díl délky */ deep: number; wide: number;
  /** ocas: délka jako díl délky ptáka, vidlička (0 = zaoblený) */ tailLen: number; fork: number;
  /** díly polorozpětí: paže, předloktí, ruka */ parts: [number, number, number];
  /** hloubka křídla v rameni, lokti, zápěstí a na špičce (díl polorozpětí), posun špičky dozadu */ chord: [number, number, number, number]; rake: number;
}

const LOOKS: Readonly<Record<BirdId, Look>> = {
  peregrine: { back: 0x454f5e, belly: 0xe9e2d2, head: 0x20232a, throat: 0xf1ece0, marks: 0x45413f, bill: 0x33363c, cere: 0xe3b62a, feet: 0xe0b02b,
    wingTop: 0x434d5d, wingTip: 0x272b33, wingUnder: 0xe6e1d5, tail: 0x55606f, tailBar: 0x2a2e36, deep: 0.13, wide: 0.12, tailLen: 0.3, fork: 0,
    parts: [0.22, 0.3, 0.48], chord: [0.3, 0.3, 0.25, 0.03], rake: 0.2 },
  swift: { back: 0x3b332d, belly: 0x342d28, head: 0x342d28, throat: 0x6e655b, marks: 0x26211d, bill: 0x161413, cere: 0x161413, feet: 0x3b302b,
    wingTop: 0x352e28, wingTip: 0x282320, wingUnder: 0x4d433b, tail: 0x332c27, tailBar: 0x332c27, deep: 0.13, wide: 0.13, tailLen: 0.27, fork: 0.25,
    parts: [0.1, 0.16, 0.74], chord: [0.24, 0.27, 0.25, 0.015], rake: 0.36 },
  kestrel: { back: 0x955532, belly: 0xd9b586, head: 0x78818c, throat: 0xe8d3ad, marks: 0x2e241f, bill: 0x3a3d42, cere: 0xe0b02b, feet: 0xdfaa2c,
    wingTop: 0x8e5335, wingTip: 0x3a2f2d, wingUnder: 0xe4d0b0, tail: 0x848c94, tailBar: 0x1d1c1e, deep: 0.12, wide: 0.11, tailLen: 0.4, fork: 0,
    parts: [0.23, 0.31, 0.46], chord: [0.3, 0.31, 0.27, 0.06], rake: 0.14 },
};

type P = readonly [number, number, number];

/** sběrač trojúhelníků s barvou a kostí */
class Builder {
  private pos: number[] = []; private folded: number[] = []; private stooped: number[] = []; private col: number[] = []; private bone: number[] = []; private second: number[] = [];
  /** kam se vrchol přesune po složení křídel; mimo křídla zůstává */
  fold: (p: P) => P = (p) => p;
  /** kam se vrchol přesune ve střemhlavém letu */
  stoop: (p: P) => P = (p) => p;
  /** druhá kost vrcholu v kloubu (napůl), jinak stejná; bez ní by se díly křídla při ohnutí rozestoupily */
  share: (p: P, bone: number) => number = (_p, bone) => bone;
  private c = new THREE.Color();
  /** první kost vrcholu; jinak kost dílu */
  own: (p: P, bone: number) => number = (_p, bone) => bone;
  /** zesílení barvy: spodek křídel je ve stínu, bez něj by světlé peří vypadalo tmavě */
  boost = 1;
  tri(a: P, b: P, c: P, colour: number | ((x: number, y: number, z: number) => number), bone: number): void {
    const flat = typeof colour === 'number' ? colour : colour((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3);
    this.c.set(flat).multiplyScalar(this.boost);
    for (const v of [a, b, c]) { this.pos.push(...v); this.folded.push(...this.fold(v)); this.stooped.push(...this.stoop(v)); this.col.push(this.c.r, this.c.g, this.c.b); this.bone.push(this.own(v, bone)); this.second.push(this.share(v, bone)); }
  }
  quad(a: P, b: P, c: P, d: P, colour: number | ((x: number, y: number, z: number) => number), bone: number): void {
    this.tri(a, b, c, colour, bone); this.tri(a, c, d, colour, bone);
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(), n = this.bone.length;
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    const index = new Uint16Array(n * 4), weight = new Float32Array(n * 4);
    this.bone.forEach((b, i) => { index[i * 4] = b; index[i * 4 + 1] = this.second[i]; weight[i * 4] = weight[i * 4 + 1] = 0.5; });
    g.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
    g.computeVertexNormals();
    const shapes = [this.stooped, this.folded].map((points) => {
      const shape = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
      shape.computeVertexNormals();
      return shape;
    });
    g.morphAttributes.position = shapes.map((shape) => shape.getAttribute('position') as THREE.BufferAttribute);
    g.morphAttributes.normal = shapes.map((shape) => shape.getAttribute('normal') as THREE.BufferAttribute);
    return g;
  }
}

/** protáhlé tělo z kruhových řezů [z, střed y, poloměr x, poloměr y] */
function loft(b: Builder, rings: readonly (readonly [number, number, number, number])[], sides: number, colour: (x: number, y: number, z: number) => number, bone: number): void {
  const at = (r: readonly [number, number, number, number], k: number): P => {
    const a = (k / sides) * Math.PI * 2;
    return [Math.sin(a) * r[2], r[1] + Math.cos(a) * r[3], r[0]];
  };
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < sides; k++) b.quad(at(rings[i], k), at(rings[i + 1], k), at(rings[i + 1], k + 1), at(rings[i], k + 1), colour, bone);
}

/** plynulejší řezy: mezi zadané vloží další (Catmullův–Romův splajn) */
function smooth(rings: readonly (readonly [number, number, number, number])[], steps: number): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  for (let i = 0; i < rings.length - 1; i++) for (let s = 0; s < steps; s++) {
    const u = s / steps, p = [rings[Math.max(0, i - 1)], rings[i], rings[i + 1], rings[Math.min(rings.length - 1, i + 2)]];
    out.push([0, 1, 2, 3].map((k) => {
      const [a, b, c, d] = p.map((r) => r[k]);
      const v = 0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u * u * u);
      return k > 1 ? Math.max(0, v) : v;
    }) as [number, number, number, number]);
  }
  out.push([...rings[rings.length - 1]] as [number, number, number, number]);
  return out;
}

/** pravidelně nepravidelný vzor (pruhy, skvrny) */
const speckle = (x: number, y: number, z: number, step: number): boolean => {
  const n = Math.sin(Math.round(x / step) * 127.1 + Math.round(y / step) * 269.5 + Math.round(z / step) * 74.7) * 43758.5453;
  return n - Math.floor(n) < 0.2;
};

export function createBirdModel(id: BirdId, detail: BirdDetail): BirdModel {
  const spec = BIRDS[id], look = LOOKS[id], L = spec.length, half = spec.span / 2;
  const b = new Builder(), sides = [6, 20, 22, 24][detail], steps = [1, 4, 4, 5][detail];
  const rx = L * look.wide * 0.5 * 1.1, ry = L * look.deep * 0.5 * 1.15;
  const freckle = (under: number): number => new THREE.Color(under).lerp(new THREE.Color(look.marks), 0.65).getHex();
  const bodyColour = (x: number, y: number, z: number): number => {
    if (y > ry * 0.15) return id === 'kestrel' && detail > 0 && speckle(x, y, z, L * 0.006) ? freckle(look.back) : look.back;
    if (z > L * (id === 'swift' ? 0.21 : 0.14)) return look.throat;
    return id !== 'swift' && detail > 0 && speckle(x, y, z, L * 0.006) ? freckle(look.belly) : look.belly;
  };
  // tělo od kořene ocasu po krk, hlava zvlášť na své kosti
  loft(b, smooth([[-L * 0.26, ry * 0.1, 0, 0], [-L * 0.2, ry * 0.05, rx * 0.42, ry * 0.4], [-L * 0.08, -ry * 0.04, rx * 0.82, ry * 0.82],
    [L * 0.06, -ry * 0.08, rx, ry], [L * 0.17, 0, rx * 0.86, ry * 0.88], [L * 0.22, ry * 0.1, rx * 0.72, ry * 0.74]], steps), sides, bodyColour, BONE.body);
  const hz = L * 0.3, hr = id === 'swift' ? rx * 0.72 : rx * 0.64, hy = ry * 0.26;
  const headColour = (x: number, y: number, z: number): number => {
    if (id === 'peregrine') return y > hy - hr * 0.15 || (Math.abs(x) > hr * 0.45 && z > hz - hr * 0.1 && z < hz + hr * 0.6 && y > hy - hr * 0.85) ? look.head : look.throat;
    if (id === 'kestrel') return y < hy - hr * 0.3 || (Math.abs(x) > hr * 0.6 && y < hy && z > hz) ? (y > hy - hr * 0.75 && z > hz + hr * 0.1 ? look.marks : look.throat) : look.head;
    return y < hy - hr * 0.45 && z > hz ? look.throat : look.head;
  };
  // krk spojí trup s hlavou a váhy přecházejí trup → půl na půl → hlava, ať vsedě nevyčnívá cíp
  b.share = (p) => (p[2] > L * 0.232 ? BONE.head : BONE.body);
  b.own = (p) => (p[2] > L * 0.262 ? BONE.head : BONE.body);
  loft(b, smooth([[L * 0.22, ry * 0.1, rx * 0.72, ry * 0.74], [L * 0.25, hy * 0.75, hr * 1.04, hr * 1.1], [hz - hr * 0.3, hy, hr * 0.97, hr * 0.98]], steps), sides,
    (x, y, z) => (z > L * 0.245 ? headColour(x, y, z) : bodyColour(x, y, z)), BONE.body);
  b.share = (_p, own) => own;
  b.own = (_p, bone) => bone;
  loft(b, smooth([[hz - hr * 0.5, hy, hr * 0.96, hr * 0.98], [hz + hr * 0.2, hy + hr * 0.04, hr, hr * 0.95],
    [hz + hr * 0.85, hy - hr * 0.02, hr * 0.62, hr * 0.6], [hz + hr * 1.12, hy - hr * 0.08, 0, 0]], steps), sides, headColour, BONE.head);
  // zobák s ozobím a oči
  const bz = hz + hr * 1.02, bl = hr * (id === 'swift' ? 0.3 : 0.7), bw = hr * 0.26;
  b.tri([-bw, hy, bz], [0, hy + bw, bz], [0, hy - bl * 0.55, bz + bl], look.bill, BONE.head);
  b.tri([0, hy + bw, bz], [bw, hy, bz], [0, hy - bl * 0.55, bz + bl], look.bill, BONE.head);
  b.tri([bw, hy, bz], [-bw, hy, bz], [0, hy - bl * 0.55, bz + bl], look.bill, BONE.head);
  b.quad([-bw * 1.05, hy, bz - bw * 0.3], [0, hy + bw * 1.15, bz - bw * 0.3], [bw * 1.05, hy, bz - bw * 0.3], [0, hy + bw * 0.7, bz + bw * 0.4], look.cere, BONE.head);
  for (const s of [-1, 1]) {
    const eye = (r: number, out: number, colour: number) => {
      const x = s * (hr * 0.9 + out), y = hy + hr * 0.16, z = hz + hr * 0.42;
      for (let k = 0; k < sides; k++) {
        const a = (k / sides) * Math.PI * 2, c = ((k + 1) / sides) * Math.PI * 2;
        const p: P = [x, y + Math.cos(a) * r, z + Math.sin(a) * r * s], q: P = [x, y + Math.cos(c) * r, z + Math.sin(c) * r * s];
        b.tri([x + s * r * 0.35, y, z], p, q, colour, BONE.head);
      }
    };
    if (detail > 0 && id !== 'swift') eye(hr * 0.24, 0, look.cere);
    eye(hr * 0.17, hr * 0.03, 0x0d0b0a);
  }

  // křídla: paže, předloktí a ruka; svršek a spodek zvlášť, aby měly vlastní barvu
  const root = rx * 0.55, lens = look.parts.map((p) => p * (half - root)), joints = [root, root + lens[0], root + lens[0] + lens[1], half];
  const front = [L * 0.14, L * 0.17, L * 0.18, L * 0.18 - look.rake * half];
  const rows = [1, 6, 6, 7][detail];
  // pruhy na spodku křídla jsou jemnější než skvrny na těle
  const mix = (a: number, c: number, k: number): number => new THREE.Color(a).lerp(new THREE.Color(c), k).getHex();
  const barred = mix(look.wingUnder, look.marks, 0.4);
  const underColour = (strip: number, t: number): number => (id === 'swift' ? (t > 0.8 ? mix(look.wingUnder, look.throat, 0.35) : look.wingUnder)
    : detail > 0 && strip % 2 ? barred : look.wingUnder);
  // tmavnutí ke špičce po řadách per, rorýs má zadní okraj o stupeň světlejší kvůli noční obloze
  const topColour = (x: number, t: number, seg: number): number => {
    const tone = mix(look.wingTop, look.wingTip, THREE.MathUtils.smoothstep(x / half, 0.35, 0.85));
    if (id === 'swift') return t > 0.8 ? mix(tone, look.throat, 0.2) : tone;
    if (id === 'kestrel' && detail > 0 && seg < 2 && t > 0.2 && speckle(x, 0, t * half * 0.3, L * 0.02)) return mix(tone, look.marks, 0.7);
    return t > 0.75 ? mix(tone, look.wingTip, 0.35) : tone;
  };
  // složené křídlo: náběžná hrana dole vpředu, letky nahoře dozadu, špičky se sbíhají nad ocasem
  const wingEnd = -L * 0.2 - L * look.tailLen * 0.55, shoulder = front[0];
  const folded = (s: number) => (p: P): P => {
    const reach = Math.abs(p[0]), seg = reach < joints[1] ? 0 : reach < joints[2] ? 1 : 2;
    const u = THREE.MathUtils.clamp((reach - root) / (half - root), 0, 1), t = THREE.MathUtils.clamp((reach - joints[seg]) / (joints[seg + 1] - joints[seg]), 0, 1);
    const lead = front[seg] + (front[seg + 1] - front[seg]) * t, depth = (look.chord[seg] + (look.chord[seg + 1] - look.chord[seg]) * t) * half;
    const v = THREE.MathUtils.clamp((lead - p[2]) / Math.max(depth, 1e-4), 0, 1.3);
    const z = shoulder - u ** 0.85 * (shoulder - wingEnd) - v * L * 0.1 * (1 - u);
    // křídlo se ovine kolem těla: náběžná hrana pod bokem, letky až na hřbet
    const body = Math.sqrt(Math.max(0.04, 1 - ((z - L * 0.03) / (L * 0.29)) ** 2));
    const around = (-20 + 100 * Math.min(1, v)) * (Math.PI / 180);
    // svršek leží vně, spodek pod ním
    const out = body * 1.14 + Math.sign(p[1] - ry * 0.35) * 0.04;
    // špičky se za tělem zvedají, ať vsedě neprojdou podložkou
    const meet = 1 - 0.85 * THREE.MathUtils.smoothstep(u, 0.7, 1);
    return [s * (rx * out * Math.cos(around) * meet + Math.sign(p[1] - ry * 0.35) * L * 0.003), ry * out * Math.sin(around) + Math.max(0, -L * 0.2 - z) * 0.9, z];
  };
  // střemhlav: ramena u těla, křídla tvoří kapku a špičky se sbíhají u ocasu
  const dive = (s: number) => (p: P): P => {
    const reach = Math.abs(p[0]), seg = reach < joints[1] ? 0 : reach < joints[2] ? 1 : 2;
    const u = THREE.MathUtils.clamp((reach - root) / (half - root), 0, 1), t = THREE.MathUtils.clamp((reach - joints[seg]) / (joints[seg + 1] - joints[seg]), 0, 1);
    const lead = front[seg] + (front[seg + 1] - front[seg]) * t, depth = (look.chord[seg] + (look.chord[seg + 1] - look.chord[seg]) * t) * half;
    const v = THREE.MathUtils.clamp((lead - p[2]) / Math.max(depth, 1e-4), 0, 1.3);
    const z = shoulder - u ** 0.9 * (shoulder - wingEnd) - v * L * 0.12 * (1 - u);
    // náběžná hrana obkresluje trup, zadní se do něj noří: mezi křídly a tělem není vidět obloha
    const body = Math.sqrt(Math.max(0.03, 1 - ((z - L * 0.03) / (L * 0.29)) ** 2));
    return [s * rx * body * (1.16 - 0.6 * Math.min(1, v)), p[1] - v * ry * 0.1, z];
  };
  for (const s of [1, -1] as const) for (let seg = 0; seg < 3; seg++) {
    b.fold = folded(s); b.stoop = dive(s);
    const arm = s > 0 ? BONE.armL : BONE.armR, bone = arm + seg;
    b.share = (p, own) => {
      const reach = Math.abs(p[0]), at = (j: number) => Math.abs(reach - joints[j]) < 1e-6;
      if (seg === 0 && at(0)) return BONE.body;
      if (seg < 2 && at(seg + 1)) return own + 1;
      return seg > 0 && at(seg) ? own - 1 : own;
    };
    const edge = (u: number) => {
      // náběžná hrana ruky je kosovitě prohnutá
      const bulge = seg === 2 ? Math.sin(u * Math.PI) * half * look.rake * 0.35 : 0;
      const x = joints[seg] + (joints[seg + 1] - joints[seg]) * u, z = front[seg] + (front[seg + 1] - front[seg]) * u + bulge;
      const depth = (look.chord[seg] + (look.chord[seg + 1] - look.chord[seg]) * u) * half * (seg === 2 ? Math.sqrt(Math.max(0.06, 1 - u ** 3 * 0.85)) : 1);
      return [x, z, depth] as const;
    };
    for (let i = 0; i < rows; i++) {
      const [x0, z0, c0] = edge(i / rows), [x1, z1, c1] = edge((i + 1) / rows);
      // zubatý zadní okraj; v kloubech bez zubu, aby na sebe díly navazovaly
      const tooth = (j: number) => (detail > 0 && seg < 2 && j > 0 && j < rows ? (j % 2 ? 0.96 : 1.04) : 1);
      const flipped = (up: boolean) => (s > 0) === up;
      const point = (up: boolean, x: number, z: number, c: number, t: number): P => {
        const camber = up ? half * 0.012 : half * 0.004, lift = (up ? 1 : -1) * half * 0.005;
        const bow = t <= 0.45 ? camber * (t / 0.45) : camber * (1 - 1.3 * ((t - 0.45) / 0.55));
        return [s * x, ry * 0.35 + lift + bow, z - c * t];
      };
      const face = (up: boolean, p: P, q: P, r: P, w: P, colour: number) => {
        b.boost = up || id === 'swift' ? 1 : 2;
        if (flipped(up)) b.quad(p, q, r, w, colour, bone); else b.quad(w, r, q, p, colour, bone);
        b.boost = 1;
      };
      for (const up of [true, false]) {
        const strips = detail === 0 ? [0, 0.45, 1] : [0, 0.15, 0.3, 0.45, 0.56, 0.67, 0.78, 0.89, 1];
        for (let k = 0; k < strips.length - 1; k++) {
          const t0 = strips[k], t1 = strips[k + 1];
          const a0 = point(up, x0, z0, c0 * tooth(i), t0), a1 = point(up, x1, z1, c1 * tooth(i + 1), t0);
          const b1 = point(up, x1, z1, c1 * tooth(i + 1), t1), b0 = point(up, x0, z0, c0 * tooth(i), t0 === t1 ? t0 : t1);
          face(up, a0, a1, b1, b0, up ? topColour((x0 + x1) / 2, t0, seg) : underColour(k, t0));
        }
      }
      // náběžná a odtoková hrana mají tloušťku, z boku a zezadu se nerozpadnou
      for (const t of [0, 1]) {
        const k0 = c0 * tooth(i), k1 = c1 * tooth(i + 1);
        face(t === 0, point(false, x0, z0, k0, t), point(false, x1, z1, k1, t), point(true, x1, z1, k1, t), point(true, x0, z0, k0, t), topColour((x0 + x1) / 2, t, seg));
        face(t !== 0, point(false, x0, z0, k0, t), point(false, x1, z1, k1, t), point(true, x1, z1, k1, t), point(true, x0, z0, k0, t), topColour((x0 + x1) / 2, t, seg));
      }
    }
    // Ultra a vysoká: jednotlivé ruční letky přes zadní okraj ruky
    if (seg === 2 && detail > 0) {
      const count = detail === 3 ? 9 : 8;
      for (let k = 0; k < count; k++) {
        const u = k / count, [x, z, c] = edge(u), [xe, ze] = edge(Math.min(1, u + 0.34));
        const tipZ = ze - c * (0.55 - u * 0.3), y = ry * 0.35 - half * 0.006 - k * half * 0.0006, w = c * 0.2;
        const p: P = [s * x, y, z - c * 0.55], q: P = [s * x, y, z - c * 0.55 - w], r: P = [s * Math.min(half, xe), y, tipZ];
        if (s > 0) { b.tri(p, r, q, look.wingTip, bone); b.tri(p, q, r, look.wingTip, bone); } else { b.tri(p, q, r, look.wingTip, bone); b.tri(p, r, q, look.wingTip, bone); }
      }
    }
  }

  b.fold = (p) => p;
  b.stoop = (p) => p;
  b.share = (_p, own) => own;
  // ocas: vějíř per, barva s koncovým pruhem
  const tz = -L * 0.2, tl = L * look.tailLen, feathers = [3, 10, 11, 12][detail];
  for (let k = 0; k < feathers; k++) {
    const u0 = (k / feathers) * 2 - 1, u1 = ((k + 1) / feathers) * 2 - 1;
    const len = (u: number) => tl * (1 - 0.16 * u * u + look.fork * (Math.abs(u) - 0.6));
    const at = (u: number, t: number, y: number): P => [u * rx * (0.42 + 0.62 * t), ry * 0.12 + y - Math.abs(u) * ry * 0.04, tz - len(u) * t];
    for (const [t0, t1, colour] of [[0, 0.74, look.tail], [0.74, 0.9, look.tailBar], [0.9, 1, id === 'swift' ? look.tail : id === 'kestrel' ? look.throat : look.tail]] as const) {
      const y = (k % 2) * L * 0.0015;
      b.quad(at(u0, t0, y), at(u1, t0, y), at(u1, t1, y), at(u0, t1, y), colour, BONE.tail);
      b.quad(at(u0, t1, y - L * 0.006), at(u1, t1, y - L * 0.006), at(u1, t0, y - L * 0.006), at(u0, t0, y - L * 0.006), colour, BONE.tail);
      // boky vějíře a konec per
      for (const [u, edge] of [[u0, k === 0], [u1, k === feathers - 1]] as const) {
        if (!edge) continue;
        b.quad(at(u, t0, y), at(u, t1, y), at(u, t1, y - L * 0.006), at(u, t0, y - L * 0.006), colour, BONE.tail);
        b.quad(at(u, t0, y - L * 0.006), at(u, t1, y - L * 0.006), at(u, t1, y), at(u, t0, y), colour, BONE.tail);
      }
      if (t1 === 1) b.quad(at(u0, 1, y - L * 0.006), at(u1, 1, y - L * 0.006), at(u1, 1, y), at(u0, 1, y), colour, BONE.tail);
    }
  }

  // nohy: běhák a prsty s drápy
  const hip: P = [rx * 0.42, -ry * 0.72, -L * 0.03], leg = L * (id === 'swift' ? 0.07 : 0.16), thick = L * (id === 'swift' ? 0.008 : 0.013);
  for (const s of [1, -1]) {
    const bone = s > 0 ? BONE.legL : BONE.legR, x = s * hip[0], foot = hip[1] - leg;
    // opeřené stehno, pod ním jen krátký běhák a prsty
    loftLeg(b, [x * 0.8, hip[1] + leg * 0.45, hip[2]], [x, hip[1] - leg * 0.45, hip[2]], rx * 0.5, detail > 0 ? 8 : 4, look.belly, bone, thick * 1.4);
    loftLeg(b, [x, hip[1], hip[2]], [x, foot, hip[2]], thick, detail > 1 ? 8 : 4, look.feet, bone);
    for (const [dx, dz] of [[-0.55, 0.85], [0, 1], [0.55, 0.85], [0, -0.8]] as const) {
      const tip: P = [x + dx * leg * 0.45, foot - leg * 0.06, hip[2] + dz * leg * 0.5];
      loftLeg(b, [x, foot, hip[2]], tip, thick * 0.9, detail > 1 ? 6 : 3, look.feet, bone);
      if (detail > 1) loftLeg(b, tip, [tip[0] + dx * leg * 0.08, tip[1] - leg * 0.1, tip[2] + dz * leg * 0.1], thick * 0.45, 3, look.bill, bone);
    }
  }

  const geometry = b.geometry();
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const mesh = new THREE.SkinnedMesh(geometry, material);
  const bones = Object.values(BONE).map(() => new THREE.Bone());
  const place = (i: number, x: number, y: number, z: number, parent: number) => {
    const bone = bones[i], p = bones[parent], world = new THREE.Vector3(x, y, z);
    bone.userData.at = world;
    bone.position.copy(world).sub(p === bone ? new THREE.Vector3() : (p.userData.at as THREE.Vector3));
    if (p !== bone) p.add(bone);
  };
  place(BONE.body, 0, 0, 0, BONE.body);
  place(BONE.head, 0, hy, L * 0.23, BONE.body);
  place(BONE.tail, 0, ry * 0.12, tz, BONE.body);
  for (const [s, arm] of [[1, BONE.armL], [-1, BONE.armR]] as const) {
    place(arm, s * joints[0], ry * 0.35, front[0], BONE.body);
    place(arm + 1, s * joints[1], ry * 0.35, front[1], arm);
    place(arm + 2, s * joints[2], ry * 0.35, front[2], arm + 1);
  }
  place(BONE.legL, hip[0], hip[1], hip[2], BONE.body);
  place(BONE.legR, -hip[0], hip[1], hip[2], BONE.body);
  mesh.add(bones[BONE.body]);
  mesh.updateMorphTargets();
  mesh.bind(new THREE.Skeleton(bones));
  // křídla se hýbou hodně: obálka podle rozpětí, ne podle klidové sítě
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Math.max(half, L) * 1.1);
  geometry.boundingSphere = mesh.boundingSphere.clone();
  const group = new THREE.Group();
  group.add(mesh);

  const deg = Math.PI / 180;
  const pose = (p: BirdPose): void => {
    // rorýs nesedá, v simulaci pózu vsedě nemá
    const sit = id === 'swift' ? 0 : THREE.MathUtils.clamp(p.sit ?? 0, 0, 1);
    const fold = THREE.MathUtils.clamp(p.fold, 0, 1) * (1 - sit), flap = THREE.MathUtils.clamp(p.flap, 0, 1) * (1 - fold) * (1 - sit);
    const beat = (lag: number) => Math.sin(p.phase - lag) * flap;
    // při zdvihu se křídlo v lokti pokrčí
    const tuck = Math.max(0, Math.cos(p.phase)) * flap;
    for (const [s, arm] of [[1, BONE.armL], [-1, BONE.armR]] as const) {
      // napůl složené křídlo (sestup, obrat) se ohne v lokti a zápěstí; plně složené převezme morf
      const bend = Math.sin(Math.max(fold, sit) * Math.PI);
      bones[arm].rotation.set(0, s * (bend * 22 + tuck * 8) * deg, s * (beat(0) * 40 + (1 - fold) * (1 - sit) * 5) * deg);
      bones[arm + 1].rotation.set(0, s * (-bend * 30 - tuck * 30) * deg, s * beat(0.6) * 18 * deg);
      bones[arm + 2].rotation.set(0, s * (bend * 45 + tuck * 40) * deg, s * beat(1.1) * 24 * deg);
    }
    mesh.morphTargetInfluences![0] = fold;
    mesh.morphTargetInfluences![1] = sit;
    // vsedě tělo vzpřímené, hlava vodorovně, ocas dolů k podložce
    bones[BONE.body].rotation.x = -sit * UPRIGHT * deg;
    bones[BONE.head].rotation.x = sit * (UPRIGHT - 8) * deg;
    bones[BONE.tail].scale.x = 0.75 + THREE.MathUtils.clamp(p.tail, 0, 1) * 1.5 - Math.max(fold, sit) * 0.2;
    bones[BONE.tail].rotation.x = (p.tail * 8 + sit * 35) * deg;
    const legs = THREE.MathUtils.clamp(p.legs, 0, 1);
    for (const i of [BONE.legL, BONE.legR]) {
      // za letu jsou nohy přitažené k tělu
      bones[i].rotation.x = ((1 - legs) * 95 + sit * UPRIGHT) * deg;
      const size = 0.02 + 0.98 * legs;
      bones[i].scale.set(size, size * (1 + (SIT_LEG - 1) * sit), size);
    }
    bones[BONE.body].position.y = -beat(0) * ry * 0.15;
  };
  pose({ phase: 0, flap: 0, fold: 0, tail: 0.2, legs: 0 });
  // chodidla po natočení těla: kyčel se otočí s trupem, noha zůstane svislá
  const hipDown = hip[1] * Math.cos(UPRIGHT * deg) + hip[2] * Math.sin(UPRIGHT * deg);
  // nejníž jsou drápy (0,16 délky nohy pod patou): ty stojí na povrchu
  const stand = leg * 1.16 * SIT_LEG - hipDown;
  return { group, mesh, stand, pose, dispose: () => { geometry.dispose(); material.dispose(); mesh.skeleton.dispose(); } };
}

/** trubka od `a` do `b` (nohy a prsty) */
function loftLeg(out: Builder, a: P, b: P, r: number, sides: number, colour: number, bone: number, end = r * 0.75): void {
  const axis = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
  const u = new THREE.Vector3().crossVectors(axis, Math.abs(axis.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0)).normalize();
  const v = new THREE.Vector3().crossVectors(axis, u);
  const ring = (c: P, k: number, radius: number): P => {
    const t = (k / sides) * Math.PI * 2;
    return [c[0] + (u.x * Math.cos(t) + v.x * Math.sin(t)) * radius, c[1] + (u.y * Math.cos(t) + v.y * Math.sin(t)) * radius, c[2] + (u.z * Math.cos(t) + v.z * Math.sin(t)) * radius];
  };
  for (let k = 0; k < sides; k++) out.quad(ring(a, k, r), ring(a, k + 1, r), ring(b, k + 1, end), ring(b, k, end), colour, bone);
}

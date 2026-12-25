// Světlomety vozidla hráče v Ultra: světlo na vozovce, zdech, značkách, autech a lidech počítané přímo v jejich materiálech
// (háček v world/lampLight.ts), bez dalšího draw callu a bez stínové mapy. Mimo Ultra se ten kód vůbec nepřeloží.
// Stejný výpočet v TypeScriptu (headlightAt) slouží testům. Intenzity jsou vlastní odhad podle tvaru evropského
// potkávacího světla: vodorovná hranice se sklonem 1 %, vpravo stoupá o 15°.
import { Vector4, type Material, type Matrix4 } from 'three';

/** paprsky dosahu ke zdem: počet a krajní směrnice (stranou / dopředu) */
export const HEAD_RAYS = 12, HEAD_FAN = 0.75;
/** nejdelší dosah výpočtu (m) */
export const HEAD_REACH = 160;
/** jas kolmé plochy ve 25 m a strop zblízka; 2,2 = zem přímo pod lampou v Ultra */
const LEVEL = 2.2, CAP = 2.2;
/** strop svislých ploch do 6 m; dál stoupá k CAP ve 25 m. Světlá zeď u auta by jinak s lampou nad sebou splynula v bílou skvrnu. */
const NEAR_CAP = 0.7;
/** o kolik smí dálková na dálku překročit strop potkávacích */
const HIGH_CAP = 1.7;
/** Vozovka vrací světlo i pod plochým úhlem. Podle kosinu by byla ve 25 m desetkrát tmavší než auta vedle ní a kužel by nebyl vidět. */
const ROAD = 0.85;

export const headUniforms = {
  /** střed mezi světlomety (x, y, z) a síla 0–1 */
  uHeadPos: { value: new Vector4() },
  /** směr jízdy (x, z), sklon vozovky dopředu, dálková 0–1 */
  uHeadDir: { value: new Vector4(0, 1, 0, 0) },
  /** dosah paprsků ke zdem (m) */
  uHeadRay: { value: Array.from({ length: HEAD_RAYS / 4 }, () => new Vector4(HEAD_REACH, HEAD_REACH, HEAD_REACH, HEAD_REACH)) },
  /** poloviční rozchod světlometů (m) */
  uHeadHalf: { value: 0.65 },
};

// Materiály s kódem světlometů. Slabé odkazy: některé vznikají jen pro jednu misi a nikdo je neodhlašuje.
const lit = new Set<WeakRef<Material>>();
let shaders = false;
const define = (m: Material): void => {
  if (shaders) m.defines = { ...m.defines, HEADLIGHTS: '' }; else if (m.defines) delete m.defines.HEADLIGHTS;
};
/** část shaderu jen pro světlomety: přeloží se jen v Ultra */
export const headlightsOnly = (glsl: string): string => `\n#ifdef HEADLIGHTS\n${glsl}\n#endif\n`;
/** přihlásí materiál (před první kompilací) */
export function withHeadlights(m: Material): void { define(m); lit.add(new WeakRef(m)); }
/** zapne nebo vypne kód světlometů; volá Game.applySettings podle úrovně */
export function setHeadlightShaders(on: boolean): void {
  if (on === shaders) return;
  shaders = on;
  for (const r of lit) {
    const m = r.deref();
    if (m) { define(m); m.needsUpdate = true; } else lit.delete(r);
  }
}

/** `headAt(bod, normála)`: osvětlení bodu; normála se složkou y > 0,9 je vozovka */
export const HEAD_GLSL = /* glsl */ `
uniform vec4 uHeadPos; uniform vec4 uHeadDir; uniform vec4 uHeadRay[${HEAD_RAYS / 4}]; uniform float uHeadHalf;
float headBeam(float h, float e) {
  float under = -0.01 + clamp(h, 0.0, 0.2) * 0.268 - e, below = smoothstep(-0.004, 0.006, under), u = max(under, 0.0);
  float low = below * (exp(-h * h * 28.0 - u * 26.0) + 0.3 * exp(-h * h * 3.6 - u * 3.2)) + (1.0 - below) * 0.1 * exp(-h * h * 5.0 - max(e, 0.0) * 2.5);
  return low + uHeadDir.w * 8.0 * exp(-h * h * 14.0 - e * e * 60.0);
}
vec3 headAt(vec3 p, vec3 n) {
  vec3 d = p - uHeadPos.xyz;
  float s = dot(d.xz, uHeadDir.xy), side = dot(d.xz, vec2(-uHeadDir.y, uHeadDir.x));
  if (s < 0.3 || s > ${HEAD_REACH.toFixed(1)}) return vec3(0.0);
  float e = (d.y - uHeadDir.z * s) / s;
  float k = clamp((side / s / ${HEAD_FAN.toFixed(2)} * 0.5 + 0.5) * ${(HEAD_RAYS - 1).toFixed(1)}, 0.0, ${(HEAD_RAYS - 1).toFixed(1)}), far = length(d.xz);
  int a = int(k), b = min(a + 1, ${HEAD_RAYS - 1});
  float open = mix(step(far, uHeadRay[a / 4][a - a / 4 * 4]), step(far, uHeadRay[b / 4][b - b / 4 * 4]), smoothstep(0.35, 0.65, fract(k)));
  if (open < 0.01) return vec3(0.0);
  float beam = 0.5 * (headBeam((side - uHeadHalf) / s, e) + headBeam((side + uHeadHalf) / s, e));
  float len = length(d), E = beam * ${(LEVEL * 625).toFixed(1)} / (len * len);
  float cap = ${CAP.toFixed(2)} * (1.0 + uHeadDir.w * ${(HIGH_CAP - 1).toFixed(2)} * smoothstep(15.0, 50.0, len));
  E = E / (1.0 + E / (n.y > 0.9 ? cap : mix(${NEAR_CAP.toFixed(2)}, cap, smoothstep(6.0, 25.0, len))));
  float face = n.y > 0.9 ? ${ROAD.toFixed(2)} : max(dot(n, -d / len), 0.0) * 0.9 + 0.1;
  return vec3(1.0, 0.95, 0.86) * (E * face * open * uHeadPos.w * (1.0 - smoothstep(${(HEAD_REACH * 0.7).toFixed(1)}, ${HEAD_REACH.toFixed(1)}, s)));
}`;

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function beamAt(h: number, e: number, high: number): number {
  const under = -0.01 + Math.min(0.2, Math.max(0, h)) * 0.268 - e, below = smooth(-0.004, 0.006, under), u = Math.max(under, 0);
  const low = below * (Math.exp(-h * h * 28 - u * 26) + 0.3 * Math.exp(-h * h * 3.6 - u * 3.2)) + (1 - below) * 0.1 * Math.exp(-h * h * 5 - Math.max(e, 0) * 2.5);
  return low + high * 8 * Math.exp(-h * h * 14 - e * e * 60);
}
/** osvětlení bodu ve vzdálenosti `s` před světly, `side` vpravo a `y` nad nimi (m); `road` = vozovka, jinak plocha kolmo k paprsku */
export function headlightAt(s: number, side: number, y: number, road: boolean, high = 0, half = 0.65): number {
  if (s < 0.3 || s > HEAD_REACH) return 0;
  const e = y / s, beam = 0.5 * (beamAt((side - half) / s, e, high) + beamAt((side + half) / s, e, high)), E = beam * LEVEL * 625 / (s * s + side * side + y * y);
  const len = Math.hypot(s, side, y), most = CAP * (1 + high * (HIGH_CAP - 1) * smooth(15, 50, len)), cap = road ? most : NEAR_CAP + (most - NEAR_CAP) * smooth(6, 25, len);
  return E / (1 + E / cap) * (road ? ROAD : 1) * (1 - smooth(HEAD_REACH * 0.7, HEAD_REACH, s));
}

export interface HeadSource { x: number; y: number; z: number; h: number; length: number; half: number; headY: number; slope: number }

/** tramvaj svítí slaběji než auto */
export const RAIL_HEAD = 0.6;
/** světlomety kolejového vozu z matice předního článku (počátek na koleji, +z dopředu); `half` = vzdálenost čela od středu */
export function railHead(m: Matrix4, half: number): HeadSource {
  const e = m.elements;
  return { x: e[12], y: e[13], z: e[14], h: Math.atan2(e[8], e[10]), length: half * 2, half: 0.85, headY: 0.95, slope: e[9] / Math.hypot(e[8], e[10]) };
}

/** Světlomety jednoho vozidla: drží plynulý sklon a po částech dopočítává vzdálenosti ke zdem. */
export class Headlights {
  private next = 0;
  private slope = 0;
  /** paprsky se po rozsvícení spočítají všechny najednou */
  private fresh = true;

  /** `strength` 0 = zhasnuto (den, interiér, jiná kvalita než Ultra); `ray` = Collision.rayDistance */
  update(v: HeadSource | null, strength: number, high: boolean, dt: number, ray: (x0: number, z0: number, x1: number, z1: number, y: number) => number): void {
    const U = headUniforms, P = U.uHeadPos.value, D = U.uHeadDir.value;
    if (!v || strength <= 0) { P.w = D.w = 0; this.fresh = true; return; }
    const f = { x: Math.sin(v.h), z: Math.cos(v.h) }, l = v.length / 2;
    this.slope += (v.slope - this.slope) * (this.fresh ? 1 : 1 - Math.exp(-6 * dt));
    P.set(v.x + f.x * l, v.y + v.headY + this.slope * l, v.z + f.z * l, strength);
    D.set(f.x, f.z, this.slope, high ? 1 : 0);
    U.uHeadHalf.value = v.half;
    for (let n = this.fresh ? HEAD_RAYS : 3; n > 0; n--) {
      const i = this.next, side = (i / (HEAD_RAYS - 1) * 2 - 1) * HEAD_FAN, k = HEAD_REACH / Math.hypot(1, side);
      this.next = (i + 1) % HEAD_RAYS;
      // nad střechami zaparkovaných aut: paprsek zastaví jen domy; kousek za zeď, ať zůstane osvětlená
      const d = ray(P.x, P.z, P.x + (f.x - f.z * side) * k, P.z + (f.z + f.x * side) * k, v.y + 2.3 + Math.max(0, this.slope) * 25);
      U.uHeadRay.value[i >> 2].setComponent(i & 3, d + 0.7);
    }
    this.fresh = false;
  }
}

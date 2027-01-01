// Taška, letní pokrývka hlavy a vzor trička jednoduché postavy v Ultra. Podrobná postava je má ze sítí a shaderu
// (`ultra/ultraWear.ts`, `ultra/ultraMaterials.ts`); bez nich by při výměně podob člověku přibyl batoh a zmizely pruhy.
// Díly všech druhů jsou v jedné geometrii navíc a shader stáhne do bodu ty, které člověk nemá, takže nepřidají volání.
// Barvy a druhy jsou ve čtvrtém texelu palety (`extraTexel`). Ostatní úrovně kvality z ní mají jen střih plavek.
import * as THREE from 'three';
import { ARCHETYPES, BODIES, cutParts, proportions } from './archetypes';
import { mergeRigged } from './figure';
import { JOINT, JOINT_STRIDE, PART, PALETTE_SIZE, STATE } from './rig';
import type { Wear } from './wear';

/** díly navíc, číslované za barvami palety; třetí složka `aRig` je u nich ztmavení barvy 0–1 */
export const EXTRA = { BACKPACK: 12, CROSSBODY: 13, SHOULDER: 14, CAP: 15, HAT: 16 } as const;
const BAGS: Partial<Record<NonNullable<Wear['bag']>, number>> = { backpack: 1, crossbody: 2, shoulder: 3 };
/** vzory: pruhy a sedlo trička (jen trup s krátkým rukávem), pruhy a pás svetru (i rukávy) */
/** a střihy plavek na jednoduché postavě; šortkové se do tří bitů vzoru nevejdou, nese je volný kód hlavy (`TRUNKS_CODE`) */
export const CLOTH = { PLAIN: 0, STRIPE: 1, YOKE: 2, KNIT_STRIPE: 3, KNIT_BAND: 4, FITTED: 5, ONEPIECE: 6, BIKINI: 7, TRUNKS: 8 } as const;
/** od téhle hodnoty druhů má postava šortkové plavky: v plavkách se pokrývka hlavy nenosí a kód 3 nic nekreslí */
export const TRUNKS_CODE = 96;
const SWIM: Record<NonNullable<Wear['swim']>['style'], number> = { trunks: CLOTH.TRUNKS, fitted: CLOTH.FITTED, onepiece: CLOTH.ONEPIECE, bikini: CLOTH.BIKINI };

/** Vzor, který jednoduchá postava kreslí. Proužek a kostka košile jsou z dálky výměny podob tenčí než bod obrazu, tam stačí průměr. */
export function clothKind(palette: readonly number[], wear?: Wear): number {
  if (wear?.swim) return SWIM[wear.swim.style];
  if (!wear || wear.pattern === 'plain') return CLOTH.PLAIN;
  const bare = palette[PART.SLEEVE] === palette[PART.SKIN], stripe = wear.pattern === 'stripe';
  if (wear.fabric === 'cotton') return bare ? (stripe ? CLOTH.STRIPE : CLOTH.YOKE) : CLOTH.PLAIN;
  return wear.fabric === 'knit' && !bare ? (stripe ? CLOTH.KNIT_STRIPE : CLOTH.KNIT_BAND) : CLOTH.PLAIN;
}

/** tašku nese jen ten, kdo stojí nebo jde: stejně ji odkládá podrobná postava */
export const carries = (state: number): boolean => state !== STATE.SIT && state !== STATE.DRIVE && state !== STATE.SKATE;
export const hasBag = (wear?: Wear): boolean => !!wear?.bag && BAGS[wear.bag] !== undefined && !wear.swim;
/** pokrývka hlavy, kterou střih postavy nemá: 1 kšiltovka, 2 klobouk; čepice, kapuce a masky kreslí zimní střih */
export function headKind(arch: number, wear?: Wear): number {
  if (!wear || wear.swim || cutParts(ARCHETYPES[arch].cut).cap) return 0;
  return wear.head === 'cap' ? 1 : wear.head === 'hat' || wear.head === 'straw' ? 2 : 0;
}

/** Čtvrtý texel palety: barva tašky, barva pokrývky hlavy, druhá barva vzoru a druhy (vzor + 8 × taška + 32 × hlava). */
export function extraTexel(arch: number, palette: readonly number[], wear: Wear | undefined, mark: number, bag: boolean): [number, number, number, number] {
  const kind = clothKind(palette, wear);
  return [wear?.bagColor ?? 0, wear?.headColor ?? 0, mark, (kind === CLOTH.TRUNKS ? TRUNKS_CODE : kind) + 8 * (bag && hasBag(wear) ? BAGS[wear!.bag!]! : 0) + 32 * headKind(arch, wear)];
}

/** nese druhá barva ve čtvrtém texelu rukavice? Jen bez kresleného vzoru a plavek; CPU podoba `glovesDrawn` */
export const glovesDrawn = (code: number): boolean => code < TRUNKS_CODE && code % 8 === 0;
/** GLSL: má postava s druhy `kinds` díl navíc `part`? */
export const EXTRA_GLSL = /* glsl */ `
bool glovesDrawn(int code) { return code < ${TRUNKS_CODE} && code % 8 == 0; }
bool extraShown(int part, int kinds) { return part < ${EXTRA.CAP} ? (kinds / 8) % 4 == part - ${EXTRA.BACKPACK - 1} : kinds / 32 == part - ${EXTRA.CAP - 1}; }
`;
/** GLSL: podíl druhé barvy vzoru `down` metrů × velikost těla pod ramenem; míry jako `WEAR_COLOR` v ultraMaterials.ts, tenčí než bod obrazu splyne do průměru */
export const CLOTH_GLSL = /* glsl */ `
float clothBars(float a, float w, float duty) { w = clamp(w, 0.001, 1.0); return mix(1.0 - smoothstep(duty - w, duty + w, abs(fract(a) - 0.5) * 2.0), duty, smoothstep(0.35, 0.8, w)); }
float clothMark(float kind, float down, float w) {
  if (kind < 1.5) return clothBars(down / 0.034, w / 0.034, 0.4);
  if (kind < 2.5) return 1.0 - smoothstep(0.1 - w, 0.105 + w, down);
  if (kind < 3.5) return clothBars(down / 0.055, w / 0.055, 0.5);
  return smoothstep(0.1 - w, 0.104 + w, down) * (1.0 - smoothstep(0.196 - w, 0.2 + w, down));
}
`;
/** GLSL: podíl látky plavek na bodě těla `ax` = |x|, `y`, `z` v podílech výšky a klidové póze; střihy a míry jako u podrobné postavy (`skinMaterial` v ultraMaterials.ts) */
export const SWIM_GLSL = /* glsl */ `
float swimMark(float kind, float ax, float y, float z, float wx, float wy) {
  float male = max(step(kind, 5.5), step(7.5, kind));
  float lo = kind > 7.5 ? 0.3 : male > 0.5 ? 0.425 : 0.458 + max(0.0, ax - 0.03) * 0.72;
  float hi = kind > 7.5 ? 0.566 : male > 0.5 ? 0.558 : z < 0.0 ? 0.73 : 0.738 + 0.016 * smoothstep(0.012, 0.05, ax);
  float suit = smoothstep(lo - wy, lo + wy, y) * (1.0 - smoothstep(hi - wy, hi + wy, y));
  if (male < 0.5) suit = max(suit, smoothstep(0.041 - wx, 0.041 + wx, ax) * (1.0 - smoothstep(0.055 - wx, 0.055 + wx, ax)) * step(hi - 0.01, y));
  if (kind > 6.5 && male < 0.5) suit *= max(1.0 - smoothstep(0.556 - wy, 0.556 + wy, y), smoothstep(0.652 - wy, 0.652 + wy, y));
  return suit;
}
`;
/** výška ramen dospělého v podílu výšky těla */
export const SHOULDER_AT = 0.815;
/** výška těla nad výškou ramen dospělého × 1/1,78: `k` podrobné postavy z výšky ramene */
export const SHOULDER_K = 1 / (SHOULDER_AT * 1.78);

type V = THREE.Vector3;
const DEG = Math.PI / 180;

/** sbírá plochy s normálou ven; každý díl má vlastní kód a ztmavení */
class Pieces {
  readonly pos: number[] = []; readonly nor: number[] = []; readonly rig: number[] = []; readonly idx: number[] = [];
  /** `far` = bez spodních ploch, na které se z dálky nevidí */
  constructor(private code: number, private far: boolean) {}
  quad(a: V, b: V, c: V, d: V, part: number, shade = 0): void {
    const n = b.clone().sub(a).cross(c.clone().sub(a)); if (n.lengthSq() < 1e-14) n.copy(c).sub(a).cross(d.clone().sub(a)); n.normalize();
    const at = this.pos.length / 3;
    for (const v of [a, b, c, d]) { this.pos.push(v.x, v.y, v.z); this.nor.push(n.x, n.y, n.z); this.rig.push(this.code, part, shade); }
    this.idx.push(at, at + 1, at + 2);
    if (c !== d) this.idx.push(at, at + 2, at + 3);
  }
  /** taška nahoře užší a mělčí; stěnu u těla (−z) má jen ta na boku, kolem trupu je na ni z druhé strany vidět */
  bag(m: THREE.Matrix4, w: number, h: number, d: number, part: number): void {
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x * w / 2 * (y > 0 ? 0.86 : 1), y * h / 2, z < 0 ? -d / 2 : d / 2 * (y > 0 ? 0.6 : 1)).applyMatrix4(m);
    const [a, b, c, e, A, B, C, E] = [v(-1, -1, 1), v(1, -1, 1), v(1, 1, 1), v(-1, 1, 1), v(-1, -1, -1), v(1, -1, -1), v(1, 1, -1), v(-1, 1, -1)];
    this.quad(a, b, c, e, part); this.quad(b, B, C, c, part, 0.12); this.quad(A, a, e, E, part, 0.12); this.quad(e, c, C, E, part); if (!this.far) this.quad(A, B, b, a, part, 0.3);
    if (part !== EXTRA.BACKPACK) this.quad(B, A, E, C, part, 0.2);
  }
  /** popruh po povrchu těla: body se směrem ven od těla */
  strap(points: readonly { at: V; out: V }[], width: number, part: number): void {
    const rows = points.map(({ at, out }, i) => {
      const along = points[Math.min(i + 1, points.length - 1)].at.clone().sub(points[Math.max(i - 1, 0)].at), side = along.cross(out).normalize().multiplyScalar(width / 2);
      return [at.clone().add(side), at.clone().sub(side)];
    });
    for (let i = 0; i + 1 < rows.length; i++) this.quad(rows[i][0], rows[i + 1][0], rows[i + 1][1], rows[i][1], part, 0.45);
  }
}

/** body na trupu podle archetypu: hrubší podoba se ptá na podmnožinu týchž */
const casts = new Map<number, Map<string, V>>();

/** Díly navíc pro archetyp; `body` = jeho jednoduchá síť, na jejíž trup se přiloží. `far` = bez popruhů a štítku. */
function pieces(archIndex: number, body: THREE.BufferGeometry, far: boolean): Pieces {
  const arch = ARCHETYPES[archIndex], p = proportions(BODIES[arch.body]), k = p.height / 1.78, shoulder = p.shoulderY, belt = p.hipY + 0.05 * k, wide = p.shoulderX, gap = 0.008;
  const s = new Pieces(arch.body * JOINT_STRIDE + JOINT.NONE, far), pos = body.attributes.position, rig = body.attributes.aRig, ix = body.index!, tris: V[][] = [];
  for (let i = 0; i < ix.count; i += 3) {
    const t = [0, 1, 2].map((q) => ix.getX(i + q));
    if (t.every((q) => Math.round(rig.getX(q)) === s['code'] && pos.getY(q) < shoulder + 0.05 * k && Math.round(rig.getY(q)) !== PART.SKIN)) tris.push(t.map((q) => new THREE.Vector3().fromBufferAttribute(pos, q)));
  }
  const ray = new THREE.Ray(), hit = new THREE.Vector3();
  const known = casts.get(archIndex) ?? new Map<string, V>(); casts.set(archIndex, known);
  /** povrch trupu při pohledu zvenku ve směru `-out` na bod `to` */
  const cast = (to: V, out: V): { at: V; out: V } => {
    const key = `${to.x},${to.y},${to.z},${out.x},${out.z}`, seen = known.get(key);
    if (seen) return { at: seen.clone(), out: out.clone() };
    ray.origin.copy(to).addScaledVector(out, 1); ray.direction.copy(out).negate();
    let near = 1;
    for (const [a, b, c] of tris) if (ray.intersectTriangle(a, b, c, false, hit)) near = Math.min(near, hit.distanceTo(ray.origin));
    const at = ray.at(near - gap, new THREE.Vector3());
    known.set(key, at);
    return { at: at.clone(), out: out.clone() };
  };
  const face = (x: number, y: number, z: 1 | -1) => cast(new THREE.Vector3(x, y, 0), new THREE.Vector3(0, 0, z));
  const on = (y: number, az: number) => cast(new THREE.Vector3(0, y, 0), new THREE.Vector3(Math.sin(az * DEG), 0, Math.cos(az * DEG)));
  const crest = (x: number) => cast(new THREE.Vector3(x, shoulder - 0.1 * k, 0), new THREE.Vector3(0, 1, 0));

  const back = Math.min(...[0.1, 0.2, 0.3].map((d) => face(0, shoulder - d * k, -1).at.z));
  // batoh se otočí zády k tělu: jeho vnější stěna míří dozadu
  s.bag(new THREE.Matrix4().makeRotationY(Math.PI).setPosition(0, shoulder - 0.205 * k, back - 0.06 * k), 0.265 * k, 0.42 * k, 0.14 * k, EXTRA.BACKPACK);
  if (!far) for (const m of [1, -1]) {
    const x = m * 0.62 * wide, line = [face(x * 1.08, shoulder - 0.26 * k, 1), face(x, shoulder - 0.1 * k, 1), face(x, shoulder - 0.03 * k, 1), crest(x)];
    s.strap(line, 0.036 * k, EXTRA.BACKPACK);
  }
  /** taška na boku, zadní stěna na nejširším místě oděvu */
  const hang = (az: number, y: number, w: number, h: number, d: number): THREE.Matrix4 => {
    const out = new THREE.Vector3(Math.sin(az * DEG), 0, Math.cos(az * DEG)), side = new THREE.Vector3(out.z, 0, -out.x);
    let reach = 0;
    for (const u of [-0.4, 0, 0.4]) for (const v of [-0.45, 0, 0.45]) { const to = side.clone().multiplyScalar(u * w).setY(y + v * h); reach = Math.max(reach, cast(to, out).at.sub(to).dot(out)); }
    return new THREE.Matrix4().makeRotationY(az * DEG).setPosition(out.x * (reach + d / 2), y, out.z * (reach + d / 2));
  };
  const corner = (m: THREE.Matrix4, x: number, y: number, z: number) => ({ at: new THREE.Vector3(x, y, z).applyMatrix4(m), out: new THREE.Vector3(0, 0, 1).transformDirection(m) });
  const cross = hang(52, belt - 0.05 * k, 0.235 * k, 0.185 * k, 0.07 * k), side = hang(142, belt - 0.02 * k, 0.28 * k, 0.24 * k, 0.08 * k), x = 0.62 * wide;
  s.bag(cross, 0.235 * k, 0.185 * k, 0.07 * k, EXTRA.CROSSBODY);
  s.bag(side, 0.28 * k, 0.24 * k, 0.08 * k, EXTRA.SHOULDER);
  if (!far) {
    s.strap([corner(cross, -0.1 * k, 0.08 * k, 0), on(belt + 0.13 * k, 24), on(shoulder - 0.2 * k, 4), face(-0.54 * wide, shoulder - 0.08 * k, 1), crest(-0.56 * wide)], 0.028 * k, EXTRA.CROSSBODY);
    s.strap([crest(-0.56 * wide), face(-0.45 * wide, shoulder - 0.1 * k, -1), on(belt + 0.15 * k, 138), corner(cross, 0.1 * k, 0.08 * k, 0)], 0.028 * k, EXTRA.CROSSBODY);
    s.strap([corner(side, 0.09 * k, 0.11 * k, 0), face(x, shoulder - 0.17 * k, 1), face(x, shoulder - 0.05 * k, 1), crest(x), face(x, shoulder - 0.07 * k, -1), corner(side, -0.09 * k, 0.11 * k, 0)], 0.022 * k, EXTRA.SHOULDER);
  }

  // pokrývky hlavy: kopule přes vlasy, k ní štítek nebo krempa
  const r = p.headR, seg = far ? 4 : 6, low = p.headY + r * 0.36;
  const ring = (y: number, size: number, i: number) => new THREE.Vector3(Math.sin((i / seg) * Math.PI * 2) * size * 0.94, y, p.headZ - r * 0.03 + Math.cos((i / seg) * Math.PI * 2) * size * 1.06);
  for (const part of [EXTRA.CAP, EXTRA.HAT]) {
    const a = r * 1.13, b = r * (part === EXTRA.HAT ? 1 : 0.9), top = low + r * 0.74, c = r * 1.6, edge = low - r * 0.06, brim = part === EXTRA.HAT;
    for (let i = 0; i < seg; i++) {
      s.quad(ring(low, a, i), ring(low, a, i + 1), ring(top, b, i + 1), ring(top, b, i), part);
      if (far) continue;
      const peak = ring(top + r * 0.2, 0, 0); s.quad(ring(top, b, i), ring(top, b, i + 1), peak, peak, part);
      if (brim) { s.quad(ring(edge, c, i), ring(edge, c, i + 1), ring(low + r * 0.04, a, i + 1), ring(low + r * 0.04, a, i), part); s.quad(ring(edge, c, i + 1), ring(edge, c, i), ring(low, a, i), ring(low, a, i + 1), part, 0.45); }
    }
    if (!far) continue;
    // z dálky má kopule čtyři stěny, rovný vršek a krempa je jedna plocha pod ní
    const flat = (y: number, size: number) => s.quad(ring(y, size, 0), ring(y, size, 1), ring(y, size, 2), ring(y, size, 3), part);
    flat(top + r * 0.1, b);
    if (brim) flat(low, c);
  }
  if (!far) {
    const v = (x: number, z: number, y: number) => new THREE.Vector3(x * r, low + y * r, p.headZ + z * r), [a, b, c, d] = [v(-0.72, 0.86, 0.06), v(-0.5, 1.8, -0.1), v(0.5, 1.8, -0.1), v(0.72, 0.86, 0.06)];
    s.quad(a, b, c, d, EXTRA.CAP, 0.15); s.quad(d, c, b, a, EXTRA.CAP, 0.5);
  }
  return s;
}

/** má postava s druhy `kinds` díl `part`? (stejný výpočet jako `EXTRA_GLSL`) */
export const extraShown = (part: number, kinds: number): boolean => part < EXTRA.CAP ? Math.floor(kinds / 8) % 4 === part - EXTRA.BACKPACK + 1 : Math.floor(kinds / 32) === part - EXTRA.CAP + 1;

const cache = new Map<number, Pieces>();
/** Postava `body` se všemi díly navíc; `shape` = síť, na jejíž trup se přiloží (stejná ve všech úrovních, aby se při výměně nepohnuly), `kinds` = jen díly, které člověk má (pevné sítě davu). */
export function withExtras(archIndex: number, body: THREE.BufferGeometry, shape: THREE.BufferGeometry, far: boolean, kinds?: number): THREE.BufferGeometry {
  const key = archIndex * 2 + +far, all = cache.get(key) ?? pieces(archIndex, shape, far);
  cache.set(key, all);
  if (kinds === undefined) return mergeRigged(body, all);
  // plocha = čtyři vrcholy za sebou, špička čepice má jen jeden trojúhelník
  const quads = Array.from({ length: all.pos.length / 12 }, (_, q) => q).filter((q) => extraShown(all.rig[q * 12 + 1], kinds)), of = (from: number[]) => quads.flatMap((q) => from.slice(q * 12, q * 12 + 12));
  return mergeRigged(body, { pos: of(all.pos), nor: of(all.nor), rig: of(all.rig), idx: all.idx.flatMap((v) => { const at = quads.indexOf(v >> 2); return at < 0 ? [] : [at * 4 + (v & 3)]; }) });
}
/** texelů palety na postavu i s druhy navíc a s variantou postoje */
export const PAINT_TEXELS = PALETTE_SIZE / 4 + 2;

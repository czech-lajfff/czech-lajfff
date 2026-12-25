// Vlnky kolem plavců na hladině: příďová vlnka od ramen, kruhy od rukou při záběru a rozčeřená voda po kopu. Počítají se přímo
// v shaderu řeky (střední úroveň i Ultra) z polohy a fáze tempa, takže nepřibude žádné volání kreslení ani textura.
import { Vector4 } from 'three';
import { IDLE_RATE, STATE, STROKE } from '../people/rig';

export const MAX_SWIMMERS = 7;
/** jak daleko od plavce vlnky dosáhnou (m) */
const REACH = 2.6;
/** x, z, směr a fáze tempa; záporná fáze = volné místo. `uSwimRect` je společná obálka, bez plavců prázdná. */
export const swimUniforms = {
  uSwim: { value: Array.from({ length: MAX_SWIMMERS }, () => new Vector4(0, 0, 0, -1)) },
  uSwimRect: { value: new Vector4(1e6, 1e6, -1e6, -1e6) },
};

/** zapíše plavce do hladiny (jednou za snímek) */
export function showSwimmers(list: Iterable<{ x: number; z: number; heading: number; phase: number }>): void {
  const slots = swimUniforms.uSwim.value, rect = swimUniforms.uSwimRect.value.set(1e6, 1e6, -1e6, -1e6);
  let n = 0;
  for (const s of list) {
    if (n === MAX_SWIMMERS) break;
    slots[n++].set(s.x, s.z, s.heading, Math.max(0, s.phase));
    rect.set(Math.min(rect.x, s.x - REACH), Math.min(rect.y, s.z - REACH), Math.max(rect.z, s.x + REACH), Math.max(rect.w, s.z + REACH));
  }
  for (; n < MAX_SWIMMERS; n++) slots[n].w = -1;
}

const f = (x: number): string => x.toFixed(4);
/** doba jednoho tempa (s) */
const CYCLE = (Math.PI * 2) / IDLE_RATE[STATE.SWIM];

/** `swimRipples(p)`: sklon hladiny x, z a pěna 0–1 */
export const SWIM_RIPPLES = /* glsl */ `
uniform vec4 uSwim[${MAX_SWIMMERS}], uSwimRect;
/** kruh, který se rozbíhá z místa \`at\` (vpřed, do strany) od podílu tempa \`from\`; voda zůstává na místě, plavec jí ujíždí */
vec2 swimRing(vec2 q, float u, float from, vec2 at) {
  float t = fract(u - from), age = t * ${f(CYCLE)};
  vec2 d = q - vec2(at.x - 0.55 * age, at.y);
  float len = length(d), x = len - 0.08 - 0.5 * age;
  return d / max(len, 0.05) * sin(x * 21.0) * exp(-x * x * 50.0) * smoothstep(0.0, 0.08, t) * (1.0 - t) * (1.0 - t) * 0.42;
}
vec3 swimRipples(vec2 p) {
  if (any(lessThan(p, uSwimRect.xy)) || any(greaterThan(p, uSwimRect.zw))) return vec3(0.0);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${MAX_SWIMMERS}; ++i) {
    vec4 s = uSwim[i];
    if (s.w < 0.0) break;
    vec2 q = p - s.xy;
    if (dot(q, q) > ${f(REACH * REACH)}) continue;
    vec2 ahead = vec2(sin(s.z), cos(s.z)), right = vec2(ahead.y, -ahead.x);
    float turn = dot(q, right) < 0.0 ? -1.0 : 1.0, u = s.w / 6.2831853;
    vec2 at = vec2(dot(q, ahead), abs(dot(q, right)));
    // šikmá vlnka od ramen dozadu, nejvyšší při rozjezdu po kopu; u paže a ramen je nízká, strmá by tam zrcadlila oblohu jako bílý proužek
    float back = 0.72 - at.x, slope = 0.0;
    if (back > 0.0) {
      float w = 0.06 + 0.05 * back, x = at.y - 0.17 - 0.3 * back;
      slope = -x / w * exp(-x * x / (w * w)) * exp(-0.8 * back) * smoothstep(0.15, 0.85, back) * (0.42 + 0.24 * cos(s.w - 5.2));
    }
    vec2 g = vec2(0.3 * slope, slope) + swimRing(at, u, ${f(STROKE.out[0] + 0.1)}, vec2(1.02, 0.36)) + 1.2 * swimRing(at, u, ${f(STROKE.kick[0])}, vec2(-0.6, 0.34));
    // v ose plavce sklon do stran přechází nulou, jinak by tam byla rovná hrana
    sum.xy += ahead * g.x + right * (turn * smoothstep(0.0, 0.16, at.y) * g.y);
    // bublinky nad chodidly po kopu
    float t = fract(u - ${f(STROKE.kick[0])});
    vec2 feet = (at - vec2(-0.62 - 1.0 * t, 0.2)) * vec2(2.4, 3.6);
    sum.z += 0.5 * exp(-dot(feet, feet)) * smoothstep(0.0, 0.08, t) * exp(-4.5 * t);
  }
  return sum;
}
`;

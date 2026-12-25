// Čáry a kraj hřišť spočítané v bodě obrazu, data plní pitchMarks.ts.
import * as THREE from 'three';
import { GROUND_MATERIAL } from '../groundMaterialMask';
import { TURF_LINEAR, TURF_NEAR } from '../groundPaint';
import { groundTableGLSL, PITCH_AT } from '../groundTable';
import { PITCH_FAR, PITCH_HEAD, PITCH_INKS, PITCH_MAX, PITCH_RUN, PITCH_SLACK } from '../pitchMarks';

const ink = (hex: string): string => { const c = new THREE.Color(hex); return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`; };

export const pitchCommon = /* glsl */ `
${groundTableGLSL}
uniform int uPitchN;
vec4 pitchHead(int i) { return groundTable(${PITCH_AT} + i); }
vec4 pitchMark(int i) { return groundTable(${PITCH_AT + PITCH_MAX * PITCH_HEAD} + i); }
/** podíl bodu obrazu širokého f, který leží mezi a a b: tenká čára do dálky slábne, místo aby blikala */
float pitchCover(float v, float a, float b, float f) { return clamp((min(v + 0.5 * f, b) - max(v - 0.5 * f, a)) / f, 0.0, 1.0); }
int pitchMaterial = -1; // povrch pod krajem hřiště, −1 = platí maska
int pitchMaskAt(vec2 uv) { ivec2 n = textureSize(uMaterialMask, 0); return surfaceIdAt(clamp(ivec2(uv * vec2(n)), ivec2(0), n - 1)); }
vec3 pitchInk(float k) { return k < 0.5 ? ${ink(PITCH_INKS[0])} : k < 1.5 ? ${ink(PITCH_INKS[1])} : ${ink(PITCH_INKS[2])}; }
void pitchCourt(vec2 at, vec2 gx, vec2 gy, vec2 uv, vec2 ux, vec2 uy, float shown, inout vec3 ground, out vec4 paint) {
  paint = vec4(0.0);
  float texel = uDtRect.z / float(textureSize(uDetail, 0).x), near = 1e4; int court = -1;
  for (int i = 0; i < uPitchN; i++) {
    vec4 A = pitchHead(i * ${PITCH_HEAD}), B = pitchHead(i * ${PITCH_HEAD} + 1), E = pitchHead(i * ${PITCH_HEAD} + 4); vec2 d = at - A.xy;
    if (dot(d, d) > B.w * B.w) continue;
    vec2 l = mat2(A.z, A.w, -A.w, A.z) * d, over = abs(l) - B.xy, rim = max(E.xy - l, l - E.zw); float o = max(over.x, over.y);
    if (o < near && (E.z > E.x ? max(rim.x, rim.y) < 2.0 : o < ${PITCH_RUN.toFixed(1)})) { near = o; court = i * ${PITCH_HEAD}; if (o < 0.0) break; }
  }
  if (court < 0) return;
  vec4 A = pitchHead(court), C = pitchHead(court + 2), D = pitchHead(court + 3), E = pitchHead(court + 4); vec2 B = pitchHead(court + 1).xy;
  int own = distance(D.rgb, vec3(${TURF_LINEAR.map((v) => v.toFixed(4)).join(', ')})) < ${TURF_NEAR} ? ${GROUND_MATERIAL.turf} : ${GROUND_MATERIAL.none}; // povrch hřiště: umělý trávník má vlákna až ke kraji
  float w = pitchHead(court + 1).z;
  mat2 M = mat2(A.z, A.w, -A.w, A.z); vec2 l = M * (at - A.xy), q = abs(l), over = q - B, f = max(abs(M * gx) + abs(M * gy), vec2(1e-4));
  float inside = pitchCover(q.x, -1e3, B.x + w, f.x) * pitchCover(q.y, -1e3, B.y + w, f.y); vec3 c = D.rgb;
  if (E.z > E.x) {
    // Plocha je obdélník: kraj vede přesně podle něj. Rozpitý pruh mapy podél kraje nahradí zevnitř povrch hřiště,
    // zvenku okolí jeden bod mapy od kraje. Dál se nesahá: mezi kurty bývá jen metr dlažby a vzorek by přišel ze sousedního.
    vec2 rim = max(E.xy - l, l - E.zw); float edge = max(rim.x, rim.y), band = ${PITCH_SLACK.toFixed(1)} + 1.6 * texel;
    if (edge >= texel || (edge < -band && pitchMaskAt(uv) == ${GROUND_MATERIAL.path})) return;
    float plot = pitchCover(l.x, E.x, E.z, f.x) * pitchCover(l.y, E.y, E.w, f.y);
    if (edge < -band && near > w + 1.6 * texel) c = ground;
    if (plot < 1.0) {
      vec2 away = edge > 0.0 ? max(rim, 0.0) / max(length(max(rim, 0.0)), 1e-4) : rim.x > rim.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
      vec2 far = uv + (((away * (texel - edge)) * (step(0.5 * (E.xy + E.zw), l) * 2.0 - 1.0)) * M) / uDtRect.zw;
      c = mix(textureGrad(uDetail, far, ux, uy).rgb, c, plot);
      pitchMaterial = plot < 0.5 ? pitchMaskAt(far) : own;
    } else if (edge > -band) pitchMaterial = own;
  } else if (inside < 1.0) {
    // Za čarou je v mapě směs povrchu hřiště, rozpité čáry a okolí. Okolí ukáže bod o kus dál od hřiště; kde ho ve směsi
    // převažuje polovina, tam vede kraj.
    float band = w + 1.6 * texel; bool inky = near < band;
    vec2 away = max(over, 0.0); away = near > 0.0 ? away / max(length(away), 1e-4) : over.x > over.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    vec2 out1 = (((away * band) * (step(0.0, l) * 2.0 - 1.0)) * M) / uDtRect.zw, far = uv + out1;
    vec3 g = textureGrad(uDetail, far, ux, uy).rgb, u = g - D.rgb, v = pitchInk(D.a) - D.rgb, t = ground - D.rgb;
    float uu = dot(u, u), vv = dot(v, v), uv2 = dot(u, v), det = uu * vv - uv2 * uv2;
    if (uu > 0.006) {
      float k = inky && det > 0.02 * uu * vv ? (dot(t, u) * vv - dot(t, v) * uv2) / det : dot(t, u) / uu, soft = clamp(0.5 * max(f.x, f.y) / texel, 0.04, 0.5);
      // čisté okolí zůstává podle mapy; blíž k hřišti musí být jeho povrch, jinak je to kraj jiné plochy
      if (k < 0.92 && (inky || (length(t - u * dot(t, u) / uu) < 0.10 && distance(textureGrad(uDetail, uv - out1, ux, uy).rgb, D.rgb) < 0.05))) {
        k = smoothstep(0.5 - soft, 0.5 + soft, k);
        c = mix(D.rgb, g, k); pitchMaterial = k > 0.5 ? pitchMaskAt(far) : own;
      } else c = ground;
    } else if (!inky) c = ground;
    c = mix(c, D.rgb, inside);
  } else if (pitchMaskAt(uv) == ${GROUND_MATERIAL.path}) return; // pěšina přes hřiště
  ground = mix(ground, c, shown);
  if (shown < 0.5) pitchMaterial = -1;
  if (inside <= 0.0) return;
  float k = 0.0;
  for (int j = int(C.x); j < int(C.y); j++) { vec4 m = pitchMark(j); k = max(k, pitchCover(q.x, m.x - w, m.z + w, f.x) * pitchCover(q.y, m.y - w, m.w + w, f.y)); }
  for (int j = int(C.y); j < int(C.z); j++) {
    vec4 m = pitchMark(j); vec2 e = q - m.xy; e.y /= C.w; float r = length(e);
    if (q.y <= m.w) k = max(k, pitchCover(r - m.z, -w, w, max(dot(abs(e) / max(r, 1e-3), f), 1e-4)));
  }
  paint = vec4(pitchInk(D.a), k * inside * shown);
}
`;

/** hned po načtení barvy země */
export const pitchGround = /* glsl */ `vec4 pitchPaint = vec4(0.0);
{
  vec2 pgx = dFdx(vWPos.xz), pgy = dFdy(vWPos.xz), pux = dFdx(duv), puy = dFdy(duv);
  float shown = dw * (1.0 - smoothstep(${(PITCH_FAR - 60).toFixed(1)}, ${PITCH_FAR.toFixed(1)}, distance(vWPos, cameraPosition)));
  if (uPitchN > 0 && shown > 0.0) pitchCourt(vWPos.xz, pgx, pgy, duv, pux, puy, shown, gcol.rgb, pitchPaint);
}
`;
/** až po vzoru povrchu, bílá čára by se jinak brala jako dlažba */
export const pitchLinesOver = /* glsl */ `
if (pitchPaint.a > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, pitchPaint.rgb * (0.80 + 0.28 * dn), pitchPaint.a * 0.94);
`;

/**
 * Zdivo Hladové zdi z opuky (docs/VISUALS.md): řádky nízkých kvádrů nestejné délky, světlejší a zapadlá malta, skvrny
 * zvětrání. Plochy zdi mají v aFac (u, −1, OPUKA_WALL): u = metry po obvodu, výšku bere shader ze světa, řádky jsou proto
 * vodorovné i na svahu. Vzor mění jen odstín kolem barvy zdi a z dálky splyne; reliéf dělá jen normála.
 */
export const OPUKA_WALL = -703;
/** výška řádku a průměrná délka kvádru (m), odhad podle fotografií */
const ROW = 0.24, LEN = 0.46;

export const opukaTest = `(vFac.y < 0.0 && abs(vFac.z - (${OPUKA_WALL.toFixed(1)})) < 0.5)`;

export const opukaCommonGLSL = /* glsl */ `
float gOpuka = 0.0; // výška líce nad maltou (m), z ní se naklání normála
float opkHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float opkNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(opkHash(i), opkHash(i + vec2(1.0, 0.0)), f.x), mix(opkHash(i + vec2(0.0, 1.0)), opkHash(i + 1.0), f.x), f.y);
}
vec3 opukaNormal(vec3 n, vec3 pos, float h) {
  vec3 sx = dFdx(pos), sy = dFdy(pos), r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1);
  return normalize(abs(det) * n - sign(det) * (dFdx(h) * r1 + dFdy(h) * r2));
}
`;

export const opukaGLSL = /* glsl */ `
  vec3 wn = normalize(vNormal) * mat3(viewMatrix);
  bool cap = abs(wn.y) > 0.7;
  float wy = cameraPosition.y - dot(viewMatrix[1].xyz, vViewPosition);
  vec2 q = cap ? vFireWorldXZ : vec2(vFac.x, wy);
  float px = max(length(fwidth(q)), 1e-4);
  // zvlněné ložné spáry, ať zeď nevypadá jako obklad
  float qy = q.y + 0.07 * (opkNoise(q * vec2(0.7, 1.3)) - 0.5) + 0.03 * (opkNoise(q * 4.0) - 0.5);
  float row = floor(qy / ${ROW});
  float x = q.x / ${LEN} + 7.0 * opkHash(vec2(row, 1.0)), ix = floor(x);
  #define OPK_JOINT(i) ((i) + 0.75 * (opkHash(vec2(i, row)) - 0.5))
  if (x < OPK_JOINT(ix)) ix -= 1.0; else if (x > OPK_JOINT(ix + 1.0)) ix += 1.0;
  float side = min(x - OPK_JOINT(ix), OPK_JOINT(ix + 1.0) - x) * ${LEN};
  float bed = min(fract(qy / ${ROW}), 1.0 - fract(qy / ${ROW})) * ${ROW};
  float rough = 0.012 * (opkNoise(q * 14.0) - 0.5);
  float d = min(side, bed) + rough;
  float fine = 1.0 - smoothstep(0.03, 0.10, px), broad = 1.0 - smoothstep(0.10, 0.35, px);
  float mortar = (1.0 - smoothstep(0.008, 0.02 + px, d)) * fine;
  vec2 cell = vec2(ix, row);
  float tone = opkHash(cell + 3.0), hue = opkHash(cell + 11.0);
  vec3 stone = vec3(1.0 + 0.30 * (tone - 0.5));
  stone *= mix(vec3(1.0), hue < 0.22 ? vec3(0.86, 0.84, 0.82) : hue > 0.82 ? vec3(1.07, 0.98, 0.84) : vec3(1.0), 0.9);
  stone *= 1.0 + 0.16 * (opkNoise(q * 9.0 + cell) - 0.5) * fine;
  diffuseColor.rgb *= mix(vec3(1.0), stone, broad);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.08, 1.08, 1.06) * 0.80, mortar);
  // stín zapadlé spáry pod kvádrem a zvětrání po metrech
  diffuseColor.rgb *= 1.0 - 0.14 * (1.0 - smoothstep(0.0, 0.04, fract(qy / ${ROW}) * ${ROW})) * fine;
  diffuseColor.rgb *= 1.0 + 0.22 * (opkNoise(q * vec2(0.35, 0.6)) - 0.5) + 0.12 * (opkNoise(q * 1.7) - 0.5) * broad;
  gOpuka = (smoothstep(0.0, 0.05, d) * (0.02 + 0.012 * tone) + 0.008 * opkNoise(q * 8.0)) * fine;
`;

// Sníh na vozovce mostku na Kampu v Ultra: stejná vrstva a stejné dvě koleje jako v boční ulici před ním (`ugRoadSnow` a `ugSnowOn`
// v snowShader.ts, provoz 0), jen bez mapy stop, na kterou v materiálu mostů není místo. Šum bere z týchž souřadnic světa, a tak koleje
// i okraje sněhu na styku navazují. Kdo mění čísla tam, ať je změní i tady; shodu hlídá tests/unit/ultraBridgeSurface.test.ts.
/** za groundGlsl.common a KAMPA_GLSL */
export const kampaSnowGlsl = /* glsl */ `
vec2 kampaDir(ivec2 c) { float a = ugH(c) * 6.2831853; return vec2(cos(a), sin(a)); }
vec3 kampaWave(vec2 p) {
  vec2 i = floor(p), f = p - i, u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0), du = 30.0 * f * f * (f * (f - 2.0) + 1.0); ivec2 c = ivec2(i);
  vec2 ga = kampaDir(c), gb = kampaDir(c + ivec2(1, 0)), gc = kampaDir(c + ivec2(0, 1)), gd = kampaDir(c + ivec2(1));
  float a = dot(ga, f), b = dot(gb, f - vec2(1.0, 0.0)), d = dot(gc, f - vec2(0.0, 1.0)), e = dot(gd, f - 1.0), k = a - b - d + e;
  return vec3(a + u.x * (b - a) + u.y * (d - a) + u.x * u.y * k, ga + u.x * (gb - ga) + u.y * (gc - ga) + u.x * u.y * (ga - gb - gc + gd) + du * (u.yx * k + vec2(b, d) - a));
}
void kampaLayer(inout vec3 h, vec2 p, float foot, float freq, float amp, vec2 dir) {
  float k = 1.0 - smoothstep(0.06, 0.36, freq * foot); if (k <= 0.0) return;
  vec3 v = kampaWave(vec2(dot(dir, p), dot(vec2(-dir.y, dir.x), p)) * freq + freq * 7.3);
  h += amp * k * vec3(v.x, freq * (dir * v.y + vec2(-dir.y, dir.x) * v.z));
}
/** k = kampaSpot(p); obarví dlažbu sněhem, vrátí jeho podíl a do slope sklon povrchu */
float kampaSnow(inout vec3 col, vec3 k, vec2 p, float foot, float cover, out vec2 slope) {
  float d = abs(abs(k.x) - 0.76) + 0.36 * (ugNoise(p * 1.3 + 5.0) - 0.5) + 0.24 * (ugNoise(p * 4.1 + 2.0) - 0.5) + 0.12 * (ugNoise(p * 11.0) - 0.5);
  float rut = 1.0 - smoothstep(0.07, 0.31, d), bank = 1.0 - smoothstep(0.05, 0.75, -k.z - 0.5 * ugNoise(p * 0.83));
  float lump = 0.6 * ugNoise(p * 2.6 + 30.0) + 0.4 * ugNoise(p * 8.0 + 11.0), bare = rut * (1.0 - bank) * smoothstep(0.46, 0.78, lump) * min(1.0, cover * 2.0);
  float tread = mix(rut, 0.10, bank), slush = max(0.14 * rut * (1.0 - bank), 1.1 * smoothstep(0.0, 0.25, bare)), keep = 1.0 - 0.94 * bare;
  col *= 1.0 - 0.08 * bare; gRough = mix(gRough, 0.45, 0.7 * bare);
  float n1 = ugNoise(mat2(0.829, -0.559, 0.559, 0.829) * p * 0.55), n2 = ugNoise(mat2(0.446, -0.895, 0.895, 0.446) * p * 2.3 + 4.0), n = n1 * 0.6 + n2 * 0.4;
  float shade = 0.5 + 0.6 * (n1 - 0.5) * (1.0 - 0.8 * smoothstep(0.05, 0.40, 0.55 * foot)) + 0.4 * (n2 - 0.5) * (1.0 - smoothstep(0.06, 0.36, 2.3 * foot));
  float t = clamp(tread * (0.75 + 0.5 * n), 0.0, 1.0), a = smoothstep(0.10, 0.62, cover * (1.0 - 0.56 * t) + 0.30 * (n - 0.5) * (0.3 + t) + (gHollow - 0.35) * 0.48 * t) * min(1.0, cover * 2.0) * keep;
  float s = smoothstep(0.38, 0.80, slush + 0.75 * (ugNoise(p * 1.9 + 14.0) * 0.6 + ugNoise(p * 7.0) * 0.4 - 0.5)) * cover * keep;
  vec3 h = vec3(0.036, 0.0, 0.0);
  kampaLayer(h, p, foot, 0.9, 0.040, vec2(0.936, 0.352)); kampaLayer(h, p, foot, 3.7, 0.0063, vec2(0.258, 0.966)); kampaLayer(h, p, foot, 11.3, 0.0020, vec2(-0.564, 0.826));
  col = mix(col, mix(vec3(0.66, 0.685, 0.73), vec3(0.42, 0.425, 0.435), 0.85 * t) * (0.94 + 0.12 * shade) * (0.98 + 0.04 * smoothstep(0.01, 0.055, h.x)), a);
  col = mix(col, mix(vec3(0.192, 0.184, 0.173), vec3(0.122, 0.118, 0.112), rut) * (0.7 + 0.7 * ugNoise(p * 5.0 + 40.0)), s * 0.86);
  slope = h.yz * 1.7 * mix(1.0, 0.45, s);
  return max(a, s);
}
`;

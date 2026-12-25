// Čtení mapy stop (printMap.ts) v shaderu země a mostovky Karlova mostu; uniformy `printUniforms` z groundTread.ts.
export const printGlsl = /* glsl */ `uniform sampler2D uPrints; uniform vec4 uPrintAt;
/** x = stlačení otiskem, y = vyhrnutý okraj; lod = úroveň mapy podle velikosti bodu obrazu */
vec2 ugPrint(vec2 p, float lod) {
  if (uPrintAt.w < 0.5) return vec2(0.0);
  vec2 q = (p - uPrintAt.xy) * uPrintAt.z + 0.5, e = min(q, 1.0 - q); float k = smoothstep(0.0, 0.06, min(e.x, e.y));
  return k > 0.0 ? textureLod(uPrints, q, lod).xy * k : vec2(0.0);
}
float ugPrintLod(vec2 p) { return clamp(log2(max(1e-4, sqrt(length(dFdx(p)) * length(dFdy(p))) * uPrintAt.z * 2048.0)) - 0.5, 0.0, 6.0); } // o půl úrovně ostřejší, ať je řada otisků čitelná do 15 m
/** jas sněhu pod lampou (l = osvětlení): blízko svítidla by jinak přepálil do bílé a otisky by zmizely */
float ugSnowTame(float l) { return 1.0 / (1.0 + 1.6 * max(0.0, l - 0.25)); }
`;

import { INDOOR_FLOOR } from '../passageFloor';
import { PASSAGE_DEPTH, PASSAGE_PLASTER, PASSAGE_SIDE, passageGLSL, PORTAL_STONE } from '../passageShape';

/**
 * Hladká omítka průjezdů Hradu v Ultra (#1411): jemné zrno, stopy hlazení šikmo přes stěnu a zašpinění nad dlažbou.
 * vWal.z = výška nad dlažbou + 1 (castleMesh.ts), průchody obyčejných domů od PASSAGE_DEPTH výš, kámen portálů podle PORTAL_STONE (portalStone níž) a jejich kov nulu.
 * Souřadnice jsou metry ve světě: podél chodby a svisle, na klenbě napříč, aby se kresba u vrcholu neroztáhla.
 */
export const passagePlaster = (layer: string): string => /* glsl */ `
if ${passageGLSL(PASSAGE_PLASTER)} if (vWal.z > 0.5 && vWal.z < ${PASSAGE_DEPTH / 2}.0 && !${INDOOR_FLOOR}) {
  uPassage = true;
  if (vFac.z > ${PASSAGE_SIDE.mark / 2}) diffuseColor.rgb /= ${PASSAGE_SIDE.tone}; // kouty stíní AO
  vec3 wn = normalize(vNormal) * mat3(viewMatrix);
  vec2 axis = normalize(vec2(wn.z, -wn.x) + vec2(1e-5, 0.0));
  float rise = vWal.z - 1.0, along = dot(vFireWorldXZ, axis);
  vec2 q = vec2(along, abs(wn.y) > 0.6 ? dot(vFireWorldXZ, vec2(-axis.y, axis.x)) : rise);
  uGx = dFdx(q); uGy = dFdy(q);
  float px = max(length(uGx), length(uGy)), near = 1.0 - smoothstep(0.012, 0.06, px), mid = 1.0 - smoothstep(0.08, 0.4, px);
  vec3 grain = usB(${layer}, q, 1.7);
  // tahy hladítkem: dlouhé šikmé pruhy, přes ně kratší v opačném směru
  float broad = unoise(vec2(q.x * 0.9 + q.y * 0.5, q.y * 2.7 - q.x * 0.6)), stroke = unoise(vec2(q.x * 2.3 - q.y * 1.6 + 7.0, q.y * 7.5 + q.x * 1.9));
  float sweep = 0.6 * broad + 0.4 * stroke;
  diffuseColor.rgb *= mix(vec3(1.0), usTint(${layer}, q, 1.7), 0.45) * (1.0 + mid * (0.16 * (sweep - 0.5) + 0.12 * (unoise(q * 0.4) - 0.5)));
  // vlhko a prach od nohou: nepravidelná hrana 0,4 až 1,3 m nad dlažbou, u země nejtmavší
  float edge = 0.4 + 0.65 * unoise(vec2(along * 0.7, 2.0)) + 0.25 * unoise(vec2(along * 3.9, 9.0));
  float dirt = (1.0 - smoothstep(0.0, edge, rise)) * (0.65 + 0.35 * stroke) + 0.35 * (1.0 - smoothstep(0.0, 0.12, rise));
  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.50, 0.44, 0.37), min(1.0, dirt));
  uN = normalize(vec3((grain.xy - 0.5) * 0.6 * near + (vec2(broad, stroke) - 0.5) * 0.10 * mid, 1.0));
  uRough = 0.84 + 0.10 * grain.z - 0.10 * sweep;
}
`;

/**
 * Pískovec portálů (portalParts.ts) z téže vrstvy kamene, jakou má sokl domů. Zdivo je z kvádrů 0,9 × 0,42 m s jemnou spárou,
 * sloupy a římsy jsou vcelku. Barva modelu zůstává, struktura mění jen odstín a normálu.
 */
export const portalStone = (layer: string): string => /* glsl */ `
if ${passageGLSL(PASSAGE_PLASTER)} if (vWal.z > ${PASSAGE_DEPTH / 2}.0 && vWal.z < ${PASSAGE_DEPTH - 1}.0) {
  uPassage = true;
  bool ashlar = vWal.z > ${((PORTAL_STONE.plain + PORTAL_STONE.ashlar) / 2 + 4).toFixed(1)};
  vec3 wn = normalize(vNormal) * mat3(viewMatrix);
  // Na vodorovné římse nemá průmět normály směr. Normalizace chyby
  // po převodu z kamery by mezi pixely otáčela texturu kolem počátku světa.
  vec2 h = vec2(wn.z, -wn.x);
  vec2 axis = dot(h, h) < 1e-4 ? vec2(1.0, 0.0) : normalize(h + vec2(1e-5, 0.0));
  float rise = vWal.z - (ashlar ? ${PORTAL_STONE.ashlar.toFixed(1)} : ${PORTAL_STONE.plain.toFixed(1)}), along = dot(vFireWorldXZ, axis);
  vec2 q = vec2(along, abs(wn.y) > 0.7 ? dot(vFireWorldXZ, vec2(-axis.y, axis.x)) : rise);
  uGx = dFdx(q); uGy = dFdy(q);
  float px = max(length(uGx), length(uGy)), mid = 1.0 - smoothstep(0.03, 0.15, px);
  float row = floor(rise / 0.42), shift = 0.45 * mod(row, 2.0);
  vec2 cell = vec2(floor((along + shift) / 0.9), row), tp = q + (ashlar ? uh2(cell) * 5.0 : 0.0);
  vec3 grain = usB(${layer}, tp, 1.6);
  diffuseColor.rgb *= mix(vec3(1.0), usTint(${layer}, tp, 1.6), 0.8) * (0.94 + 0.12 * unoise(q * 0.8));
  if (ashlar && abs(wn.y) < 0.7) {
    vec2 f = abs(fract(vec2((along + shift) / 0.9, rise / 0.42)) - 0.5) * vec2(0.9, 0.42);
    float joint = max(smoothstep(0.443 - px, 0.446 + px * 0.5, f.x), smoothstep(0.203 - px, 0.206 + px * 0.5, f.y));
    diffuseColor.rgb *= (0.92 + 0.16 * uh2(cell + 3.0)) * (1.0 - 0.32 * joint * mid);
  }
  diffuseColor.rgb *= mix(vec3(0.72, 0.68, 0.62), vec3(1.0), smoothstep(-0.05, 0.5 + 0.3 * unoise(vec2(along * 2.1, 4.0)), rise));
  uN = normalize(vec3((grain.xy - 0.5) * 1.2 * mid, 1.0));
  uRough = 0.78 + 0.14 * grain.z;
}
`;

// Převod mezi barvou na obrazovce a barvou ve scéně pro úroveň Ultra (docs/ULTRA.md).
//
// Bez postprocessingu se kreslí rovnou na plátno: materiály si samy udělají ACES a sRGB, ale obloha, mlha, déšť nebo
// záře lamp mají barvy namíchané už pro obrazovku. V Ultra se scéna kreslí do lineárního HDR cíle a ACES přijde až na
// konci, takže se takové barvy musí nejdřív převést zpátky. Jinak by obloha zšedla a záře lamp zesílila.
import { AddEquation, CustomBlending, Matrix3, OneFactor, ShaderChunk, SrcAlphaFactor, ZeroFactor, type Color, type IUniform } from 'three';

/** 1 = právě se kreslí scéna do HDR cíle Ultra; sdílený uniform pro shadery s `DISPLAY_TO_SCENE` */
export const uHdrScene: IUniform<number> = { value: 0 };

/**
 * Záře přičítaná k obrazu, barva stejná jako AdditiveBlending. Alfu cíle ale nechá být: v Ultra nese podíl zrcadlení
 * mokré země a AdditiveBlending by ho v celém obdélníku záře zmenšil, takže by na zemi zůstal tmavý klín.
 */
export const GLOW_BLENDING = {
  blending: CustomBlending, blendEquation: AddEquation, blendSrc: SrcAlphaFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
} as const;

/**
 * Nejmenší drsnost svislých skel při čtení mapy odlesků. Mapa má pět lamp těsně nad hlavou, určených pro kapoty aut
 * (SkyReflections.ts); hladké okno by je při pohledu zdola zrcadlilo jako ostrý bílý kotouč. Ve dne 0, při rozsvícených lampách 0,42.
 */
export const uPaneRough: IUniform<number> = { value: 0 };

// matice ACES z three.js (tonemapping_pars_fragment), po sloupcích
const INPUT = new Matrix3().fromArray([0.59719, 0.076, 0.0284, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777]);
const OUTPUT = new Matrix3().fromArray([1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602]);
const INPUT_INV = INPUT.clone().invert(), OUTPUT_INV = OUTPUT.clone().invert();
/** nejvyšší jas, který se ještě převádí přesně; ACES k bílé jen stoupá, takže by bílá vyšla téměř nekonečná */
const MAX_DISPLAY = 0.92;
/** o kolik zesílí část barvy nad `MAX_DISPLAY` (kotouč Slunce, blesk) */
const OVER_GAIN = 8;

type V3 = [number, number, number];
const mul = (m: Matrix3, [r, g, b]: V3): V3 => {
  const e = m.elements;
  return [e[0] * r + e[3] * g + e[6] * b, e[1] * r + e[4] * g + e[7] * b, e[2] * r + e[5] * g + e[8] * b];
};
const each = (v: V3, f: (x: number) => number): V3 => [f(v[0]), f(v[1]), f(v[2])];
const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

/** ACES jako v three.js při expozici 1 (jen pro testy převodu) */
export function acesToneMap(c: V3): V3 {
  const v = mul(INPUT, each(c, (x) => x / 0.6));
  return each(mul(OUTPUT, each(v, (x) => (x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.432951) + 0.238081))), clamp01);
}

/** lineární barva na obrazovce → barva ve scéně, ze které ji ACES znovu složí */
export function displayToScene(c: V3): V3 {
  const over = each(c, (x) => Math.max(0, x - MAX_DISPLAY) * OVER_GAIN);
  const y = each(mul(OUTPUT_INV, each(c, (x) => Math.min(MAX_DISPLAY, Math.max(0, x)))), (x) => Math.min(0.97, Math.max(0, x)));
  const v = mul(INPUT_INV, each(y, (t) => {
    const a = 1 - 0.983729 * t, b = 0.432951 * t - 0.0245786, k = 0.238081 * t + 0.000090537;
    return (b + Math.sqrt(b * b + 4 * a * k)) / (2 * a);
  }));
  return [Math.max(0, v[0] * 0.6) + over[0], Math.max(0, v[1] * 0.6) + over[1], Math.max(0, v[2] * 0.6) + over[2]];
}

/** barva mlhy: three.js ji při kreslení do cíle bere jako lineární, v přímém kreslení ji míchá až po ACES */
export function colorToScene(color: Color): Color {
  const [r, g, b] = displayToScene([color.r, color.g, color.b]);
  return color.setRGB(r, g, b);
}

const glsl = (m: Matrix3): string => `mat3(${m.elements.map((x) => x.toFixed(7)).join(', ')})`;

/** GLSL: `uniform float uHdrScene` (přidej `uHdrScene` do uniformů) a `vec3 displayToScene(vec3)` */
export const DISPLAY_TO_SCENE = /* glsl */ `
uniform float uHdrScene;
vec3 displayToScene(vec3 c) {
  if (uHdrScene < 0.5) return c;
  vec3 over = max(c - ${MAX_DISPLAY.toFixed(2)}, 0.0) * ${OVER_GAIN.toFixed(1)};
  vec3 y = clamp(${glsl(OUTPUT_INV)} * clamp(c, 0.0, ${MAX_DISPLAY.toFixed(2)}), 0.0, 0.97);
  vec3 a = 1.0 - 0.983729 * y, b = 0.432951 * y - 0.0245786, k = 0.238081 * y + 0.000090537;
  vec3 v = (b + sqrt(b * b + 4.0 * a * k)) / (2.0 * a);
  return max(${glsl(INPUT_INV)} * v * 0.6, 0.0) + over;
}`;

/**
 * Chunk `#include <display_color>` na konec `ShaderMaterial`, který zapisuje rovnou barvu pro obrazovku (sRGB, bez
 * tonemapping_fragment a colorspace_fragment). Při přímém kreslení neudělá nic (three.js definuje TONE_MAPPING),
 * při kreslení do cíle barvu převede na lineární.
 */
(ShaderChunk as unknown as Record<string, string>).display_color = /* glsl */ `
#ifndef TONE_MAPPING
  gl_FragColor.rgb = pow(max(gl_FragColor.rgb, 0.0), vec3(2.2));
#endif`;

/** 1 = v obraze Ultra je kouř nebo voda z `effects/particles.ts`; jejich krytí nese alfa (1 − krytí) a zastínění koutů se pod nimi zeslabí */
export const uParticleCover = { value: 0 };

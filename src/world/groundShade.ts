// Zastínění země zástavbou (#206): stínová mapa sahá jen desítky metrů kolem hráče, dál by ulice, dvory a paty
// domů byly stejně světlé jako volné náměstí. Worker proto k textuře země přidá do alfa kanálu podíl volné oblohy:
// rozmazaný plán budov (vážený výškou). Shader jím tlumí okolní světlo všude a přímé světlo tam, kde není stínová mapa.
import type { Rect } from './groundPaint';

/**
 * Okolí, které zemi stíní (m). Uprostřed ulice široké 20 m tak vychází volná asi polovina oblohy jako mezi skutečnými
 * domy vysokými 20 m, u paty domu na volném náměstí také polovina.
 */
export const SHADE_RADIUS = 34;
/** výška domu, od které stíní plně (m) */
const FULL_HEIGHT = 14;
/** nejvýš tato část okolního světla se mezi domy ztratí (odrazy od fasád a v noci lampy zbytek vrátí, chodník zůstane čitelný) */
const AMBIENT_LOSS = 0.25;
/**
 * Přímé světlo mimo stínovou mapu: osluněný podíl země = exp(−k · zastavěnost · cotg výšky Slunce). V ulici stejně
 * široké, jako jsou domy vysoké, vychází za letního poledne (63°) polovina, za zimního (16,5°) skoro nic.
 */
const SUN_K = 2.7;
/** k · cotg výšky Slunce pro shader (uShadeK, stejné pro celý snímek) */
export const shadeSlope = (sinElev: number): number => (SUN_K * Math.sqrt(Math.max(0, 1 - sinElev * sinElev))) / Math.max(sinElev, 0.05);
export const sunlitShare = (shut: number, sinElev: number): number => Math.exp(-shut * shadeSlope(sinElev));

export interface ShadeBuilding { p: ArrayLike<number>; holes?: ArrayLike<number>[]; h: number }
type Ctx2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

/** plán budov n × n px: černá = volno, bílá = dům vyšší než FULL_HEIGHT (čte se červený kanál) */
export function paintMask(g: Ctx2D, rect: Rect, n: number, buildings: Iterable<ShadeBuilding>): void {
  const sx = n / (rect.maxX - rect.minX), sz = n / (rect.maxZ - rect.minZ);
  const ring = (p: ArrayLike<number>) => {
    g.moveTo((p[0] - rect.minX) * sx, (p[1] - rect.minZ) * sz);
    for (let i = 2; i < p.length; i += 2) g.lineTo((p[i] - rect.minX) * sx, (p[i + 1] - rect.minZ) * sz);
    g.closePath();
  };
  g.fillStyle = '#000';
  g.fillRect(0, 0, n, n);
  // části jednoho domu se překrývají: platí nejvyšší
  g.globalCompositeOperation = 'lighten';
  for (const b of buildings) {
    const v = Math.round(255 * Math.min(1, b.h / FULL_HEIGHT));
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.beginPath();
    ring(b.p);
    for (const h of b.holes ?? []) ring(h);
    g.fill('evenodd');
  }
  g.globalCompositeOperation = 'source-over';
}

/** klouzavý průměr s poloměrem r px po řádcích, výsledek transponovaný (dvě volání = obě osy) */
function blurRows(src: Float32Array, dst: Float32Array, n: number, r: number): void {
  const k = 1 / (2 * r + 1);
  for (let y = 0; y < n; y++) {
    const o = y * n;
    let sum = src[o] * (r + 1);
    for (let i = 1; i <= r; i++) sum += src[o + Math.min(i, n - 1)];
    for (let x = 0; x < n; x++) {
      dst[x * n + y] = sum * k;
      sum += src[o + Math.min(x + r + 1, n - 1)] - src[o + Math.max(x - r, 0)];
    }
  }
}

/** podíl volné oblohy 0–1 z plánu budov (RGBA n × n): 1 = volná plocha, 0 = obklopeno domy */
export function openSky(mask: ArrayLike<number>, n: number, pxPerMetre: number): Float32Array<ArrayBuffer> {
  const a = new Float32Array(n * n), b = new Float32Array(n * n);
  for (let i = 0; i < a.length; i++) a[i] = mask[i * 4] / 255;
  // dva průchody průměru ≈ hladký (trojúhelníkový) úbytek
  const r = Math.max(1, Math.round((SHADE_RADIUS * pxPerMetre) / 2));
  for (let pass = 0; pass < 2; pass++) { blurRows(a, b, n, r); blurRows(b, a, n, r); }
  for (let i = 0; i < a.length; i++) a[i] = 1 - Math.min(1, Math.max(0, a[i]));
  return a;
}

/** zapíše podíl volné oblohy (n × n) do alfa kanálu textury px × px (bilineárně), případně jen do jejího dílku od bodu [ox, oy] textury `whole` × `whole` */
export function writeAlpha(rgba: Uint8Array | Uint8ClampedArray, px: number, open: Float32Array, n: number, whole = px, ox = 0, oy = 0): void {
  const k = n / whole, row = new Float32Array(n);
  const x0 = new Int32Array(px), x1 = new Int32Array(px), fx = new Float32Array(px);
  const at = (i: number) => Math.min(n - 1, Math.max(0, (i + 0.5) * k - 0.5));
  for (let x = 0; x < px; x++) { const u = at(ox + x); x0[x] = u; x1[x] = Math.min(n - 1, x0[x] + 1); fx[x] = u - x0[x]; }
  for (let y = 0; y < px; y++) {
    const v = at(oy + y), j = Math.floor(v), f = v - j, o0 = j * n, o1 = Math.min(n - 1, j + 1) * n;
    for (let i = 0; i < n; i++) row[i] = 255 * (open[o0 + i] + (open[o1 + i] - open[o0 + i]) * f) + 0.5;
    for (let x = 0, o = y * px * 4 + 3; x < px; x++, o += 4) { const a = row[x0[x]]; rgba[o] = a + (row[x1[x]] - a) * fx[x]; }
  }
}

/**
 * GLSL za `#include <aomap_fragment>`: `open` = výraz s podílem volné oblohy. Uvnitř stínové mapy tlumí jen okolní
 * světlo (stín domů je skutečný), k jejímu okraji a za ním i přímé. Materiál potřebuje uniform uShadeK.
 */
export const groundShadeGlsl = (open: string): string => `
{
  float shut = 1.0 - clamp(${open}, 0.0, 1.0);
  float away = 1.0;
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
#ifdef CASCADES
  // Ultra: skutečné stíny domů sahají až na kraj vzdálené mapy
  vec2 se = min(vDirectionalShadowCoord[2].xy, 1.0 - vDirectionalShadowCoord[2].xy);
#else
  vec2 se = min(vDirectionalShadowCoord[0].xy, 1.0 - vDirectionalShadowCoord[0].xy);
#endif
  away = 1.0 - smoothstep(0.0, 0.1, min(se.x, se.y)) * directionalLightShadows[0].shadowIntensity;
#endif
  reflectedLight.indirectDiffuse *= 1.0 - ${AMBIENT_LOSS.toFixed(2)} * shut;
  reflectedLight.indirectSpecular *= 1.0 - ${AMBIENT_LOSS.toFixed(2)} * shut;
#if NUM_DIR_LIGHTS > 0
  reflectedLight.directDiffuse *= mix(1.0, exp(-uShadeK * shut), away);
#endif
}`;

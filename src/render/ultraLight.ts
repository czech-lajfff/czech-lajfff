// Rozdíl přímého a okolního světla v Ultra: teplejší a silnější Slunce, čitelný neutrální stín, teplý odraz od
// osluněné země a fasád. Sky a Weather nastavují světla každý snímek pro všechny úrovně stejně, proto se úprava dělá
// těsně před kreslením a hned po něm se vrátí.
import { Color, MathUtils } from 'three';
import type { DirectionalLight, HemisphereLight } from 'three';

export interface LightGain { sun: number; sunTint: readonly [number, number, number]; sky: number; skyTint: readonly [number, number, number]; bounce: readonly [number, number, number] }

/** plný účinek za jasného dne; pod mraky a v noci se plynule ztrácí */
const CLEAR: LightGain = { sun: 1.45, sunTint: [1.03, 0.985, 0.9], sky: 1.14, skyTint: [1.02, 1, 0.94], bounce: [1.4, 1.22, 0.98] };

/** nízké Slunce: stín pokrývá celou ulici a světlo oblohy nesmí ubýt; Slunce je teplejší a stín proti němu chladnější */
const LOW: Pick<LightGain, 'sky' | 'sunTint' | 'skyTint'> = { sky: 1.2, sunTint: [1.14, 0.97, 0.78], skyTint: [0.95, 1, 1.06] };

/** k = 0–1: jak moc Slunce scénu ovládá (viditelnost Slunce × den); low = 0–1 nízké Slunce, kdy je většina ulice ve stínu */
export function lightGain(k: number, low = 0): LightGain {
  const m = (x: number): number => MathUtils.lerp(1, x, MathUtils.clamp(k, 0, 1));
  const t = (c: readonly [number, number, number], d = c): [number, number, number] => [m(MathUtils.lerp(c[0], d[0], low)), m(MathUtils.lerp(c[1], d[1], low)), m(MathUtils.lerp(c[2], d[2], low))];
  return { sun: m(CLEAR.sun), sunTint: t(CLEAR.sunTint, LOW.sunTint), sky: m(MathUtils.lerp(CLEAR.sky, LOW.sky, low)), skyTint: t(CLEAR.skyTint, LOW.skyTint), bounce: t(CLEAR.bounce) };
}

/**
 * Modrá hodina 0–1 podle výšky Slunce ve stupních. Oko se přizpůsobí rozsvícenému městu, proto okolní světlo ustoupí
 * a okna, lampy a stánky vyniknou; do tmy se úprava zase ztratí, noční obraz zůstává.
 */
export const blueHour = (elevation: number): number => MathUtils.smoothstep(elevation, -13, -8) * (1 - MathUtils.smoothstep(elevation, -4, -1.5));

/** kolik světla oblohy v modré hodině zůstane */
export const blueSky = (blue: number): number => 1 - BLUE_DIM * MathUtils.clamp(blue, 0, 1);

/** druhá část modré hodiny (0–1): po 16.25 na Štědrý den (Slunce −3,6°), naplno od 16.40, obloha i barvy zjemní, aby modř nepřešla do kobaltu */
export const blueLate = (elevation: number): number => 1 - MathUtils.smoothstep(elevation, -5.5, -3.7);
/** `blueLate` pro shadery: podle něj na sněhu mostovky chladne světlo mezi lucernami */
export const lateUniform = { value: 0 };
/** `blueLate` jen v modré hodině, v noci zase 0: teplé světlo luceren tehdy na modrém sněhu vychází růžově, proto ho ubude */
export const duskUniform = { value: 0 };

const BOUNCE = new Color();
/** O kolik v modré hodině ustoupí světlo oblohy. Víc ne: zem a lidé nemají jiné světlo, zatímco průčelí svítí i reflektory. */
const BLUE_DIM = 0.12;
const tint = (color: Color, [r, g, b]: readonly [number, number, number]): Color => color.setRGB(color.r * r, color.g * g, color.b * b);

/**
 * Pod mraky nechává `Weather` přímému světlu 6 % síly. Na matných plochách to nevadí, ale hladká střecha, mokrá zem nebo
 * lak z něj udělají ostrý odlesk Slunce, které není vidět. V Ultra proto přímé světlo zmizí celé.
 * visible = viditelnost Slunce nebo Měsíce 0–1; vrací podíl, který z přímého světla zůstane.
 */
export const directShare = (visible: number): number => {
  const v = MathUtils.clamp(visible, 0, 1);
  return v * MathUtils.smoothstep(v, 0, 0.1) / (0.06 + 0.94 * v);
};

/** upraví světla na jeden snímek; vrácená funkce je vrátí. `fill` = světlo odražené od nasvícených průčelí v okolí */
export function applyUltraLight(sun: DirectionalLight, hemi: HemisphereLight, k: number, low = 0, visible = 1, snow = 0, blue = 0, fill?: Color): () => void {
  const g = lightGain(k, low), keep = { sun: sun.intensity, hemi: hemi.intensity, sunColor: sun.color.clone(), sky: hemi.color.clone(), ground: hemi.groundColor.clone() };
  sun.intensity *= g.sun * directShare(visible);
  tint(sun.color, g.sunTint);
  hemi.intensity *= g.sky * blueSky(blue);
  tint(hemi.color, g.skyTint);
  tint(hemi.groundColor, g.bounce);
  // sníh vrací světlo zpátky nahoru: zdi, podhledy a tváře nad ním nejsou zespodu tmavé
  if (snow > 0) hemi.groundColor.lerp(BOUNCE.copy(hemi.color).multiplyScalar(0.8), 0.85 * snow);
  if (fill && hemi.intensity > 0) {
    BOUNCE.copy(fill).multiplyScalar(1 / hemi.intensity);
    hemi.color.add(BOUNCE);
    hemi.groundColor.add(BOUNCE.multiplyScalar(0.6));
  }
  return () => {
    sun.intensity = keep.sun;
    hemi.intensity = keep.hemi;
    sun.color.copy(keep.sunColor);
    hemi.color.copy(keep.sky);
    hemi.groundColor.copy(keep.ground);
  };
}

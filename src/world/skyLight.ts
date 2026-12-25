import * as THREE from 'three';

/**
 * Světlo podle výšky Slunce (#206): přímé světlo slábne a červená průchodem atmosférou, okolní světlo a barvy oblohy
 * se plynule mění mezi snímky tabulky. Bez skoků: nikde se nepřepíná podle prahu.
 */

const RAD = Math.PI / 180;
/** útlum na jednu vzduchovou hmotu (červená, zelená, modrá) */
const EXTINCTION = [0.075, 0.12, 0.22];
/** přímé světlo Slunce vysoko na obloze */
export const SUN_PEAK = 2.4;

/** kolikrát víc atmosféry paprsek projde než ze zenitu (Kasten a Young 1989), u obzoru 38 */
export function airMass(elevDeg: number): number {
  const e = Math.max(elevDeg, -0.5);
  return 1 / (Math.sin(Math.max(e, 0) * RAD) + 0.50572 * (e + 6.07995) ** -1.6364);
}

/**
 * Přímé světlo Slunce: barva (nejsilnější složka 1) a síla. Útlum je umocněný na 0,6, jako by se oko přizpůsobilo šeru;
 * pod obzorem (kotouč zapadne mezi +0,3° a −0,6°) je nula, směr se tedy nikdy nemusí měnit skokem.
 */
export function sunLight(elevDeg: number, out: THREE.Color): number {
  const m = airMass(elevDeg) - 1;
  const [r, g, b] = EXTINCTION.map((k) => Math.exp(-k * m));
  // sytost tlumená: okolní oblohu slunce u obzoru nikdy neobarví dočista do červena
  out.setRGB(1, 0.91 * (g / r) ** 0.55, 0.76 * (b / r) ** 0.5);
  return SUN_PEAK * (0.2126 * r + 0.7152 * g + 0.0722 * b) ** 0.6 * THREE.MathUtils.smoothstep(elevDeg, -0.6, 0.6);
}

/** přímé světlo úplňku vysoko na obloze (oko přizpůsobené tmě, skutečnost je 400 000× slabší než Slunce) */
export const MOON_PEAK = 0.6;
const MOON_TINT = new THREE.Color('#b4c6f2');
/**
 * Měsíční světlo: barva a síla. `moon` = 0–1 z `moonLight` (src/city/moon.ts). Přidává se až po setmění (Slunce −4° až −9°),
 * přímé světlo Slunce je v tu dobu dávno nulové, takže směr hlavního světla se změní neviditelně.
 */
export function moonDirect(sunElevDeg: number, moon: number, out: THREE.Color): number {
  out.copy(MOON_TINT);
  // u úzkého srpku by stíny nebyly vidět: nekreslí se pro něj ani stínový průchod
  return MOON_PEAK * Math.max(0, moon * 1.03 - 0.03) * (1 - THREE.MathUtils.smoothstep(sunElevDeg, -9, -4));
}

interface Key {
  /** výška Slunce ve stupních */
  e: number;
  /** zenit, obzor, záře nad Sluncem u obzoru a její síla */
  top: string; horizon: string; glow: string; glowK: number;
  /** okolní světlo shora, odraz od země a fasád, síla */
  sky: string; bounce: string; ambient: number;
}
/** tabulka podle výšky Slunce; mezi řádky se míchá v lineárním prostoru */
export const SKY_KEYS: readonly Key[] = [
  // noc nad městem: záře lamp drží oblohu i ulice nad černou, u obzoru je teplá (i barva oparu nad vzdálenými čtvrtěmi)
  { e: -18, top: '#060a16', horizon: '#302a29', glow: '#4f6283', glowK: 0, sky: '#8f9bbd', bounce: '#6b5c4c', ambient: 1.1 },
  // astronomický soumrak: v Praze kolem slunovratu Slunce níž než 16,5° neklesne, severní obzor tedy celou noc nezhasne
  { e: -16, top: '#070b17', horizon: '#2f2b2d', glow: '#4f6283', glowK: 0.22, sky: '#8f9cbf', bounce: '#695b4d', ambient: 1.1 },
  { e: -12, top: '#091026', horizon: '#2d2f3e', glow: '#62708f', glowK: 0.36, sky: '#8d9ec8', bounce: '#635a51', ambient: 1.12 },
  // modrá hodinka
  { e: -9, top: '#0c1634', horizon: '#2c3a5c', glow: '#8a6a74', glowK: 0.48, sky: '#8aa0d0', bounce: '#5d5856', ambient: 1.15 },
  { e: -5, top: '#1d3a70', horizon: '#65769f', glow: '#d98860', glowK: 0.7, sky: '#9db2da', bounce: '#6f6a68', ambient: 1.25 },
  // západ a zlatá hodinka
  { e: -1, top: '#3a63a0', horizon: '#b3a3a6', glow: '#f59a5c', glowK: 1, sky: '#c3c8d8', bounce: '#8d7f72', ambient: 1.4 },
  { e: 3, top: '#4a7cbc', horizon: '#dabfa2', glow: '#ffb46c', glowK: 0.9, sky: '#d6d6da', bounce: '#a59078', ambient: 1.5 },
  { e: 10, top: '#477dc4', horizon: '#ccd0cc', glow: '#ffd09a', glowK: 0.4, sky: '#dde1e6', bounce: '#b0a08a', ambient: 1.6 },
  // den
  { e: 25, top: '#417ac5', horizon: '#bfd5e8', glow: '#ffe6c4', glowK: 0, sky: '#e0e6ee', bounce: '#b3a590', ambient: 1.72 },
  { e: 60, top: '#3f78c4', horizon: '#bcd4ea', glow: '#ffe6c4', glowK: 0, sky: '#e2e8ef', bounce: '#b5a793', ambient: 1.8 },
];
const COLORS = ['top', 'horizon', 'glow', 'sky', 'bounce'] as const;
const KEYS = SKY_KEYS.map((k) => ({ ...k, ...(Object.fromEntries(COLORS.map((c) => [c, new THREE.Color(k[c])])) as Record<(typeof COLORS)[number], THREE.Color>) }));

export class SkyColors {
  readonly top = new THREE.Color();
  readonly horizon = new THREE.Color();
  readonly glow = new THREE.Color();
  readonly sky = new THREE.Color();
  readonly bounce = new THREE.Color();
  glowK = 0;
  ambient = 0;

  at(elevDeg: number): this {
    const n = KEYS.length;
    let i = 0;
    while (i < n - 2 && elevDeg > KEYS[i + 1].e) i++;
    const a = KEYS[i], b = KEYS[i + 1], t = THREE.MathUtils.clamp((elevDeg - a.e) / (b.e - a.e), 0, 1);
    for (const c of COLORS) this[c].lerpColors(a[c], b[c], t);
    this.glowK = a.glowK + (b.glowK - a.glowK) * t;
    this.ambient = a.ambient + (b.ambient - a.ambient) * t;
    return this;
  }
}

const bx = new THREE.Vector3(), by = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), dv = new THREE.Vector3();
/**
 * Posune střed stínové kamery `center` k `focus` jen o celé texely v rovině kolmé ke světlu (`dir` = směr ke světlu),
 * jinak by se okraje stínů při chůzi chvěly. Krok se počítá od minulého středu, ne od počátku světa: pomalé otáčení
 * světla tak mřížku u hráče nerozhýbe.
 */
export function snapShadow(center: THREE.Vector3, focus: THREE.Vector3, dir: THREE.Vector3, texel: number): void {
  dv.subVectors(focus, center);
  if (dv.lengthSq() > 200 * 200) { center.copy(focus); return; }
  // stejná osnova jako Matrix4.lookAt stínové kamery
  bx.crossVectors(UP, dir);
  if (bx.lengthSq() < 1e-8) bx.set(1, 0, 0);
  bx.normalize();
  by.crossVectors(dir, bx);
  const sx = Math.round(dv.dot(bx) / texel) * texel, sy = Math.round(dv.dot(by) / texel) * texel, sz = dv.dot(dir);
  center.addScaledVector(bx, sx).addScaledVector(by, sy).addScaledVector(dir, sz);
}

/** rozsvícená světla vozidel 0–1: šero a noc, v mlze aspoň 0,6 */
export const vehicleLights = (night: number, fog: boolean): number => Math.max(night, fog ? 0.6 : 0);

/** síla stínů ze stínové mapy podle výšky hráče nad zemí (m): vyhlídky a věže mají plné, letadlo od 130 m žádné */
export const shadowStrength = (height: number): number => 1 - THREE.MathUtils.smoothstep(height, 90, 130);

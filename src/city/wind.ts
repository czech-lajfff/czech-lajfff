// Vítr v poryvech a jeho účinky (čistá logika): okamžitá rychlost mezi průměrem a nárazy, snos letadla a lodí, vlny.

/** plynulý šum 0–1 v čase (součet sinusovek s nesoudělnými periodami 5 až 23 s) */
const wobble = (t: number): number => 0.5 + (Math.sin(t * 0.27) + Math.sin(t * 0.61 + 1.3) * 0.7 + Math.sin(t * 1.17 + 4.1) * 0.4) / 4.2;

/** okamžitá rychlost v m/s: většinu času kolem průměru, občas náraz až k `gust` */
export function windAt(t: number, mean: number, gust: number): number {
  const w = wobble(t);
  return mean * (0.75 + 0.35 * w) + Math.max(0, gust - mean) * w ** 4;
}

/** slabý vítr (do 3 m/s) s vozidly nehne */
const push = (v: number): number => Math.max(0, v - 3);
/** snos letadla v m/s: roste od země do 40 m výšky (u dráhy přistání neztíží) */
export const planeDrift = (wind: number, height: number): number => push(wind) * 0.5 * Math.max(0, Math.min(1, height / 40));
/** rychlost kývání letadla v poryvech v rad/s */
export const turbulence = (t: number, wind: number, height: number): number => Math.sin(t * 1.9) * Math.sin(t * 0.83 + 2) * push(wind) * 0.011 * Math.max(0, Math.min(1, height / 40));
/** snos lodi v m/s */
export const boatDrift = (wind: number): number => push(wind) * 0.05;
/** výška houpání lodi na vlnách v metrech */
export const boatBob = (wind: number): number => 0.05 + Math.min(16, wind) * 0.008;
/** bílé čepičky na vlnách 0–1 (od zhruba 9 m/s) */
export const whitecaps = (wind: number): number => Math.max(0, Math.min(1, (wind - 8) / 9));
/** Svislá výchylka na hřebeni cizí brázdy (m), nulová mimo hřeben. */
export const wakeBob = (t: number, strength: number): number => strength > 0 ? strength * Math.sin(t * 3.2) * 0.13 : 0;

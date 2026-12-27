// Doporučení nastavení z naměřených hodnot. Čistá logika, testy tests/unit/benchmark.test.ts.
import { FAST_MS } from '../core/autoQuality';
import { PART_IDS, readParts, sameParts, type UltraPart } from '../settings/graphicsParts';
import { matchPreset, QUALITY_PRESETS, type GraphicsSettings, type Quality } from '../settings/Settings';
import { loadMs, type Load, type Summary } from './stats';

export type Goal = 30 | 60 | 'max';
export const GOALS: readonly Goal[] = [30, 60, 'max'];

export interface Measured {
  /** zátěž předvoleb v nejnáročnější scéně */
  levels: Partial<Record<Quality, Load>>;
  /** o kolik ms ubere vypnutí prvku Ultra (procesor a karta zvlášť) */
  parts: Partial<Record<UltraPart, Load>>;
}

/** Cílové FPS; vyšší, než displej ukáže, nemá smysl. */
export const targetFps = (goal: Goal, refresh: number): number => Math.min(goal === 'max' ? refresh : goal, refresh);

/** Vejít se má i s rezervou: zátěž snímku kolísá a prohlížeč něco spotřebuje sám. */
const HEADROOM = 0.85;
export const budgetMs = (goal: Goal, refresh: number): number => (1000 / targetFps(goal, refresh)) * HEADROOM;
/** úspory se nesčítají beze zbytku */
const OVERLAP = 0.85;
/** co je vidět nejvíc, se vypíná až nakonec */
const VALUE: Record<UltraPart, number> = {
  antialias: 3, ao: 2, reflections: 2, air: 2, bloom: 2, grade: 3, fineShadows: 3, facades: 3, landmarks: 3, ground: 3, street: 2,
  interiors: 1, clouds: 2, water: 3, trees: 3, grass: 1, snow: 2, people: 3, cars: 2, transit: 2,
};
/** s víc vypnutými prvky už je věrnější běžná vysoká úroveň */
const MAX_OFF = 12;
const LADDER: readonly Quality[] = ['ultra', 'high', 'medium', 'low'];
/**
 * Ultra nad touto násobností rozpočtu: vypínání prvků ji pod cíl nedostane.
 * `holds` připouští p95 do 1,6 periody, tedy asi 1,88× rozpočtu. Nejvýš 12 prvků s překryvem 0,85
 * zřídka zkrátí snímek na třetinu. Ceny z tak dlouhých snímků se navíc po odečtení tváří, že osekaná
 * Ultra rozpočet splní, i když Vysoká už cíl drží.
 */
export const ULTRA_HOPELESS = 3;
export const hopelessUltra = (ultra: Load | undefined, budget: number): boolean => !!ultra && loadMs(ultra) > budget * ULTRA_HOPELESS;
/** Ceny prvků má smysl měřit, jen když Ultra cíl na papíře nedrží a ještě není beznadějně pomalá. V úplném testu i když drží, kvůli seznamu. */
export const worthMeasuringParts = (ultra: Load | undefined, budget: number, full: boolean): boolean =>
  !!ultra && !hopelessUltra(ultra, budget) && (full || loadMs(ultra) > budget);

const strippedUltra = (g: GraphicsSettings): boolean => g.ultraEffects && g.ultraOff.length > 0;
const sameGraphics = (a: GraphicsSettings, b: GraphicsSettings): boolean =>
  a.ultraEffects === b.ultraEffects && a.pixelRatio === b.pixelRatio && a.shadows === b.shadows && sameParts(a.ultraOff, b.ultraOff);

/** Postupné kroky od nejlepšího obrazu k nejlehčímu; doporučení je první, které se vejde, další slouží po neúspěšném ověření. */
export function ladder(m: Measured, budget: number): { graphics: GraphicsSettings; load: Load }[] {
  const steps: { graphics: GraphicsSettings; load: Load }[] = [], ultra = m.levels.ultra;
  if (ultra) {
    const preset = QUALITY_PRESETS.ultra, off: UltraPart[] = [];
    let load = { ...ultra };
    steps.push({ graphics: { ...preset, autoResolution: false }, load: { ...load } });
    if (!hopelessUltra(ultra, budget)) {
      const left = PART_IDS.filter((id) => m.parts[id]);
      while (left.length && off.length < MAX_OFF) {
        // brzdí to, co je pomalejší; úspora na druhé straně by snímek nezkrátila
        const gain = (id: UltraPart): number => loadMs(load) - loadMs({ cpu: load.cpu - m.parts[id]!.cpu, gpu: load.gpu - m.parts[id]!.gpu });
        const best = left.reduce((a, b) => (gain(b) / VALUE[b] > gain(a) / VALUE[a] ? b : a));
        if (gain(best) < 0.1) break;
        left.splice(left.indexOf(best), 1);
        off.push(best);
        const cost = m.parts[best]!;
        load = { cpu: load.cpu - cost.cpu * OVERLAP, gpu: load.gpu - cost.gpu * OVERLAP };
        steps.push({ graphics: { ...preset, autoResolution: false, ultraOff: readParts(off) }, load: { ...load } });
      }
      // osekaná Ultra, která se stejně nevejde, jen zdržuje ověřování
      if (loadMs(load) > budget) steps.length = 1;
    }
  }
  for (const level of LADDER.slice(1)) if (m.levels[level]) steps.push({ graphics: { ...QUALITY_PRESETS[level] }, load: m.levels[level]! });
  const low = steps[steps.length - 1];
  if (low && m.levels.low) steps.push({ graphics: { ...low.graphics, pixelRatio: 0.75, pedDensity: 0.2, trafficCars: 10 }, load: { cpu: low.load.cpu * 0.95, gpu: low.load.gpu * 0.7 } });
  return steps;
}

export function recommend(steps: readonly { load: Load }[], budget: number): number {
  const i = steps.findIndex((s) => loadMs(s.load) <= budget);
  return i < 0 ? steps.length - 1 : i;
}

/** Drží naměřená trasa cíl? 5 % snímků smí být delších, displej s jinou obnovou snímky rozhází. */
export const holds = (s: Summary, fps: number): boolean => s.frames > 0 && s.fps >= fps * 0.93 && s.p95 <= (1000 / fps) * 1.6;

/** pod tolika FPS nemá ani 30 FPS rezervu; stejnou mez používá režim Auto */
const AUTO_RESERVE_FPS = 1000 / FAST_MS;

/**
 * Nabídnout k doporučení i režim Auto? Ten drží 30 FPS: pomůže, když doporučená sestava 30 nemá s rezervou, nebo když
 * při cíli 30 nedrží či měření kolísalo. Cíl 60 na stroji s rezervou nad 30 FPS Auto nepřiblíží.
 */
export const suggestAuto = ({ goal, held, unsteady, route }: { goal: Goal; held: boolean; unsteady: boolean; route: Pick<Summary, 'fps'> }): boolean =>
  route.fps < AUTO_RESERVE_FPS || (goal === 30 && (!held || unsteady));

/** Úroveň do nastavení: přesná předvolba, jinak vlastní. Automatické rozlišení se u Ultra po měření zase zapne. */
export function finished(g: GraphicsSettings): GraphicsSettings & { quality: Quality | 'custom' } {
  const graphics = { ...g, autoResolution: g.ultraEffects };
  return { ...graphics, quality: matchPreset(graphics) };
}

/** Nejvyšší běžná úroveň, jejíž změřené hodnoty splňují `holds`. */
export function highestHolding(levels: Partial<Record<Quality, Summary>>, target: number): Quality | null {
  for (const q of LADDER) if (levels[q] && holds(levels[q]!, target)) return q;
  return null;
}

export interface AdviceIn {
  measured: Measured;
  levels: Partial<Record<Quality, Summary>>;
  /** v rychlém režimu mají nižší úrovně jen nejnáročnější scénu */
  full: Partial<Record<Quality, boolean>>;
  budget: number;
  target: number;
  tries: number;
}

export interface Verified {
  graphics: GraphicsSettings;
  route: Summary;
}

export interface AdvicePick {
  graphics: GraphicsSettings;
  held: boolean;
  route: Summary;
  /** `route` je z ověření celé trasy, ne jen z nejnáročnější scény rychlého režimu */
  routeFull: boolean;
}

export type AdviceMove = { verify: GraphicsSettings; pick?: undefined } | { pick: AdvicePick; verify?: undefined };

const presetOf = (q: Quality): GraphicsSettings => ({ ...QUALITY_PRESETS[q], autoResolution: false });
const verifiedOf = (verified: readonly Verified[], g: GraphicsSettings): Verified | undefined => verified.find((v) => sameGraphics(v.graphics, g));

const pickMeasured = (q: Quality, input: AdviceIn): AdvicePick => ({
  graphics: presetOf(q), held: holds(input.levels[q]!, input.target), route: input.levels[q]!, routeFull: !!input.full[q],
});

const pickFastest = (input: AdviceIn, verified: readonly Verified[]): AdvicePick => {
  let best: AdvicePick | null = null;
  for (const q of LADDER) {
    const s = input.levels[q];
    if (!s?.frames) continue;
    const prev = verifiedOf(verified, presetOf(q));
    // u ověřené úrovně platí výsledek z trasy, ne lepší číslo z dřívějšího měření
    const cand = prev
      ? { graphics: prev.graphics, held: holds(prev.route, input.target), route: prev.route, routeFull: true }
      : pickMeasured(q, input);
    if (!best || cand.route.fps > best.route.fps) best = cand;
  }
  for (const v of verified) {
    if (!best || v.route.fps > best.route.fps) best = { graphics: v.graphics, held: holds(v.route, input.target), route: v.route, routeFull: true };
  }
  const pick = best ?? { graphics: presetOf('low'), held: false, route: { frames: 0, fps: 0, low1: 0, p50: 0, p95: 0, p99: 0, cpu: 0, gpu: 0 }, routeFull: false };
  return { ...pick, held: false };
};

/**
 * Další návrh k ověření, nebo konečné doporučení.
 * Ověřený návrh, který cíl drží, vyhraje. Po neúspěchu osekané Ultra se další osekaná nezkouší.
 * Když některá změřená úroveň cíl drží, doporučení nesmí být horší. Když nic nedrží, vyhraje nejrychlejší změřená.
 */
export function nextAdvice(input: AdviceIn, verified: readonly Verified[]): AdviceMove {
  const { measured, levels, budget, target, tries } = input;
  const steps = ladder(measured, budget);
  const holding = highestHolding(levels, target);
  const last = verified[verified.length - 1];

  if (last && holds(last.route, target)) return { pick: { graphics: last.graphics, held: true, route: last.route, routeFull: true } };

  if (!verified.length) {
    if (tries <= 0) {
      if (holding) return { pick: pickMeasured(holding, input) };
      return { pick: pickFastest(input, verified) };
    }
    const i = recommend(steps, budget);
    let graphics = i >= 0 ? steps[i].graphics : presetOf('low');
    if (holding) {
      const paper = finished(graphics);
      const regular = paper.quality !== 'custom' ? paper.quality : paper.ultraEffects ? 'ultra' : 'low';
      if (!paper.ultraEffects && LADDER.indexOf(regular) > LADDER.indexOf(holding)) graphics = presetOf(holding);
    }
    return { verify: graphics };
  }

  if (holding) {
    for (const q of LADDER) {
      if (!levels[q] || !holds(levels[q]!, target)) continue;
      const g = presetOf(q), prev = verifiedOf(verified, g);
      if (prev) {
        if (holds(prev.route, target)) return { pick: { graphics: prev.graphics, held: true, route: prev.route, routeFull: true } };
        continue;
      }
      if (verified.length < tries) return { verify: g };
      // bez dalšího pokusu: nejvyšší úroveň, která podle měření drží a ověření ji nevyvrátilo
      return { pick: pickMeasured(q, input) };
    }
    // ověření na trase vyvrátilo všechny úrovně, které podle měření držely
  }

  if (verified.length < tries) {
    const skipStrip = verified.some((v) => strippedUltra(v.graphics));
    const lastLoad = last ? steps.find((s) => sameGraphics(s.graphics, last.graphics))?.load : undefined;
    const next = steps.find((s) => {
      if (verifiedOf(verified, s.graphics)) return false;
      if (skipStrip && strippedUltra(s.graphics)) return false;
      if (holding && !s.graphics.ultraEffects) {
        const q = finished(s.graphics).quality;
        if (q !== 'custom' && LADDER.indexOf(q) > LADDER.indexOf(holding)) return false;
      }
      return !lastLoad || loadMs(s.load) < loadMs(lastLoad) * 0.9 || !s.graphics.ultraEffects;
    });
    if (next) return { verify: next.graphics };
  }

  const heldVerified = verified.find((v) => holds(v.route, target));
  if (heldVerified) return { pick: { graphics: heldVerified.graphics, held: true, route: heldVerified.route, routeFull: true } };
  return { pick: pickFastest(input, verified) };
}

/** Projít `nextAdvice` s daným ověřením; testy i Runner. */
export function settleAdvice(input: AdviceIn, verify: (g: GraphicsSettings) => Summary): AdvicePick {
  const verified: Verified[] = [];
  for (let n = 0; n < input.tries; n++) {
    const move = nextAdvice(input, verified);
    if (move.pick) return move.pick;
    if (!move.verify) return pickFastest(input, verified);
    verified.push({ graphics: move.verify, route: verify(move.verify) });
  }
  const last = nextAdvice(input, verified);
  return last.pick ?? pickFastest(input, verified);
}

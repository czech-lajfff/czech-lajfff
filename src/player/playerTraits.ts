// Výška, stavba těla a rysy obličeje hráče. Ukládají se jako jeden krátký text, na každou vlastnost znak 0–k (0–20) v pořadí TRAITS;
// neutrální konec se vynechá a vzhled bez úprav text nemá. Pořadí ani rozsah vlastností se nesmí změnit, jsou v uložených postupech;
// nová smí přibýt jen na konec a celkem se jich do 24 znaků, které propustí server společné procházky, vejde 24.
// Čistá logika bez three.js; meze jsou jen takové, ve kterých podrobný model zůstává bez vad.
import { BODIES } from '../people/archetypes';
import type { FaceShape } from '../people/ultra/UltraFigure';

export const TRAITS = ['stature', 'width', 'height', 'jaw', 'chin', 'cheeks', 'nose', 'noseWidth', 'noseLength', 'lips', 'brows', 'lids', 'age', 'recede', 'volume', 'build'] as const;
export type Trait = (typeof TRAITS)[number];
export type Traits = Readonly<Record<Trait, number>>;
/** Kouty a pleš se nenabízejí ani nekreslí, dokud na nich vlasy podrobných postav nesedí (#1603); uložená hodnota zůstává. */
export const RECEDE_READY: boolean = false;
/** vlastnosti 0–10, ostatní jsou −10 až 10 a 0 je běžná podoba */
const ONE_SIDED: ReadonlySet<Trait> = new Set(['lids', 'age', 'recede']);
export const traitRange = (k: Trait): readonly [number, number] => (ONE_SIDED.has(k) ? [0, 10] : [-10, 10]);

export function readTraits(text: string | undefined): Traits {
  const out = {} as Record<Trait, number>;
  TRAITS.forEach((k, i) => {
    const at = text?.[i], [min, max] = traitRange(k), v = at === undefined ? 0 : parseInt(at, 36) + min;
    out[k] = Math.min(max, Math.max(min, v));
  });
  return out;
}
/** `undefined` = běžná podoba */
export function writeTraits(t: Traits): string | undefined {
  const all = TRAITS.map((k) => { const [min, max] = traitRange(k); return Math.min(max, Math.max(min, Math.round(t[k]))) - min; });
  while (all.length && all[all.length - 1] + traitRange(TRAITS[all.length - 1])[0] === 0) all.pop();
  return all.length ? all.map((v) => v.toString(36)).join('') : undefined;
}
/** platný text v jediném zápisu, nebo nic; delší text z novější verze se zkrátí */
export const cleanTraits = (x: unknown): string | undefined => (typeof x === 'string' && x.length <= 24 && /^[0-9a-k]+$/.test(x) ? writeTraits(readTraits(x)) : undefined);
export const withTrait = (text: string | undefined, k: Trait, v: number): string | undefined => writeTraits({ ...readTraits(text), [k]: v });

type Who = { body: string; hair: string; traits?: string };
const bodyOf = (l: Who) => BODIES.find((b) => b.id === l.body) ?? BODIES[0];
const cropped = (l: Who) => l.hair === 'short' || l.hair === 'crop';
/** Projeví se vlastnost u tohoto těla a účesu? Senioři mají vrásky v textuře, kouty mají jen krátce ostříhaní muži. */
export function traitFits(l: Who, k: Trait): boolean {
  if (k === 'age') return bodyOf(l).kind !== 'senior';
  if (k === 'volume') return cropped(l);
  if (k === 'recede') return RECEDE_READY && cropped(l) && !bodyOf(l).female;
  return true;
}

/** měřítko postavy v mezích, ve kterých tělo chodí po ulici */
export function stature(l: Who): number {
  const [min, max] = bodyOf(l).scale, s = readTraits(l.traits).stature / 10;
  return s < 0 ? 1 + (1 - min) * s : 1 + (max - 1) * s;
}
/** výška v centimetrech */
export const heightCm = (l: Who): number => Math.round(bodyOf(l).height * stature(l) * 100);

/** rysy pro podrobnou postavu; bez úprav nic, tvář pak zůstává přesně jako v datech */
export function traitFace(l: Who): Partial<FaceShape> {
  if (!l.traits) return {};
  const t = readTraits(l.traits), { female } = bodyOf(l), k = (x: Trait) => t[x] / 10;
  const out: Partial<FaceShape> = {
    // při `jaw` přesně 0 shader vynechá všechny ostatní rysy; plný rozsah nosu a rtů, který model snese, už je karikatura
    jaw: k('jaw') * (female ? 0.75 : 1) || 1e-4, chin: k('chin'), cheeks: k('cheeks') * (female ? 0.7 : 1), nose: 0.6 * k('nose'), noseWidth: k('noseWidth'), noseLength: 0.75 * k('noseLength'),
    lips: (t.lips > 0 ? 0.65 : 1) * k('lips'), width: k('width'), height: k('height'), brows: k('brows'), lids: 0.11 * k('lids'),
  };
  if (t.build) {
    out.build = k('build');
    // stavba je znát i ve tváři; vlastní tvar tváří a čelisti se k ní přičítá v mezích, které model snese
    const add = (x: number, by: number, max: number) => Math.min(max, Math.max(-max, x + by * k('build')));
    out.cheeks = add(out.cheeks!, female ? 0.4 : 0.6, female ? 0.7 : 1);
    out.jaw = add(out.jaw!, female ? 0.25 : 0.35, female ? 0.75 : 1) || 1e-4;
  }
  if (traitFits(l, 'age')) out.age = k('age');
  if (traitFits(l, 'volume')) out.volume = t.volume < 0 ? 1 + 0.55 * k('volume') : 1 + 0.8 * k('volume');
  if (traitFits(l, 'recede') && t.recede > 0) {
    // do poloviny jen kouty, dál i pleš na temeni: hluboké kouty bez ní by nechaly stát chomáč vlasů
    // čím hlubší kouty, tím blíž k lebce vlasy leží, jinak by na spáncích odstávaly
    if (t.recede <= 5) { out.recede = 0.2 + 0.04 * (t.recede - 1); out.volume = Math.min(out.volume ?? 1, 1 - 0.08 * t.recede); }
    else { out.recede = 0.45 + 0.1 * (t.recede - 6); out.crown = 0.85 + 0.0125 * (t.recede - 6); out.volume = Math.min(out.volume ?? 1, 0.6); }
  }
  return out;
}

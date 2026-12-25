import type { TKey } from '../i18n';

/** Podmínky, podle nichž se vybírá uvěřitelný případ. */
export interface EmsConditions { temp: number; month: number; hour: number; snow: boolean }

export interface EmsCheck { readonly label: TKey; readonly finding: TKey; readonly seconds: number }

export interface EmsCaseDef {
  /** text hlášení */
  readonly id: TKey;
  readonly posture: 'lie' | 'sit';
  readonly urgent: boolean;
  /** nejnižší stupeň kariéry, na kterém se případ nabízí */
  readonly rank: 1 | 2 | 3;
  readonly weight: number;
  readonly checks: readonly EmsCheck[];
  /** správné rozhodnutí po vyšetření */
  readonly transport: boolean;
  readonly when?: (c: EmsConditions) => boolean;
}

/** ČČK doporučuje věnovat kontrole dýchání u nereagujícího člověka 10 sekund. */
export const EMS_BREATHING_CHECK_SECONDS = 10;

const check = (label: TKey, finding: TKey, seconds: number): EmsCheck => ({ label, finding, seconds });
const breathingOk = check('ems.check.breathing', 'ems.find.breathingOk', EMS_BREATHING_CHECK_SECONDS);
const talk = check('ems.check.talk', 'ems.find.talkOk', 6);
const pressureOk = check('ems.check.pressure', 'ems.find.pressureOk', 12);
const sugarOk = check('ems.check.sugar', 'ems.find.sugarOk', 8);

/**
 * Smyšlené případy bez krve a bez úmrtí. Pořadí vyšetření sleduje ABCDE (docs/MISSION-EMS.md);
 * doby jsou herní zkratka jednotlivých úkonů, ne standard ani návod k léčbě.
 */
export const EMS_CASES: readonly EmsCaseDef[] = [
  { id: 'ems.fall', posture: 'lie', urgent: false, rank: 1, weight: 3, transport: true,
    checks: [talk, pressureOk, check('ems.check.limbs', 'ems.find.wrist', 10), check('ems.check.splint', 'ems.find.splinted', 14)] },
  { id: 'ems.unwell', posture: 'sit', urgent: false, rank: 1, weight: 3, transport: false,
    checks: [talk, breathingOk, check('ems.check.pressure', 'ems.find.pressureLow', 12), check('ems.check.water', 'ems.find.better', 15)] },
  { id: 'ems.sugar', posture: 'sit', urgent: false, rank: 1, weight: 2, transport: false,
    checks: [check('ems.check.talk', 'ems.find.confused', 6), check('ems.check.sugar', 'ems.find.sugarLow', 8),
      check('ems.check.glucose', 'ems.find.sugarBack', 18)] },
  { id: 'ems.ankle', posture: 'sit', urgent: false, rank: 1, weight: 2, transport: true,
    checks: [talk, check('ems.check.limbs', 'ems.find.ankle', 10), check('ems.check.splint', 'ems.find.splinted', 14)] },
  { id: 'ems.faint', posture: 'lie', urgent: false, rank: 1, weight: 2, transport: true,
    checks: [breathingOk, check('ems.check.pressure', 'ems.find.pressureLow', 12), check('ems.check.ecg', 'ems.find.ecgIrregular', 16), sugarOk] },
  { id: 'ems.ice', posture: 'lie', urgent: false, rank: 1, weight: 5, transport: true, when: c => c.temp <= 1 && (c.snow || c.month <= 2 || c.month === 12),
    checks: [talk, check('ems.check.limbs', 'ems.find.hip', 10), check('ems.check.splint', 'ems.find.splinted', 14), check('ems.check.blanket', 'ems.find.warm', 8)] },
  { id: 'ems.cold', posture: 'sit', urgent: false, rank: 1, weight: 3, transport: true, when: c => c.temp <= 3,
    checks: [talk, check('ems.check.temperature', 'ems.find.cold', 8), check('ems.check.blanket', 'ems.find.warm', 10)] },
  { id: 'ems.heat', posture: 'sit', urgent: false, rank: 1, weight: 4, transport: false, when: c => c.temp >= 26 && c.hour >= 10 && c.hour < 20,
    checks: [talk, check('ems.check.temperature', 'ems.find.hot', 8), check('ems.check.water', 'ems.find.better', 15)] },
  { id: 'ems.cyclist', posture: 'lie', urgent: false, rank: 1, weight: 3, transport: true, when: c => c.temp >= 8 && c.hour >= 6 && c.hour < 21,
    checks: [talk, breathingOk, check('ems.check.limbs', 'ems.find.collarbone', 10), check('ems.check.sling', 'ems.find.splinted', 12)] },
  { id: 'ems.sting', posture: 'sit', urgent: true, rank: 2, weight: 2, transport: true, when: c => c.month >= 5 && c.month <= 9 && c.temp >= 15,
    checks: [check('ems.check.breathing', 'ems.find.wheeze', 10), check('ems.check.pressure', 'ems.find.pressureLow', 12), check('ems.check.medicine', 'ems.find.easing', 14)] },
  { id: 'ems.breath', posture: 'sit', urgent: true, rank: 2, weight: 3, transport: true,
    checks: [check('ems.check.breathing', 'ems.find.wheeze', 10), check('ems.check.saturation', 'ems.find.saturationLow', 8), check('ems.check.oxygen', 'ems.find.easing', 16)] },
  { id: 'ems.chest', posture: 'sit', urgent: true, rank: 2, weight: 3, transport: true,
    checks: [breathingOk, check('ems.check.pressure', 'ems.find.pressureHigh', 12), check('ems.check.ecg', 'ems.find.ecgChange', 18)] },
  { id: 'ems.seizure', posture: 'lie', urgent: true, rank: 2, weight: 2, transport: true,
    checks: [breathingOk, sugarOk, check('ems.check.talk', 'ems.find.comingRound', 8)] },
  { id: 'ems.unresponsive', posture: 'lie', urgent: true, rank: 3, weight: 3, transport: true,
    checks: [check('ems.check.airway', 'ems.find.airwayOk', 6), breathingOk, check('ems.check.saturation', 'ems.find.saturationLow', 8),
      check('ems.check.oxygen', 'ems.find.saturationUp', 16), sugarOk] },
];

/** Vážený výběr z případů dostupných na daném stupni a za daných podmínek. */
export function chooseEmsCase(roll: number, rank: number, conditions: EmsConditions): EmsCaseDef {
  const pool = EMS_CASES.filter(c => c.rank <= rank && (c.when?.(conditions) ?? true));
  // Vyšší stupeň dostává častěji naléhavé výjezdy.
  const weight = (c: EmsCaseDef) => c.weight * (c.urgent ? rank : 1);
  let left = Math.max(0, Math.min(0.999999, roll)) * pool.reduce((sum, c) => sum + weight(c), 0);
  for (const c of pool) if ((left -= weight(c)) < 0) return c;
  return pool[pool.length - 1];
}

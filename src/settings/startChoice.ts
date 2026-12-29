// Volba grafiky při prvním spuštění: jaké nastavení která možnost znamená (ui/QualityChoice.ts, test startChoice.test.ts).
import { applyPreset, type Quality, type Settings } from './Settings';

export const START_CHOICES = ['performance', 'high', 'ultra'] as const;
export type StartChoice = (typeof START_CHOICES)[number];

export interface AskQualityInput {
  heroTrial: boolean;
  override: Quality | null;
  automated: boolean;
  choiceParam: boolean;
  hasSavedSettings: boolean;
}

/** Má se před vstupem do města zeptat na grafiku? Platí pro nového hráče, postup bez nastavení i poškozený záznam. */
export function shouldAskQuality({ heroTrial, override, automated, choiceParam, hasSavedSettings }: AskQualityInput): boolean {
  return !heroTrial && !override && (!automated || choiceParam) && !hasSavedSettings;
}

/** Výkon stojí na úrovni doporučené pro zařízení, nejvýš Vysoké: data Ultra se tak vůbec nestahují. */
export const performanceBase = (recommended: Quality): Quality => (recommended === 'ultra' ? 'high' : recommended);

/** `chosen` = člověk klepl; bez toho jde jen o předvolené nastavení před volbou */
export function choiceSettings(s: Settings, choice: StartChoice, base: Quality, chosen: boolean): Settings {
  const performance = choice === 'performance';
  // automatické rozlišení telefonu je vlastnost zařízení, ne úrovně
  return { ...applyPreset(s, performance ? base : choice), autoResolution: s.autoResolution, autoQuality: performance, qualityChosen: chosen };
}

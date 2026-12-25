import { activeMode, modeEntry, modeRules, type ModeId } from '../core/gameMode';

/**
 * Dnešní dva klíče zůstávají kanonickými sloty Real life a God; stará uložení se needitují.
 * Staré Sporty bez `mode` v `prague-life-save` nelze od Real life spolehlivě odlišit, proto se nemigrují
 * (docs/audit/sporty-prevod-1126.md).
 */
export const LEGACY_SAVE_KEY = 'prague-life-save';
export const LEGACY_GOD_SAVE_KEY = 'prague-life-god-save';
export const LEGACY_COURIER_KEY = 'prague-life-courier';

export interface SaveSlot {
  readonly mode: ModeId;
  readonly key: string;
  readonly god: boolean;
  /** Starší klíč statistik kurýra k v1; patří jen Real life a nesmí ho smazat jiný režim. */
  readonly courierKey: string | null;
}

export function saveSlot(mode: ModeId): SaveSlot {
  const entry = modeEntry(mode);
  return {
    mode,
    key: entry.saveKey,
    god: mode === 'god',
    courierKey: mode === 'real-life' ? LEGACY_COURIER_KEY : null,
  };
}

/** Režim, který v této větvi main.ts skutečně spustí; hero a flood se k vlastním slotům připojí až s napojením registru. */
function launchedMode(search: string): ModeId {
  const mode = activeMode(search);
  return modeRules[mode].launchable ? mode : 'real-life';
}

/** Slot relace určený adresou; nové režimy do integrace zůstávají na slotu Real life. */
export function activeSaveSlot(search = typeof location !== 'undefined' ? location.search : ''): SaveSlot {
  return saveSlot(launchedMode(search));
}

/** Klíče slotů všech režimů pro diagnostiku a test izolace. */
export const SAVE_SLOT_KEYS: Readonly<Record<ModeId, string>> = {
  'real-life': LEGACY_SAVE_KEY,
  god: LEGACY_GOD_SAVE_KEY,
  sports: saveSlot('sports').key,
  flood: saveSlot('flood').key,
  hero: saveSlot('hero').key,
  simulation: saveSlot('simulation').key,
  multiplayer: saveSlot('multiplayer').key,
  mmo: saveSlot('mmo').key,
  tour: saveSlot('tour').key,
};

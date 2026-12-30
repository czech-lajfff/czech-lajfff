// Jedna relace na kartu. Rozhoduje přesný obsah při načtení / posledním vlastním
// zápisu, ne savedAt ani událost storage (může přijít až po pagehide).
// Klíč slotu určuje registr režimů; staré klíče zůstávají pro Real life a God.
import { activeSaveSlot } from './saveSlots';
const SLOT = activeSaveSlot();
const KEY = SLOT.key;
const OLD_COURIER = SLOT.god ? null : SLOT.courierKey;

type Snapshot = { raw: string | null; courier: string | null };
type Problem = 'newer' | 'damaged' | 'unavailable' | 'changed';
export type Slot = Readonly<Snapshot & { problem?: Problem }>;
let slot: Slot | undefined;
let storage: Storage | undefined;

function read(): Slot {
  let raw = null;
  try {
    if (storage && storage !== localStorage) slot = undefined;
    storage = localStorage;
    raw = storage.getItem(KEY);
    return { raw, courier: OLD_COURIER ? storage.getItem(OLD_COURIER) : null };
  } catch {
    return { raw, courier: null, problem: 'unavailable' };
  }
}

/** Další čtení (třeba náhled z běžící hry) nesmí dát staré kartě právo přepsat cizí postup. */
export function checkSlot(): Slot {
  const now = read();
  if (now.problem) return now;
  if (!slot) return now;
  if (slot.problem === 'unavailable') return { ...now, problem: slot.problem };
  if (now.raw !== slot.raw || now.courier !== slot.courier) return { ...now, problem: 'changed' };
  return slot;
}

export function loadSlot<T>(decode: (raw: string, courier: string | null) => { save: T | null; problem?: Problem }): T | null {
  const current = checkSlot();
  if (current.raw === null || current.problem === 'unavailable') {
    slot ??= current;
    return null;
  }
  try {
    const { save, problem } = decode(current.raw, current.courier);
    slot ??= { ...current, problem };
    return save;
  } catch {
    slot ??= { ...current, problem: 'damaged' };
    return null;
  }
}

/** Volba „Hrát bez ukládání“ platí do opuštění stránky i při přechodné chybě čtení. */
export function playUnsaved(problem: Problem): void {
  if (slot) slot = { ...slot, problem };
}

function safeErrorKind(error: unknown): string {
  if (error instanceof TypeError) return 'TypeError';
  if (error instanceof RangeError) return 'RangeError';
  if (error instanceof ReferenceError) return 'ReferenceError';
  if (error instanceof SyntaxError) return 'SyntaxError';
  return 'neznámá chyba';
}

/**
 * Bezpečná obnova jedné části uloženého postupu: výjimka vynechá jen tuto část,
 * označí pozici jako `damaged` (originál zůstane bez přepisu jako záloha) a předá
 * hlášení pouze název části a pevnou kategorii chyby bez obsahu postupu.
 */
export function restorePart<T>(part: string, run: () => T, report?: (message: string) => void): T | undefined {
  try {
    return run();
  } catch (error) {
    playUnsaved('damaged');
    const message = `obnova ${part}: ${safeErrorKind(error)}`;
    if (report) report(message);
    else console.error(message);
    return undefined;
  }
}

export function writeSlot(raw: string): boolean {
  const current = checkSlot();
  // I samostatný první zápis bez loadSave smí jen do prázdného slotu.
  if (current.problem || (!slot && (current.raw !== null || current.courier !== null))) return false;
  try {
    localStorage.setItem(KEY, raw);
    if (localStorage.getItem(KEY) !== raw) return false;
  } catch { return false; }
  slot = { raw, courier: current.courier };
  try {
    // Statistiky v1 odstranit až po úspěšném zápisu celé hry.
    if (OLD_COURIER && current.courier !== null && localStorage.getItem(OLD_COURIER) === current.courier) {
      localStorage.removeItem(OLD_COURIER);
      if (localStorage.getItem(OLD_COURIER) === null) slot = { raw, courier: null };
    }
  } catch { /* celá hra už je uložená */ }
  return true;
}

/** Z telefonu nelze smazat chráněnou pozici. Výjimkou je potvrzené zahození
 * přímo z úvodní nabídky, a to jen pokud se mezitím obsah nezměnil. */
export function deleteSlot(confirmed = false): boolean {
  const { problem } = checkSlot();
  if (!slot || problem === 'changed' || problem === 'unavailable' || (problem && !confirmed)) return false;
  try {
    localStorage.removeItem(KEY);
    if (localStorage.getItem(KEY) !== null) return false;
    // Při částečném selhání zůstává chráněná relace pouze pro čtení.
    slot = { ...slot, raw: null };
    if (OLD_COURIER) {
      if (localStorage.getItem(OLD_COURIER) !== slot.courier) return false;
      localStorage.removeItem(OLD_COURIER);
      if (localStorage.getItem(OLD_COURIER) !== null || localStorage.getItem(KEY) !== null) return false;
    }
    slot = { raw: null, courier: null };
    return true;
  } catch { return false; }
}

/** Telefon po resetu vždy vypne automatické ukládání; výsledek výmazu hlásíme zvlášť. */
export const onSaveCleared: ((ok: boolean) => void)[] = [];
export function clearSave(): boolean {
  const ok = deleteSlot();
  for (const notify of onSaveCleared) notify(ok);
  return ok;
}

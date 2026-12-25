import { weekday, type Day, type Hours } from '../attractions/calendar';
import { mallHours } from './mallSchedule';

/** Kontrakt #487. Eager glob umožní samostatné sloučení obou PR v libovolném pořadí. */
type SharedOpening = (category: string, day: Required<Day>, seconds: number) =>
  { open: true; closesAt: number | null } | { open: false };
const shared = import.meta.glob<{ openingStatus: SharedOpening }>('../activities/openingHours.ts', { eager: true })
  ['../activities/openingHours.ts']?.openingStatus;

export function passageHours(day: Day): Hours | null {
  const local = mallHours(day);
  // Zvláštní rozpis patří správci pasáže, ne automatické uzávěře prodejny podle výměry.
  if (!shared || !local || local.close !== 21) return local;
  const midnight = Date.UTC(day.y, day.m - 1, day.d) / 1000;
  // Využij běžný profil #487 jen v doloženém časovém okně; bez fiktivní plochy.
  const status = shared('mall', { ...day, wd: weekday(day) }, local.open * 3600);
  return status.open && status.closesAt !== null
    ? { ...local, close: Math.min(local.close, (status.closesAt - midnight) / 3600) }
    : local;
}

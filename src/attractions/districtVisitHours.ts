// Návštěvnické režimy Savarinu a Staré celnice (ověřeno 10. 12. 2026).
import type { Day, Hours } from './calendar';

export function savarinHours({ m, d }: Day): Hours | null {
  if (m === 12 && d === 24) return null;
  return { open: 10, close: m === 12 && (d === 25 || d === 26 || d === 31) ? 16 : 18 };
}

export function celniceHours({ m, d }: Day): Hours | null {
  if (m === 12 && d === 24) return null;
  return { open: 9, close: 20, lastEntry: 19.5 };
}

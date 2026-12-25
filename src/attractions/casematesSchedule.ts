// Herní rozpis vychází z časů NKP (bez polední prohlídky); viz docs/visuals/kasematy.md.
export const CASEMATES_PRICE = 330;
type CasematesDay = { y: number; m: number; d: number };
/** 1. 1. 2027 má Novoroční kasematy otevřené 10–18 (NKP Vyšehrad, ověřeno 22. 12. 2026). */
export const casematesHours = (day: CasematesDay) => day.y === 2027 && day.m === 1 && day.d === 1
  ? { open: 10, close: 18 }
  : { open: 9.5, close: day.m >= 4 && day.m <= 10 ? 18 : 17 };

/** Průvodce přijímá skupinu první pět minut od vypsaného začátku. */
export function casematesTour(day: CasematesDay, hour: number) {
  const { close } = casematesHours(day);
  for (const start of [10, 11, 13, 14, 15, 16, 17]) {
    if (start >= close) break;
    if (hour < start) return { boarding: false, start };
    if (hour < start + 5 / 60) return { boarding: true, start };
  }
  return { boarding: false, start: null };
}

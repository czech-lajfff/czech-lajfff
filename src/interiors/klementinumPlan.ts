/** Prohlídkový režim vychází z veřejně doložené nabídky; rozměry jsou vnitřní rozměry sálu. */
export const KLEMENTINUM_LIBRARY = 'klementinum-library';
export const KLEMENTINUM_TOUR_PRICE = 380;
export const KLEMENTINUM_HALL = {
  length: 39,
  width: 9.4,
  springHeight: 8.3,
  crownHeight: 9.6,
} as const;

export interface KlementinumDay { y: number; m: number; d: number }
export interface KlementinumHours { open: number; close: number }

/** Obecná denní otevírací doba Prague City Tourism s výslovně zveřejněnými hodinami Vánoc 2026/27. */
export function klementinumTourHours(day: KlementinumDay): KlementinumHours {
  if (day.y === 2026 && day.m === 12) {
    if (day.d === 24) return { open: 8, close: 15 };
    if (day.d === 25) return { open: 11, close: 21 };
    if (day.d === 31) return { open: 8, close: 16 };
  }
  if (day.y === 2027 && day.m === 1) {
    if (day.d === 1) return { open: 11, close: 21 };
    if (day.d >= 2 && day.d <= 6) return { open: 8, close: 21 };
  }
  return { open: 8, close: 21 };
}

/** Otevírací doba povoluje herní nákup; konkrétní časy skupin se řídí rozpisem provozovatele. */
export function klementinumTourOpen(day: KlementinumDay, hour: number): boolean {
  const { open, close } = klementinumTourHours(day);
  return Number.isFinite(hour) && hour >= open && hour < close;
}

// Modelové byty; dveře u průčelí obytných budov a sousední stání z dlaždic OSM.
// Sazby a předpoklady: docs/BYDLENI.md.
export const FLATS = [
  { id: 'vinohrady', district: 2, x: 1187, z: 1538.3, parking: { x: 1176.8, z: 1540.4 }, rate: 512 },
  { id: 'zizkov', district: 3, x: 2348.1, z: 721.5, parking: { x: 2352, z: 717 }, rate: 502 },
] as const;
export type Flat = typeof FLATS[number];
export const AREA = 30;
export const PURCHASE = AREA * 186408;
export interface FlatSave { id: Flat['id']; tenure: 'owned' | 'rent'; month: number; day: number; inside: boolean }

export function readFlat(raw: unknown): FlatSave | undefined {
  const s = raw as Partial<FlatSave> | null;
  if (!s || !FLATS.some(f => f.id === s.id) || (s.tenure !== 'owned' && s.tenure !== 'rent')
    || !Number.isInteger(s.month) || s.month! < 1970 * 12 || s.month! >= 3000 * 12
    || !Number.isInteger(s.day) || s.day! < 1 || s.day! > 31) return;
  return { id: s.id!, tenure: s.tenure, month: s.month!, day: s.day!, inside: s.inside === true };
}

// month = poslední zaplacené měsíční výročí. Po únoru se smlouva z 31. vrátí na 31.
export function monthsDue(s: FlatSave, { y, m, d }: { y: number; m: number; d: number }) {
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return s.tenure === 'owned' ? 0 : Math.max(0, y * 12 + m - 1 - s.month - Number(d < Math.min(last, s.day)));
}

/** Místní datum příští splátky jako UTC půlnoc (bez časového pásma). */
export function nextAnniversary(s: FlatSave): number {
  const month = s.month + 1;
  const last = new Date(Date.UTC(Math.floor(month / 12), month % 12 + 1, 0)).getUTCDate();
  return Date.UTC(Math.floor(month / 12), month % 12, Math.min(last, s.day));
}

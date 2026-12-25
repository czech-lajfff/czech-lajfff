// Veřejné vstupy u severního průčelí na Florenci a z Dukelských hrdinů.
import type { Landmark } from '../data/landmarks';
import { t } from '../i18n';
import type { Day, Hours } from './calendar';

export const MUSEUM_ENTRIES = {
  florenc: { lat: 50.09012, lon: 14.43843 },
  veletrzni: { lat: 50.10126, lon: 14.43281 },
} as const;

export const MUSEUM_LANDMARKS: Landmark[] = [
  { id: 'florenc', ...MUSEUM_ENTRIES.florenc, kind: 'museum', photo: 150,
    get name() { return t('museum.florenc'); }, get info() { return t('museum.florencInfo'); } },
  { id: 'veletrzni', ...MUSEUM_ENTRIES.veletrzni, kind: 'museum', photo: 150,
    get name() { return t('museum.veletrzni'); }, get info() { return t('museum.veletrzniInfo'); } },
];

export function museumHours(id: keyof typeof MUSEUM_ENTRIES, day: Day, wd: number): Hours | null {
  if (id === 'florenc') {
    if (day.y * 10000 + day.m * 100 + day.d < 20251206) return null;
    const md = day.m * 100 + day.d;
    if (md === 101) return { open: 10, close: 18 };
    if (md >= 1224 && md <= 1226) return null;
    if (md === 1231) return { open: 10, close: 14 };
    if (wd === 1) return null;
    return { open: 10, close: wd === 4 ? 20 : 18 };
  }
  if (wd === 1) return null;
  const md = day.m * 100 + day.d;
  if ((day.y === 2026 && [101, 1224, 1225].includes(md)) || (day.y === 2027 && md === 101)) return null;
  return { open: 10, close: day.y === 2026 && md === 1231 ? 16 : 18 };
}

export function palaceFee(day: Day, wd: number): number {
  const special = day.y === 2026 && [207, 208, 517, 1028, 1117].includes(day.m * 100 + day.d);
  return (wd === 0 && day.d <= 7) || special ? 0 : 250;
}

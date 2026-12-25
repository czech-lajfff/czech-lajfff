// Katalog 39d: pouze interakce nad existujícím městem, žádná vlastní geometrie.
import type { Landmark } from '../data/landmarks';
import type { GameCtx } from '../core/ctx';
import { formatKc } from '../core/util';
import { t } from '../i18n';
import { addDays, easterSunday, weekday, ymd, type Day } from './calendar';

// Body leží před jižní stěnou: kamera ochozu není uvnitř plné OSM extruze.
export const CATALOG_TOWERS: Landmark[] = [
  { id: 'jindrisska', get name() { return t('tower.henry'); }, get info() { return t('tower.henryInfo'); },
    lat: 50.085064, lon: 14.430021, kind: 'viewpoint', viewHeight: 33, photo: 150 },
  { id: 'novomestska', get name() { return t('tower.townHall'); }, get info() { return t('tower.townHallInfo'); },
    lat: 50.078059, lon: 14.421321, kind: 'viewpoint', viewHeight: 42, photo: 150 },
];

/** Plné vstupné za jeden výstup. Sezóna radnice mimo zveřejněné termíny opakuje rok 2026. */
export function towerDesk(id: string, day: Day, hour: number) {
  if (id === 'jindrisska') return { fee: 190, open: hour >= 10 && hour < 19 };
  if (id !== 'novomestska') return null;
  const md = day.m * 100 + day.d;
  const season = md >= 320 && md <= 1213;
  const workday = weekday(day) !== 1 || ymd(day) === ymd(addDays(easterSunday(day.y), 1));
  // Provozovatel určuje půlhodinu mezi 12–13, hra volí první půlhodinu.
  return { fee: 100, open: season && workday && hour >= 10 && hour < 17.5 && !(hour >= 12 && hour < 12.5) };
}

export function offerCatalogTower(ctx: GameCtx, lm: Landmark, dist: number, climb: (fee: number) => void): void {
  const desk = towerDesk(lm.id, ctx.time.today, ctx.time.hours);
  if (!desk) return;
  const label = desk.open ? t('places.climb', { name: lm.name, fee: formatKc(desk.fee) }) : t('tower.closed', { name: lm.name });
  ctx.offerInteraction({ key: 'KeyE', dist, label, action: () => {
    if (desk.open) climb(desk.fee);
    else ctx.hud.notify(lm.info, 'info');
  } });
}

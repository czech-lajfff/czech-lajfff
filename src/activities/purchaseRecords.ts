/** Místní podklady (stav 10. 12. 2026); původ a rozsah viz docs/NAKUPY.md. */

export const freeMuseumDays: ReadonlySet<number> = new Set([
  20260412, 20260510, 20260614, 20260906, 20261004, 20261101, 20261206,
  20270103, 20270207, 20270307, 20270404, 20270502, 20270606,
  20270704, 20270801, 20270905, 20271003, 20271107, 20271205,
]);

/** Kurz směnárny v tisícinách Kč za EUR, ze strany hráče (buyEuro = hráč kupuje EUR). */
export interface ExchangeRates {
  date: number;
  buyEuro: number;
  sellEuro: number;
  source: string;
}
// K herní přepážce nemáme doloženou provozovnu s denními maloobchodními kurzy.
export const exchangeRates: readonly ExchangeRates[] = [];

// Jiné datum a typ než maloobchodní nabídka; nikdy se nepředává transakci.
export const cnbReference = { date: '2025-12-31', rate: 24.245 } as const;

export interface ScheduledShow {
  programme: 'theatre' | 'planetarium';
  date: number;
  start: number; // sekundy od pražské půlnoci
  price: number;
}

export const scheduledShows: readonly ScheduledShow[] = [
  // Stejné ID 4427087 v programu pořadatele i u jeho prodejce. Cena nejnižší zveřejněné kategorie.
  { programme: 'theatre', date: 20261220, start: 19 * 3600, price: 250 },
];

import type { MetroStation } from '../data/types';

// Od zahájení provozu 4:30. PID uvádí „do odvolání“, poslední dny jsou pracovní odhady.
// Po oznámení přesného znovuotevření upravit poslední provozní den uzavírky.
const closures = [
  {
    name: 'Flora', line: 'A', between: ['Želivského', 'Jiřího z Poděbrad'],
    first: 20260202, last: 20270228,
    source: 'https://pid.cz/zmena/flora-a-docasne-uzavreni-stanice-metra-231201-9/',
    estimate: 'https://www.dpp.cz/spolecnost/pro-media/tiskove-zpravy/detail/278_3418-modernizace-stanic-metra-flora-a-hradcanska-ve-druhe-polovine-letosniho-roku',
  },
  {
    name: 'Hradčanská', line: 'A', between: ['Malostranská', 'Dejvická'],
    first: 20270116, last: 20271231,
    source: 'https://pid.cz/zmena/hradcanska-docasne-uzavreni-stanice-metra-235467-9/',
  },
];

export function metroClosures(date: Date | undefined, seconds: number): ReadonlySet<string> {
  const closed = new Set<string>();
  if (!date) return closed;
  // Spoje dojíždějící po půlnoci ještě patří k včerejšímu provozu.
  const day = seconds < 4.5 * 3600 ? new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1) : date;
  const key = day.getFullYear() * 10000 + (day.getMonth() + 1) * 100 + day.getDate();
  for (const c of closures) if (key >= c.first && key <= c.last) closed.add(c.name);
  return closed;
}

/** Ve výřezu GTFS nemusí být projížděná stanice. Doplní se jen řádek, bez vymyšleného vstupu. */
export function stationsOnLine(stations: MetroStation[], line: string, closed: ReadonlySet<string>) {
  const rows: (MetroStation | { name: string })[] = stations.filter(s => s.lines.includes(line))
    .sort((a, b) => a.order[line] - b.order[line]);
  for (const c of closures) {
    if (line !== c.line || !closed.has(c.name) || rows.some(s => s.name === c.name)) continue;
    const [a, b] = c.between.map(name => rows.findIndex(s => s.name === name));
    if (a >= 0 && b >= 0) rows.splice(Math.max(a, b), 0, { name: c.name });
  }
  return rows;
}

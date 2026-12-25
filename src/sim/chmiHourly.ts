// Import hodinového archivu HH/QH podle H_SCHEMA_HQ.json, bez odvozování hladin.
export const CHUCHLE_ID = '0-203-1-200100';
export const HOUR_MS = 3_600_000;

const UNITS = { QH: 'M3_S', HH: 'CM' } as const;
type Kind = keyof typeof UNITS;

export interface HourlySeries {
  readonly tsConID: Kind;
  readonly unit: 'M3_S' | 'CM'; // m³/s, resp. cm nad nulou vodočtu
  readonly values: readonly (readonly [utc: string, value: number])[];
}

export interface HourlyArchive {
  readonly objID: typeof CHUCHLE_ID;
  readonly tsList: readonly {
    readonly tsConID: Kind;
    readonly unit: HourlySeries['unit'];
    readonly tsData: { readonly type: 'DataCollection'; readonly data: { readonly header: 'DT,VAL'; readonly values: HourlySeries['values'] } };
  }[];
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('ČHMÚ: očekáván objekt');
  return value as Record<string, unknown>;
}

function utcHour(value: unknown): number {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:00:00Z$/.test(value)) {
    throw new Error('ČHMÚ: očekávána celá hodina v UTC');
  }
  const time = Date.parse(value);
  if (!Number.isFinite(time) || new Date(time).toISOString() !== value.replace('Z', '.000Z')) {
    throw new Error('ČHMÚ: neplatné datum');
  }
  return time;
}

/** Výřez [start, end) jako ve zdroji. Nevyplňuje mezery, nedopočítává chybějící řadu HH. */
export function importChmiHourly(input: unknown, start: string, end: string): HourlyArchive {
  const from = utcHour(start), to = utcHour(end);
  if (from >= to) throw new Error('ČHMÚ: prázdný interval');
  const raw = record(input);
  if (raw.objID !== CHUCHLE_ID || !Array.isArray(raw.tsList)) throw new Error('ČHMÚ: očekáván profil Praha-Chuchle');
  const seen = new Set<Kind>();
  const tsList: HourlyArchive['tsList'][number][] = [];
  for (const candidate of raw.tsList) {
    const { tsConID, unit, tsData } = record(candidate);
    if (tsConID !== 'QH' && tsConID !== 'HH') throw new Error('ČHMÚ: neznámý druh řady');
    if (seen.has(tsConID) || unit !== UNITS[tsConID]) throw new Error('ČHMÚ: duplicitní řada nebo chybná jednotka');
    seen.add(tsConID);
    const collection = record(tsData), table = record(collection.data);
    if (collection.type !== 'DataCollection' || table.header !== 'DT,VAL' || !Array.isArray(table.values)) {
      throw new Error('ČHMÚ: neplatný formát řady');
    }
    const values: [string, number][] = [];
    let last = -Infinity;
    for (const row of table.values) {
      if (!Array.isArray(row) || row.length !== 2) throw new Error('ČHMÚ: neplatný řádek');
      const [stamp, value] = row as [string, unknown];
      const time = utcHour(stamp);
      if (time <= last) throw new Error('ČHMÚ: duplicitní nebo neseřazený čas');
      if (typeof value !== 'number' || !Number.isFinite(value) || (tsConID === 'QH' && value < 0)) {
        throw new Error('ČHMÚ: neplatná hodnota');
      }
      last = time;
      if (time >= from && time < to) values.push([stamp, value]);
    }
    tsList.push({ tsConID, unit: UNITS[tsConID], tsData: { type: 'DataCollection', data: { header: 'DT,VAL', values } } });
  }
  if (!seen.has('QH')) throw new Error('ČHMÚ: chybí povinná řada QH');
  return { objID: CHUCHLE_ID, tsList };
}

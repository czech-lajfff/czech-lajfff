import { CHUCHLE_ID } from '../../sim/chmiHourly';

export const FLOOD_SOURCES = {
  2002: {
    id: 'vltava-2002',
    start: '2002-08-06T22:00:00Z',
    end: '2002-08-20T22:00:00Z',
    sha256: '595ccf9836d74422a72c6dfecf11cfafd72bb45729a59c8044d9a46b5c5b3820',
  },
  2013: {
    id: 'vltava-2013',
    start: '2013-05-31T22:00:00Z',
    end: '2013-06-10T22:00:00Z',
    sha256: '78fe077719a6a863da9959ec05a1241b82f7b6dfd8ed510f98e34ac3c36ec682',
  },
} as const;

export type FloodYear = keyof typeof FLOOD_SOURCES;

export function floodSource(year: FloodYear) {
  return {
    ...FLOOD_SOURCES[year],
    version: 1,
    zone: 'Europe/Prague',
    source: {
      author: 'Český hydrometeorologický ústav',
      title: 'Hodinová hydrologická data – Vltava, Praha-Chuchle',
      stationId: CHUCHLE_ID,
      url: `https://opendata.chmi.cz/hydrology/historical/data/hourly/H_${CHUCHLE_ID}_HQ_${year}.json`,
      schema: 'https://opendata.chmi.cz/hydrology/historical/metadata/H_SCHEMA_HQ.json',
      license: 'https://creativecommons.org/licenses/by/4.0/',
      retrieved: '2026-12-10',
      modification: 'Výběr hodin v intervalu místních kalendářních dnů; časové značky UTC a jednotky beze změny.',
    },
  };
}

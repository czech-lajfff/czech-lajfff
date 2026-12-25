// Provoz roku 2026: zdroje, rozsah platnosti a výluky v docs/MUZEUM-MHD.md.
import { TRANSPORT_MUSEUM, transportMuseumHours } from './calendar';
import {
  line41Day, line41Departures, nextLine41Departure,
  type HistoricLine41Day as Line41Day,
} from '../transit/historicTramSchedule';

export { TRANSPORT_MUSEUM, transportMuseumHours, line41Day, line41Departures, nextLine41Departure };
export type { Line41Day };

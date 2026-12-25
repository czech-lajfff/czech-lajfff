import { toLocal } from '../../geo/proj';
import type { Terrain } from '../../world/Terrain';
import type { FloodYear } from './floodSources';

type FloodStatus = 'wet' | 'dry' | 'uncertain';

interface FloodControl {
  id: string;
  section: keyof typeof FLOOD_PEAKS_2002;
  point: readonly [lat: number, lon: number];
  dmrAsl: number;
  expected: Exclude<FloodStatus, 'uncertain'>;
}

// Kulminační značky v Bpv, zpráva Povodí Vltavy / DHI (2011), strana 19 v PDF.
// Rezerva pokrývá odečet z grafu a přenos kóty od značek ke kontrolním bodům.
const FLOOD_PEAKS_2002 = {
  kampa: { waterAsl: 191.4, allowance: 0.5 },
  karlin: { waterAsl: 189.0, allowance: 0.6 },
} as const;

// Vlastní body s výškou z DMR 5G. Stav plyne ze zveřejněné kulminace výše: rozdíl je vždy větší než rezerva,
// viz docs/SIMULATION-DATA.md.
const FLOOD_CONTROLS_2002 = [
  { id: 'kampa-mlyny', section: 'kampa', point: [50.0837590, 14.4083727], dmrAsl: 188.07, expected: 'wet' },
  { id: 'kampa-mostecka', section: 'kampa', point: [50.0874119, 14.4056830], dmrAsl: 192.81, expected: 'dry' },
  { id: 'karlin-dvur', section: 'karlin', point: [50.0914091, 14.4502074], dmrAsl: 186.24, expected: 'wet' },
  { id: 'karlin-vitkov', section: 'karlin', point: [50.0896000, 14.4516549], dmrAsl: 231.49, expected: 'dry' },
] as const satisfies readonly FloodControl[];

// Nejpozdější doložený den (u 0001 konec doloženého měsíce). Platí až pro následující dny.
const PROTECTIONS = [
  { id: 'stare-mesto-0001', kind: 'mobile', confirmedBy: '2000-06-30' },
  { id: 'kampa-0002-11', kind: 'mobile', confirmedBy: '2005-08-01' },
  { id: 'kampa-0002-21', kind: 'mobile', confirmedBy: '2007-07-11' }, // Po dodatečném povolení části stavby.
  { id: 'karlin-0003-21', kind: 'levee', confirmedBy: '2006-08-08' },
] as const;

/** Místní datum scénáře v Europe/Prague ve formátu YYYY-MM-DD. */
export function protectionsAvailableAfterCommissioning(localDay: string) {
  return PROTECTIONS.filter(({ confirmedBy }) => confirmedBy < localDay);
}

export function spatialFloodReference(year: FloodYear) {
  const peakDay = year === 2002 ? '2002-08-14' : '2013-06-04'; // Europe/Prague
  return {
    peakDay,
    controls: year === 2002 ? FLOOD_CONTROLS_2002 : [],
    protectionsAvailable: protectionsAvailableAfterCommissioning(peakDay),
  };
}

function statusAt(clearance: number, allowance: number): FloodStatus {
  if (clearance > allowance) return 'wet';
  if (clearance < -allowance) return 'dry';
  return 'uncertain';
}

/** Výšková kontrola jednotlivého bodu bez předpokladu hydraulického propojení nebo funkční bariéry. */
export function compareFloodControl2002(control: FloodControl, terrain: Pick<Terrain, 'heightAt' | 'waterLevelAsl'>) {
  const { waterAsl, allowance } = FLOOD_PEAKS_2002[control.section];
  const dmrAllowance = allowance + 0.3; // Rezerva na výšku DMR 5G a odečet v rastru.
  const gameAsl = terrain.waterLevelAsl + terrain.heightAt(...toLocal(...control.point));
  const terrainDelta = gameAsl - control.dmrAsl;
  const gameAllowance = dmrAllowance + Math.abs(terrainDelta);
  const dmrClearance = waterAsl - control.dmrAsl;
  const gameClearance = waterAsl - gameAsl;
  return {
    waterAsl,
    waterY: waterAsl - terrain.waterLevelAsl,
    gameAsl,
    terrainDelta,
    dmrClearance,
    gameClearance,
    dmrAllowance,
    gameAllowance,
    dmrStatus: statusAt(dmrClearance, dmrAllowance),
    gameStatus: statusAt(gameClearance, gameAllowance),
  };
}

// Služební oděv posádek (bez nápisů a znaků), stejný v jednodušší i podrobné postavě.
import type { CarSpec } from '../vehicles/carSpecs';
import { PART } from './rig';
import type { UltraGear } from './ultra/ultraGearLook';

type CrewUniform = { top: number; bottom: number; gear: UltraGear };
/** tmavě modrý oděv pořádkové policie, stejný v osobním voze i v zásahové dodávce */
const POLICE: CrewUniform = { top: 0x172b48, bottom: 0x172b48, gear: { duty: 'police', rank: 1, uniform: true } };
const UNIFORMS: Partial<Record<CarSpec['body'], CrewUniform>> = {
  police: POLICE,
  ambulance: { top: 0xd7df37, bottom: 0x273b4b, gear: { duty: 'ambulance', rank: 1, uniform: true, hivis: 'full' } },
  fire: { top: 0x1b2230, bottom: 0x1b2230, gear: { uniform: true, hivis: 'full' } },
  responseVan: POLICE,
  wasteTruck: { top: 0xd8641c, bottom: 0x2c333a, gear: { uniform: true, hivis: 'full' } },
};
/** služební oděv posádky: upraví paletu a vrátí výstroj; civilní vozy nic */
export function crewUniform(body: CarSpec['body'], palette: number[]): UltraGear | undefined {
  const u = UNIFORMS[body];
  if (!u) return undefined;
  palette[PART.TOP] = palette[PART.SLEEVE] = u.top;
  palette[PART.BOTTOM] = palette[PART.SHIN] = u.bottom;
  palette[PART.SHOES] = 0x17191d;
  return u.gear;
}

import { mulberry32 } from '../core/util';
import type { InteriorType } from './Interiors';

/** Menší provozovny zabírají část domu, vzadu je zázemí; minima drží průchodné uličky. */
export function roomPlan(type: InteriorType, seed: number, footprint?: readonly [number, number]) {
  const rand = mulberry32(seed);
  const large = ['museum', 'theatre', 'mall'].includes(type);
  const dimension = (n: number | undefined, min: number, span: number) => n === undefined
    ? min + Math.floor(rand() * (span + 1))
    : Math.round(Math.max(min, Math.min(min + span, n * (.65 + rand() * .25))));
  const W = dimension(footprint?.[0], type === 'church' ? 22 : large ? 26 : type === 'boxing' ? 12 : 10, large ? 5 : 4);
  const D = dimension(footprint?.[1], type === 'church' ? 44 : large ? 30 : type === 'boxing' ? 17 : 12, 6);
  // Páry stolů po stranách středové uličky. První řada nechává místo hostům u výčepu.
  const tables = [];
  for (let z = -D / 2 + 5 + rand() * .45; z < D / 2 - 1.65; z += 3.2)
    for (const sign of [-1, 1]) tables.push({ x: sign * W * (.245 + rand() * .025), z });
  return { W, D, tables };
}

export const windowLight = (hours: number, cloud = 0) => Math.max(0, Math.sin((hours - 6) * Math.PI / 12)) * (1 - .65 * cloud);

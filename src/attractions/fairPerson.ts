// Vzhled lidí na Matějské pouti: ve střední kvalitě je postava z jednobarevných dílů, proto oblečení blízké pleti
// vypadá, jako by ho neměla.
import { CUT } from '../people/archetypes';
import { generatePerson, type DressWeather, type PersonLook } from '../people/generator';
import { okLab } from '../people/okLab';
import { PART } from '../people/rig';
import type { BodyKind } from '../people/archetypes';

/** nejmenší rozdíl oblečení od pleti (OKLab); béžový svetr na světlé pleti má 0,06 */
export const SKIN_CLEAR = 0.1;
export function skinGap(look: PersonLook): number {
  const [l, a, b] = okLab(look.palette[PART.SKIN]);
  return Math.min(...[PART.TOP, PART.BOTTOM].map((part) => { const c = okLab(look.palette[part]); return Math.hypot(c[0] - l, c[1] - a, c[2] - b); }));
}

/** obkročmo se v sukni ani v kabátu nejezdí */
const LONG: ReadonlySet<number> = new Set([CUT.SKIRT, CUT.COAT, CUT.COAT_WINTER, CUT.COAT_CAP, CUT.SKIRT_WITCH, CUT.COAT_MITRE]);

/** Člověk na pouti; kdo by byl oblečený nevhodně, toho nahradí další v pořadí. `astride` = jede na koni. */
export function fairPerson(seed: number, dress: DressWeather, kind?: BodyKind, astride = false): PersonLook {
  for (let i = 0; ; i++) {
    const look = generatePerson(seed + i * 101, dress, kind);
    if (i === 60 || skinGap(look) >= SKIN_CLEAR && !(astride && LONG.has(look.cut))) return look;
  }
}

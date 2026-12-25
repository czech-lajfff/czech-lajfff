// Lidé sedící u pomníků (#213): místa, kde v Praze lidé za tepla vysedávají. Pomník mistra Jana Husa na Staroměstském
// náměstí (obruba záhonu kolem pomníku) a socha sv. Václava na Václavském náměstí (spodní stupeň schodišťové plošiny).
// Rozměry jsou stejné jako v modelech (src/world/monumentModels.ts), rámce pomníků (střed a natočení) a obrys zahrady
// v src/world/landmarkRules.ts. Čistá logika bez three.js.
import type { Seat } from './seatLogic';
import { smoothstep } from '../core/util';
import { HUS_GARDEN, HUS_KERB, gardenInward } from '../world/landmarkRules';

/** rámec pomníku: střed (x, z) a natočení `a` (lokální x, z → svět jako `rotation.y = -a` v Landmarks.ts) */
export interface Frame { c: readonly [number, number]; a: number }

/** rozestup sedících podél stupně (m) */
const STEP_SPACING = 0.9;
/** pánev od podstupnice vyššího stupně (m): sedí se zády k němu */
const BACK = 0.22;

/** lokální bod (x, z) a směr pohledu (nx, nz) rámce → místo ve světě */
function place(f: Frame, x: number, z: number, nx: number, nz: number, top: number): Seat {
  const c = Math.cos(f.a), s = Math.sin(f.a);
  const wx = f.c[0] + x * c - z * s, wz = f.c[1] + x * s + z * c;
  const fx = nx * c - nz * s, fz = nx * s + nz * c;
  return { x: wx, z: wz, heading: Math.atan2(fx, fz), top };
}

/**
 * Husův pomník: zahrada se záhony kolem podstavce (stupně pomníku jsou v OSM `access=no`), lidé sedí na nízké obrubě
 * záhonu po jejím obvodu (`HUS_GARDEN`, `HUS_KERB`) zády k záhonu, po `STEP_SPACING` (u lomů obrysu 0,3 m volno).
 */
export function husSeats(f: Frame): Seat[] {
  const out: Seat[] = [], g = HUS_GARDEN, back = 0.15;
  for (let i = 0; i + 3 < g.length; i += 2) {
    const ax = g[i], az = g[i + 1], bx = g[i + 2], bz = g[i + 3];
    const len = Math.hypot(bx - ax, bz - az), [nx, nz] = gardenInward(ax, az, bx, bz);
    const k = Math.floor((len - 0.6) / STEP_SPACING);
    for (let j = 0; j < k; j++) {
      const t = (0.3 + STEP_SPACING * (j + 0.5) + ((len - 0.6) - k * STEP_SPACING) / 2) / len;
      out.push(place(f, ax + (bx - ax) * t + nx * back, az + (bz - az) * t + nz * back, -nx, -nz, HUS_KERB.top));
    }
  }
  return out;
}

/** místa po obvodu obdélníku (střed cx, polosy hx × hz), pohledem ven, bez rohů (tam se nesedí zády ke stěně) */
function rectSeats(f: Frame, cx: number, hx: number, hz: number, top: number): Seat[] {
  const out: Seat[] = [];
  const side = (len: number, at: (u: number) => [number, number], n: [number, number]) => {
    const k = Math.floor((len - 0.8) / STEP_SPACING);
    for (let i = 0; i < k; i++) { const [x, z] = at(-len / 2 + 0.4 + STEP_SPACING * (i + 0.5) + ((len - 0.8) - k * STEP_SPACING) / 2); out.push(place(f, x, z, n[0], n[1], top)); }
  };
  side(2 * hz, (u) => [cx + hx, u], [1, 0]);
  side(2 * hz, (u) => [cx - hx, u], [-1, 0]);
  side(2 * hx, (u) => [cx + u, hz], [0, 1]);
  side(2 * hx, (u) => [cx + u, -hz], [0, -1]);
  return out;
}

/**
 * Sv. Václav: schodišťová plošina 11,11 × 6,84 m do 0,3 m a druhý stupeň 10,3 × 6,04 m do 0,6 m (střed x −0,185),
 * na něm blok podstavce 7,93 × 3,55 m. Sedí se na spodním stupni zády k druhému.
 */
export function wenceslasSeats(f: Frame): Seat[] {
  return rectSeats(f, -0.185, 10.3 / 2 + BACK, 6.04 / 2 + BACK, 0.3);
}

/** podmínky pro obsazenost (jako u laviček) */
export interface StepWeather { temp: number; rain: number; snow: number }


/**
 * Podíl obsazených míst u pomníků: na kameni se sedí jen za tepla (od 12 °C, nejvíc od 22 °C), přes den
 * a navečer, nejvíc odpoledne; v dešti, sněhu a v noci skoro nikdo.
 */
export function stepOccupancy(hours: number, w: StepWeather): number {
  const h = ((hours % 24) + 24) % 24;
  const day = smoothstep(8, 10.5, h) * (1 - smoothstep(21, 23, h));
  const peak = 0.1 + 0.2 * Math.exp(-(((h - 16.5) / 3) ** 2));
  const warm = smoothstep(12, 22, w.temp);
  const wet = Math.max(w.rain, w.snow);
  return day * peak * warm * (1 - smoothstep(0.02, 0.2, wet));
}

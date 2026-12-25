// Pás jezu, do kterého malé plavidlo nesmí ani přídí: přepad od hrany po dolní hladinu a hustá pěna pod ním.
// Bez něj by loď zastavil až rozdíl hladin pod jejím středem, tedy s přídí ve vodní stěně. Čistá logika bez three.js.
import { weirEdges, weirRun, type RiverMask } from '../world/river';
import { DRAFT } from './shoreDepth';

/** odstup trupu od hrany na horní vodě a od paty přepadu na dolní (m) */
export const WEIR_ABOVE = 0.3, WEIR_BELOW = 0.8;
/** pod tímto rozdílem hladin (povodeň) jez loď nezastaví, stejně jako `waterLevelBarrier` */
const FLAT = 0.3;

/** Jak hluboko (m) je bod v pásu některého jezu; 0 = mimo. */
export function weirInset(edges: ReturnType<typeof weirEdges>, levels: ArrayLike<number>, x: number, z: number): number {
  let inset = 0;
  for (const e of edges) {
    const past = (x - e.ax) * e.nx + (z - e.az) * e.nz, run = weirRun(e.drop) + WEIR_BELOW;
    if (past <= -WEIR_ABOVE || past >= run) continue;
    const len = Math.hypot(e.bx - e.ax, e.bz - e.az), along = ((x - e.ax) * (e.bx - e.ax) + (z - e.az) * (e.bz - e.az)) / len;
    // na lomu jezu se pásy pod hranou rozevírají, mezeru mezi nimi zaplní oblouk kolem konce úsečky
    const beyond = Math.max(0, -along, along - len), away = beyond && past > 0 ? Math.hypot(past, beyond) : past;
    if ((beyond && past <= 0) || Math.abs(levels[e.upper] - levels[e.lower]) <= FLAT) continue;
    inset = Math.max(inset, Math.min(past + WEIR_ABOVE, run - away));
  }
  return inset;
}

/**
 * Hloubka pro `keepAfloat`: pás jezu platí za mělčinu, která k jeho středu stoupá, takže se z něj dá vyplout.
 * Hrany se berou z běžných hladin, aby je nezrušila povodeň při prvním dotazu. V komoře a její rejdě pás neplatí,
 * prodloužený konec Šítkovského jezu by jinak přehradil Mánes.
 */
export function depthOffWeirs(river: Pick<RiverMask, 'cuts' | 'poolNear' | 'levels' | 'baseLevels' | 'lockLevelAt'>, depth: (x: number, z: number) => number): (x: number, z: number) => number {
  const edges = weirEdges({ cuts: river.cuts, levels: river.baseLevels, poolNear: (x, z, r) => river.poolNear(x, z, r) });
  return (x, z) => {
    const inset = weirInset(edges, river.levels, x, z);
    return inset && river.lockLevelAt?.(x, z) === undefined ? Math.min(depth(x, z), DRAFT - inset) : depth(x, z);
  };
}

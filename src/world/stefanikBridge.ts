import { cross, type Point } from '../roads/platformProfile';
import { stefanikStairs } from './stefanikStairs';
import { stefanikLanding } from './stefanikLanding';
import type { BaseData } from '../data/types';
import type { Terrain } from './Terrain';
import { sampleHeight } from './heightfield';
import { stefanikDeck } from './stefanikDeck';
import { stefanikAxis, stefanikPlan as plan, stefanikProfile } from './stefanikProfile';
import { stefanikSurfaceFaces, stefanikSurfaceIds } from './stefanikRoadSurface';

// Obě krajní úsečky zaměřeného obrysu zasahují do chodníku.
// Zábradlí se na ně napojí v průsečících, u schodů pokračuje po obou stranách dolů.
function landingGuards(a: Point, b: Point): Point[] {
  const join = (p: Point, q: Point): Point => {
    const d = cross(a, b, p);
    const t = d / (d - cross(a, b, q));
    return [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])];
  };
  const last = stefanikLanding.length - 1;
  return [join(stefanikLanding[0], stefanikLanding[1]), ...stefanikLanding.slice(1, last),
    join(stefanikLanding[last], stefanikLanding[last - 1])];
}

// 1000523: herní výjimka, nikoli převzetí pláště Mosty 3D. Horní obálka
// není vozovkou. Kontroly DI/ZPS a návrhové přechody: docs/IPR-STEFANIK-PROFIL.md.
// Datový podklad © IPR Praha (DTM hl. m. Prahy, 30. 11. 2026, veřejný výdej IS DMVS,
// obecné podmínky CC BY 4.0, upraveno pro hru). Žádná závislost na dostupnosti IPR3 ani t_0_-2.
export function prepareStefanik(world: BaseData, terrain: Terrain) {
  if (!terrain.installStefanik || !world.bridges.some(r => r.id === 905486584)) return null;
  try {
    const ids = stefanikSurfaceIds(world);
    const street = terrain.stefanikStreet(), profile = stefanikProfile({ waterLevelAsl: terrain.waterLevelAsl, heightAt: (x, z) => sampleHeight(street, x, z) });
    const deck = stefanikDeck(profile);
    const faces = stefanikSurfaceFaces(deck);
    const guards = [];
    const row: number[] = plan.knots.filter(([s]) => s >= 0 && s <= plan.widen).map(([s]) => s);
    row.push(plan.wide);
    // Vnější okraje přes řeku, nikoliv obrysy pruhů a přechodů uvnitř.
    for (const sign of [-1, 1]) {
      const edge = (s: number) => stefanikAxis.point(s, sign * ((s === plan.wide ? plan.headWidth : plan.halfWidth) - 0.1));
      const line: Point[] = row.map(edge);
      if (sign > 0) line.splice(-1, 0, ...landingGuards(edge(plan.widen), edge(plan.wide)));
      for (let i = 1; i < line.length; i++) {
        if (line[i - 1] === stefanikLanding[7] && line[i] === stefanikLanding[8]) continue;
        const [ax, az] = line[i - 1], [bx, bz] = line[i];
        guards.push({ ax, az, bx, bz, ha: profile.deckAt(ax, az)!, hb: profile.deckAt(bx, bz)!, hw: 0.1 });
      }
    }
    const join = terrain.installStefanik(street);
    const stairs = stefanikStairs(profile.deckAt(...stefanikLanding[7])!, terrain.waterLevelAsl, terrain.heightAt(402.7, -863.4));
    guards.push(...stairs.guards);
    return { ids, deck, faces, guards, stairs, join, deckAt: profile.deckAt };
  } catch (e) {
    // Změněný podklad: původní sestava se zatím vůbec nezačala vyřazovat.
    console.warn('Štefánikův most – ponechány původní pásy:', e);
    return null;
  }
}

import type { Terrain } from './Terrain';
import type { Bridges, DeckSeg, SolidParapetSpan } from './Bridges';
import { deckFrame } from './bridgeEdges';
import { parapetKey, parapetSamples, solidParapetGuard, type SolidParapetPiece } from './solidParapetData';

// Pevná zábrana patří jen tam, kde je za plným parapetem sráz přes 2 m. Pravidlo za hru
// neběží: volá ho tools/build-solid-parapets.ts a test, výsledek načítá solidParapetData.ts.

const SOLID_GUARD_CROSSINGS = [
  [2514.58, -3328.90, 32.47], // 51710564
  [2538.10, -3370.57, 31.17], // 52732186
  [-603.31, 687.54, 5.99], // 1353634448
  [-731.84, 4136.09, 9.69], [-733.55, 4136.0, 9.7], // 1038337224, obě části zlomu
  [3853.95, -1088.53, 31.98], [3854.25, -1088.81, 33.5], // 35588004, souběžné desky
] as const;

/** Nejmenší půdorysná vzdálenost dvou úseček; křížící se mají nulu. */
function segmentGap(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number): number {
  const turn = (px: number, pz: number, qx: number, qz: number, rx: number, rz: number) => (qx - px) * (rz - pz) - (qz - pz) * (rx - px);
  if (turn(ax, az, bx, bz, cx, cz) * turn(ax, az, bx, bz, dx, dz) < 0 &&
    turn(cx, cz, dx, dz, ax, az) * turn(cx, cz, dx, dz, bx, bz) < 0) return 0;
  const point = (px: number, pz: number, qx: number, qz: number, rx: number, rz: number) => {
    const vx = rx - qx, vz = rz - qz, t = Math.max(0, Math.min(1, ((px - qx) * vx + (pz - qz) * vz) / (vx * vx + vz * vz || 1)));
    return Math.hypot(px - qx - vx * t, pz - qz - vz * t);
  };
  return Math.min(point(ax, az, cx, cz, dx, dz), point(bx, bz, cx, cz, dx, dz),
    point(cx, cz, ax, az, bx, bz), point(dx, dz, ax, az, bx, bz));
}

function solidParapetCollision(bridges: Bridges, terrain: Terrain, parapet: SolidParapetSpan, out: SolidParapetPiece[]): void {
  const { span: s, offset, halfWidth } = parapet;
  const { ux, uz, length } = deckFrame(s.ax, s.az, s.bx, s.bz);
  if (length < 0.001) return;
  // Vzorků jsou desítky tisíc. Desky, které na sledovanou linii vůbec nedosáhnou,
  // se proto vyřadí předem, pro každou buňku indexu jen jednou.
  const nearLine = (lateral: number, reach: (o: DeckSeg) => number) => {
    const ax = s.ax + uz * lateral, az = s.az - ux * lateral, bx = s.bx + uz * lateral, bz = s.bz - ux * lateral;
    const cells = new Map<readonly DeckSeg[], readonly DeckSeg[]>();
    return (x: number, z: number): readonly DeckSeg[] => {
      const all = bridges.segsAt(x, z);
      let near = cells.get(all);
      if (!near) cells.set(all, near = all.filter(o => {
        const r = reach(o);
        return r === Infinity || segmentGap(ax, az, bx, bz, o.ax, o.az, o.bx, o.bz) <= r;
      }));
      return near;
    };
  };
  const supportReach = (o: DeckSeg) => o.floorAt ? Infinity : (o.supportHalfWidth ?? o.hw + 0.3) + 0.21;
  const sides = offset ? [Math.sign(offset)] : [-1, 1];
  const supports = sides.map(side => nearLine(offset + side * (halfWidth + 0.8), supportReach));
  const drop = (t: number, side: number) => {
    const base = s.ha + (s.hb - s.ha) * t, limit = base - 2;
    const px = s.ax + ux * length * t, pz = s.az + uz * length * t;
    // Terén je mnohem levnější než deskový index, stačí jediná vysoká opora.
    for (let distance = 3; distance <= 5; distance++) {
      const out = offset + side * (halfWidth + distance / 5);
      if (!(terrain.heightAt(px + uz * out, pz - ux * out) < limit)) return false;
    }
    const candidates = supports[offset ? 0 : (side + 1) / 2];
    for (let distance = 3; distance <= 5; distance++) {
      const out = offset + side * (halfWidth + distance / 5);
      const x = px + uz * out, z = pz - ux * out;
      const deck = bridges.deckAt(x, z, base + 0.6, undefined, undefined, candidates(x, z));
      if (deck !== null && !(deck < limit)) return false;
    }
    return true;
  };
  const crossing = nearLine(offset, () => 0.66);
  const acrossRoute = (t: number) => {
    const x = s.ax + ux * length * t + uz * offset, z = s.az + uz * length * t - ux * offset;
    const y = s.ha + (s.hb - s.ha) * t;
    return crossing(x, z).some(o => {
      const dx = o.bx - o.ax, dz = o.bz - o.az, l2 = dx * dx + dz * dz;
      if (l2 < 0.001) return false;
      const along = Math.max(0, Math.min(1, ((x - o.ax) * dx + (z - o.az) * dz) / l2));
      return Math.hypot(x - o.ax - dx * along, z - o.az - dz * along) < 0.65 &&
        Math.abs(y - (o.ha + (o.hb - o.ha) * along)) < 0.6;
    });
  };
  const open = (t: number) => {
    const x = s.ax + ux * length * t + uz * offset, z = s.az + uz * length * t - ux * offset;
    const y = s.ha + (s.hb - s.ha) * t;
    // Na těchto kříženích mapa vede pěší osu přes okraj horní desky.
    // Krátký průchod necháme volný i tam, kde napojení není v indexu desek.
    for (const [px, pz, py] of SOLID_GUARD_CROSSINGS) {
      // Math.hypot je drahý, nejdřív levný čtverec.
      if (Math.abs(y - py) < 0.6 && Math.abs(x - px) < 1.1 && Math.abs(z - pz) < 1.1 && Math.hypot(x - px, z - pz) < 1.1) return false;
    }
    return (offset ? drop(t, Math.sign(offset)) : drop(t, -1) !== drop(t, 1)) && !acrossRoute(t);
  };
  const samples = parapetSamples(length);
  let from = -1;
  for (let k = 0; k <= samples; k++) {
    if (k < samples && open((k + 0.5) / samples)) {
      if (from < 0) from = k;
    } else if (from >= 0) {
      const piece: SolidParapetPiece = [from, k, from > 0 || !open(0) ? 1 : 0, k < samples || !open(1) ? 1 : 0];
      from = -1;
      // Příliš krátký kus po zkrácení zmizí, do souboru nepatří.
      if (solidParapetGuard(parapet, piece)) out.push(piece);
    }
  }
}

/** Vybrané kusy parapetů podle mostu a strany (`parapetKey`). */
export function computeSolidParapets(bridges: Bridges, terrain: Terrain): Record<string, SolidParapetPiece[]> {
  const result: Record<string, SolidParapetPiece[]> = {};
  const seen = new Set<string>();
  for (const parapet of bridges.solidParapetSpans) {
    const key = parapetKey(parapet);
    const out: SolidParapetPiece[] = [];
    solidParapetCollision(bridges, terrain, parapet, out);
    // Dva parapety se stejným půdorysem by při načtení nešly rozlišit.
    if (seen.has(key) && (out.length || result[key])) throw Error(`Dva parapety na stejném místě: ${key}`);
    seen.add(key);
    if (out.length) result[key] = out;
  }
  return result;
}

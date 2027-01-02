/** Negrelliho viadukt (1850) a Karlínský spojovací viadukt (1871), volná díla.
 * Vyhlazený výškopis je stáhl k ulici: desku drží výška z DMP ČÚZK, pod ní stojí
 * prosté pilíře podle polí viaduktu. Kamenné oblouky zatím nejsou, nosníky z roku
 * 1981 a novější úpravy jsou jen prostá hmota (#1805). */
import * as THREE from 'three';
import data from '../data/negrelliViaduct.json';
import heights from '../data/bridgeDeckHeights.json';
import { Polyline } from '../core/util';

type Ground = { heightAt(x: number, z: number): number; waterLevelAsl: number };
export interface MasonryWall { ax: number; az: number; bx: number; bz: number; base: number; top: number }

/** Mostní koleje obou viaduktů (ID cest OSM). */
export const negrelliRails = new Set([
  1124807713, 1124807714, 4630018, 159048745, 1390054572, 239776761, 239776747, 357836514, 1488042430, 1488042431,
  1534007039, 1534007040, 809926839, 159048715, 4819575, 1416715462, 614445336, 597189781, 597189058, 614445335,
  759403617, 1390054575, 1390054574, 263086097,
]);
/** Druhé větve výhybek na severním konci: prodloužení os je svede zpět k první a z kolejnic by vznikla čočka. Deska je má dál. */
export const negrelliBranches = new Set([4630018, 1124807713]);
export const NEGRELLI_DEPTH = 0.8;
/** Dvě koleje viaduktu leží asi 4 m od sebe, spojovací rameno má jednu. */
const SINGLE = new Set([1416715462, 614445336, 597189781, 597189058, 614445335]);
export const negrelliHalfWidth = (id: number) => (SINGLE.has(id) ? 2.5 : 2.3);

/** Deska pokračuje po navazující koleji tam, kde ji dožene terén hry (body cest OSM). */
const NORTH_START: Record<number, number[]> = { 4630018: [1361.2, -1260.5], 159048745: [1361.2, -1260.5] };
const NORTH_END: Record<number, number[]> = { 1124807713: [1365.8, -1261.2], 1124807714: [1365.8, -1261.2] };
const SOUTH_END: Record<number, number[]> = {
  1390054575: [1707.2, -186, 1715.7, -185.3, 1723, -185.2],
  1390054574: [1697, -183.2, 1704, -182.1, 1712, -181.1],
};

export function negrelliAxis(id: number, p: ArrayLike<number>): ArrayLike<number> {
  const start = NORTH_START[id], end = NORTH_END[id] ?? SOUTH_END[id];
  return start || end ? [...(start ?? []), ...Array.from(p), ...(end ?? [])] : p;
}

/** Severní rampa (1,8 %) a jižní (1,7 %) dosednou na zem bez zlomu koleje. */
const NORTH = { from: -1240, to: -1261, x: 1366 }, SOUTH = { from: 1660, to: 1723, z: -185.2 };

export function negrelliProfile(id: number, p: ArrayLike<number>, out: number[], terrain: Ground) {
  const deck = (heights.decks as Record<string, { asl: number; aslEnd?: number }>)[id];
  if (!deck) return;
  const n = out.length, cum = [0];
  for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(p[2 * i] - p[2 * i - 2], p[2 * i + 1] - p[2 * i - 1]));
  const first = deck.asl - terrain.waterLevelAsl, last = (deck.aslEnd ?? deck.asl) - terrain.waterLevelAsl;
  for (let i = 0; i < n; i++) {
    const x = p[2 * i], z = p[2 * i + 1];
    let h = first + (last - first) * cum[i] / (cum[n - 1] || 1);
    if (z < NORTH.from) {
      const t = Math.min(1, (NORTH.from - z) / (NORTH.from - NORTH.to));
      h += (terrain.heightAt(NORTH.x, NORTH.to) + 0.05 - h) * t;
    } else if (x > SOUTH.from && z > -250) {
      const t = Math.min(1, (x - SOUTH.from) / (SOUTH.to - SOUTH.from));
      h += (terrain.heightAt(SOUTH.to, SOUTH.z) + 0.05 - h) * t;
    }
    out[i] = Math.max(h, terrain.heightAt(x, z) + 0.02);
  }
}

/** Koleje viaduktu pro kreslení v dlaždicích a pro Transit: prodloužené osy a výška desky v bodě u nich.
 * `level` vrací null dál než `within` m od os. Výška je stejná jako u desky v Bridges (`negrelliProfile` po lomených bodech osy). */
export function negrelliDeck(rails: readonly { id: number; p: ArrayLike<number> }[], terrain: Ground) {
  const lines = rails.filter(r => negrelliRails.has(r.id) && !negrelliBranches.has(r.id)).map(r => {
    const p = Array.from(negrelliAxis(r.id, r.p)), h = new Array<number>(p.length / 2).fill(0);
    negrelliProfile(r.id, p, h, terrain);
    return { id: r.id, p, h };
  });
  const level = (x: number, z: number, within = 3): number | null => {
    let best = within * within, y: number | null = null;
    for (const { p, h } of lines) for (let i = 1; i < h.length; i++) {
      const ax = p[2 * i - 2], az = p[2 * i - 1], dx = p[2 * i] - ax, dz = p[2 * i + 1] - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      const d = (x - ax - t * dx) ** 2 + (z - az - t * dz) ** 2;
      if (d < best) { best = d; y = h[i - 1] + (h[i] - h[i - 1]) * t; }
    }
    return y;
  };
  return { lines, level };
}

/** Plné opěry místo pilířů, kde deska dobíhá na násep. */
const isAbutment = (x: number, z: number) => z < -1243 || (x > 1699 && z > -250);
const isSingle = (x: number, z: number) => z > -425 && x < 1600;

function block(x: number, z: number, angle: number, along: number, across: number, bottom: number, top: number) {
  return new THREE.BoxGeometry(across, top - bottom, along).rotateY(angle).translate(x, (top + bottom) / 2, z);
}
/** Pilíř bez horní a spodní stěny: jedna je v desce, druhá v zemi. */
function shaft(...args: Parameters<typeof block>) {
  const box = block(...args), index = Array.from(box.index!.array);
  box.setIndex([...index.slice(0, 12), ...index.slice(24)]);
  return box;
}

interface Edge { x: number; z: number; y: number }

/** Úseky poprsních zdí po obrysu sjednocených desek všech kolejí. `segments` se kreslí; `hidden` drží jen kolizi:
 * mezery mezi deskami, zdi v průjezdném profilu a čela volných konců. `clear` = osy kolejí i s pokračováním. */
export function parapetRuns(terrain: Ground, deckAt: (x: number, z: number) => number | null, rails: readonly { id: number; p: ArrayLike<number> }[]) {
  const lines = rails.map(r => ({ line: new Polyline(Array.from(negrelliAxis(r.id, r.p))), half: negrelliHalfWidth(r.id) }));
  const ends = lines.flatMap(({ line, half }) => [0, 1].map((end) => {
    const s = end * line.length, [x, z] = line.sample(s), [ax, az] = line.sample(Math.max(0, s - 0.5)), [bx, bz] = line.sample(Math.min(line.length, s + 0.5));
    const length = Math.hypot(bx - ax, bz - az) || 1, out = end ? 1 : -1;
    return { x, z, ux: out * (bx - ax) / length, uz: out * (bz - az) / length, half, line, end };
  }));
  // Volný konec: nic na něj nenavazuje opačným směrem, kolej z něj pokračuje po zemi nebo do sousední desky.
  const free = new Set(ends.filter(e => !ends.some(o => o !== e && Math.hypot(o.x - e.x, o.z - e.z) < 1 && o.ux * e.ux + o.uz * e.uz < -0.5)));
  const clear = lines.map(({ line, half }) => {
    const points = Array.from({ length: line.pts.length / 2 }, (_, i) => [line.pts[2 * i], line.pts[2 * i + 1]]);
    // Navázaný konec o metr, aby ve spoji dvou cest nezůstalo slepé místo.
    for (const e of ends) if (e.line === line) {
      const reach = free.has(e) ? 25 : 1;
      points[e.end ? 'push' : 'unshift']([e.x + e.ux * reach, e.z + e.uz * reach]);
    }
    return { line: new Polyline(points.flat()), half };
  });
  // Deska končí rovně: bod za koncem koleje v ní neleží.
  const covered = (x: number, z: number) => lines.some(({ line, half }) => {
    const { s, d } = line.projectWithin(x, z, half - 0.25);
    return d < half - 0.25 && s > 0.05 && s < line.length - 0.05;
  });
  /** Zeď by stála v cizím průjezdném profilu, nebo jen kryje úzkou mezeru mezi dvěma deskami. */
  const unseen = (own: number, x: number, z: number, cx: number, cz: number) => clear.some(({ line, half }, j) => {
    const { s, d } = line.projectWithin(x, z, Math.max(1.75, half + 1.5));
    if (d < 1.75) return true;
    if (j === own || d >= half + 1.5) return false;
    const [qx, qz] = line.sample(s);
    return (qx - cx) * (x - cx) + (qz - cz) * (z - cz) > half * half;
  });
  const segments: [Edge, Edge][] = [], hidden: [Edge, Edge][] = [];
  for (const e of free) {
    const y = deckAt(e.x - e.ux * 0.1, e.z - e.uz * 0.1);
    if (y === null || y - terrain.heightAt(e.x, e.z) < 0.5) continue;
    if (ends.some(o => o !== e && Math.hypot(o.x - e.x, o.z - e.z) < 1) || covered(e.x + e.ux * 0.6, e.z + e.uz * 0.6)) continue;
    const off = e.half + 0.1;
    hidden.push([{ x: e.x - e.uz * off, z: e.z + e.ux * off, y }, { x: e.x + e.uz * off, z: e.z - e.ux * off, y }]);
  }
  for (const [own, { line, half }] of lines.entries()) {
    const count = Math.max(1, Math.ceil(line.length));
    for (const side of [-1, 1]) {
      let run: Edge[] = [], into = segments;
      // Vzorky po metru sloučit do rovných dílů: nejvýš 12 m, odchylka do 10 cm.
      const flush = () => {
        for (let from = 0; from < run.length - 1;) {
          let to = from + 1;
          while (to + 1 < run.length && to + 1 - from <= 12 && straight(run, from, to + 1)) to++;
          into.push([run[from], run[to]]);
          from = to;
        }
        run = [];
      };
      for (let k = 0; k <= count; k++) {
        const s = k * line.length / count, [x, z] = line.sample(s);
        const [ax, az] = line.sample(Math.max(0, s - 0.5)), [bx, bz] = line.sample(Math.min(line.length, s + 0.5));
        const length = Math.hypot(bx - ax, bz - az) || 1, off = side * (half + 0.1);
        const ex = x - (bz - az) / length * off, ez = z + (bx - ax) / length * off;
        const y = deckAt(x, z);
        if (y === null || y - terrain.heightAt(x, z) < 0.5 || covered(ex, ez)) { flush(); continue; }
        const point = { x: ex, z: ez, y }, list = unseen(own, ex, ez, x, z) ? hidden : segments;
        // Při přechodu na skrytou zeď patří dílek mezi vzorky do kolize, ne do kresby.
        if (list !== into) {
          const last = run.at(-1);
          flush();
          into = list;
          if (last) hidden.push([last, point]);
        }
        run.push(point);
      }
      flush();
    }
  }
  return { segments, hidden, clear };
}

function straight(run: Edge[], from: number, to: number) {
  const a = run[from], b = run[to], length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  for (let i = from + 1; i < to; i++) {
    const p = run[i], t = ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / (length * length);
    const off = Math.abs((p.x - a.x) * (b.z - a.z) - (p.z - a.z) * (b.x - a.x)) / length;
    if (off > 0.1 || Math.abs(p.y - a.y - (b.y - a.y) * t) > 0.1) return false;
  }
  return true;
}

/** Pilíře, opěry a plné poprsní zdi po obou stranách celé desky. */
export function negrelliMasonry(terrain: Ground, deckAt: (x: number, z: number) => number | null,
  walls: MasonryWall[], support: (x: number, z: number, bottom: number, top: number, halfWidth: number) => void,
  rails: readonly { id: number; p: ArrayLike<number> }[]) {
  // Poprsní zdi a část pilířů zvlášť: do vzdálené siluety nepatří.
  const piers: THREE.BufferGeometry[] = [], parapets: THREE.BufferGeometry[] = [];
  const solid = (x: number, z: number, angle: number, along: number, across: number, bottom: number, top: number, list = piers) => {
    list.push(shaft(x, z, angle, along, across, bottom, top));
    const ux = Math.sin(angle) * along / 2, uz = Math.cos(angle) * along / 2;
    const vx = Math.cos(angle) * across / 2, vz = -Math.sin(angle) * across / 2;
    const corners = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => [x + a * ux + b * vx, z + a * uz + b * vz]);
    for (let i = 0; i < 4; i++) {
      const [ax, az] = corners[i], [bx, bz] = corners[(i + 1) % 4];
      walls.push({ ax, az, bx, bz, base: bottom, top });
    }
  };
  for (const [i, [x, z, angle, along, across]] of data.piers.entries()) {
    const y = deckAt(x, z);
    if (y === null) continue;
    const bottom = terrain.heightAt(x, z) - 0.35, top = y - NEGRELLI_DEPTH;
    if (top - bottom < 0.7) continue;
    // Z kilometrové dálky stačí říční a každý druhý pilíř na souši (úzký dřík má pod pixel).
    solid(x, z, angle, along, across, bottom, top, along < 3 && i % 2 ? parapets : piers);
    // Úzký dřík je z Petřína (přes 2,5 km) pod pixel.
    if (along < 3) (i % 2 ? parapets : piers).at(-1)!.userData.thin = true;
    support(x, z, bottom, top, across / 2);
  }
  const axis = data.axis;
  for (let i = 1; i < axis.length; i++) {
    const [ax, az] = axis[i - 1], [bx, bz] = axis[i];
    const length = Math.hypot(bx - ax, bz - az), count = Math.max(1, Math.ceil(length / 12));
    const ux = (bx - ax) / length, uz = (bz - az) / length, angle = Math.atan2(ux, uz);
    for (let k = 0; k < count; k++) {
      const s = (k + 0.5) * length / count, x = ax + ux * s, z = az + uz * s;
      const y = deckAt(x, z);
      if (y === null) continue;
      const single = isSingle(x, z), across = single ? 4.6 : 8.4, piece = length / count;
      // Opěra po krátkých dílech: její čelo nesmí zasáhnout do pěšiny pod koncem mostu.
      const steps = Math.ceil(piece / 2);
      for (let j = 0; j < steps; j++) {
        const t = s - piece / 2 + (j + 0.5) * piece / steps, px = ax + ux * t, pz = az + uz * t;
        const top = (deckAt(px, pz) ?? y) - NEGRELLI_DEPTH, bottom = terrain.heightAt(px, pz) - 0.35;
        if (isAbutment(px, pz) && top - bottom > 0.3) solid(px, pz, angle, piece / steps + 0.05, across, bottom, top);
      }
    }
  }
  const { segments, hidden } = parapetRuns(terrain, deckAt, rails);
  // Po viaduktu se od náspu dá dojít pěšky, zdi proto drží i kolizi.
  for (const [a, b] of [...segments, ...hidden]) {
    walls.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, base: Math.min(a.y, b.y) - NEGRELLI_DEPTH, top: Math.max(a.y, b.y) + 1.1 });
  }
  for (const [a, b] of segments) {
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const wall = block(0, 0, 0, length + 0.15, 0.4, -NEGRELLI_DEPTH, 1.1);
    const position = wall.getAttribute('position');
    // Poprsní zeď sleduje sklon: konce kvádru posunout na výšku desky.
    for (let v = 0; v < position.count; v++) {
      position.setY(v, position.getY(v) + a.y + (b.y - a.y) * (position.getZ(v) / length + 0.5));
    }
    wall.rotateY(Math.atan2(b.x - a.x, b.z - a.z)).translate((a.x + b.x) / 2, 0, (a.z + b.z) / 2);
    parapets.push(wall);
  }
  return { piers, parapets };
}

/** Závěs troleje u Bubenské (1369; −1214) vycházel do desky; lano smí výš jen pod podhled. */
export const NEGRELLI_ANCHOR = { x: 1369.4, z: -1214.1, radius: 4 };
export function negrelliAnchorLid(x: number, z: number, underside: number | undefined, y: number) {
  return underside !== undefined && Math.hypot(x - NEGRELLI_ANCHOR.x, z - NEGRELLI_ANCHOR.z) < NEGRELLI_ANCHOR.radius
    ? Math.min(y, underside - 0.1) : y;
}

import { BoxGeometry, BufferGeometry, CylinderGeometry, Float32BufferAttribute } from 'three';
import type { Terrain } from './Terrain';
import { deckFrame, type DeckSeg } from './bridgeEdges';
import { KAMPA_AXIS, KAMPA_END as END, kampaHalf, kampaRaise, kampaWalks } from './kampaPaving';
import { NORTH_GRADE, SOUTH_GRADE } from './kampaNorthLevels';
import { lerp } from '../core/util';

export const KAMPA_NORTH = 28702005;
const WING = 1.2; // vodní buňka na západě sahá až 1,06 m za severní uzel
/** osa zábradlí od osy mostu */
const RAIL = 2.96;
/** Bronzově hnědý nátěr zábradlí podle fotografií (Wikimedia Commons, „Most na Kampu“, ŠJů, CC BY-SA 3.0). */
export const KAMPA_RAIL = '#6b5a38';
/**
 * Zábradlí podle fotografií: kamenné sloupky stojí na rozích mostku u vody a od nich pokračuje zábradlí po hraně břehu.
 * Hodnoty jsou 0,3 m za obrysem koryta (canal.ts): `post` = vzdálenost sloupku od konce osy směrem na mostek, `line` = [d, n]
 * lomových bodů po břehu. Každé křídlo dojde k domu nebo ke klenbě Karlova mostu, u mostku tak není volný pád do vody.
 */
type Point = [d: number, n: number];
const WINGS: readonly { north: boolean; side: 1 | -1; post: number; line: readonly Point[] }[] = [
  { north: false, side: -1, post: 1.5, line: [[-1.53, -5.98], [-2.55, -5.92], [-1.85, -12.18], [-0.72, -13.15]] }, // ke klenbě Karlova mostu
  { north: false, side: 1, post: 1.3, line: [[-1.24, 5.71], [0.2, 10.26], [1.63, 10.94], [2.57, 16.25], [-0.23, 25.19]] }, // k domu na Kampě
  { north: true, side: -1, post: 1.2, line: [[-0.88, -6.8], [-0.92, -12.07], [-11.37, -34.45]] }, // pod klenbou až k domku za mostem
  { north: true, side: 1, post: 1.6, line: [[-1.7, 4.35]] }, // k domu
];
type Spot = [x: number, y: number, z: number];
type Wall = { ax: number; az: number; bx: number; bz: number; base: number; top: number };

/** Ověřená osa severního vjezdu: zachovat jeho vlastní rampy i při syntetickém OSM id v testech. */
export function isKampaNorth(seg: DeckSeg): boolean {
  return seg.hw === 3.05 && seg.ax === KAMPA_AXIS.ax && seg.az === KAMPA_AXIS.az && seg.bx === KAMPA_AXIS.bx && seg.bz === KAMPA_AXIS.bz;
}


/** Kvádr mezi dvěma body s šikmým horním i dolním okrajem: `y0` a `y1` = výšky spodku a vršku na obou koncích. */
function slanted([ax, , az]: Spot, [bx, , bz]: Spot, width: number, y0: [number, number], y1: [number, number]): BufferGeometry {
  const g = new BoxGeometry(width, 1, Math.hypot(bx - ax, bz - az)), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, (p.getY(i) > 0 ? y1 : y0)[p.getZ(i) < 0 ? 0 : 1]);
  g.computeVertexNormals();
  return g.rotateY(Math.atan2(bx - ax, bz - az)).translate((ax + bx) / 2, 0, (az + bz) / 2);
}

/** Vynechá spodní líc kvádru: u země ho není vidět a ušetří 2 trojúhelníky. */
function openBottom(g: BufferGeometry): BufferGeometry {
  return g.setIndex(Array.from(g.index!.array).filter((_, i) => i < 18 || i >= 24)); // pořadí lící BoxGeometry: +x, −x, +y, −y, +z, −z
}

/** Kovové zábradlí po spojnici bodů na podlaze: madlo, spodní pás a svislé ploché tyče (jen dva líce, 4 trojúhelníky). */
function ironRail(a: Spot, b: Spot): BufferGeometry[] {
  const [dx, dz] = [b[0] - a[0], b[2] - a[2]], length = Math.hypot(dx, dz), ux = dx / length, uz = dz / length;
  const bars = Math.max(1, Math.round(length / 0.24)), pos: number[] = [], nor: number[] = [], idx: number[] = [];
  for (let i = 0; i < bars; i++) for (const face of [-1, 1]) {
    const t = (i + 0.5) / bars, y = lerp(a[1], b[1], t), x = a[0] + dx * t, z = a[2] + dz * t, k = pos.length / 3;
    for (const [w, h] of [[-0.014, 0.14], [0.014, 0.14], [0.014, 1], [-0.014, 1]]) {
      pos.push(x + ux * w * face, y + h, z + uz * w * face);
      nor.push(-uz * face, 0, ux * face);
    }
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  const band = (low: number, high: number) => slanted(a, b, 0.05, [a[1] + low, b[1] + low], [a[1] + high, b[1] + high]);
  return [g, openBottom(band(0.13, 0.17)), band(0.98, 1.03)];
}

/** Dvě předpolí V019. Původní kvádr (včetně přesahu, podhledu a sklonu) se nemění.
 * d roste vždy na břeh, n na obou koncích doprava při pohledu z Kampy. */
export function kampaNorth(seg: DeckSeg, slab: BufferGeometry, terrain: Pick<Terrain, 'heightAt' | 'isWater'>, maxGrade: number) {
  const { ax, az, bx, bz, ha, hb, hw } = seg;
  if (!isKampaNorth(seg)) return null;
  const { length, ux, uz, station, offset } = deckFrame(ax, az, bx, bz);
  const at = (s: number, n: number): [number, number] => [ax + s * ux - n * uz, az + s * uz + n * ux];
  const walls: Wall[] = [], guards: BufferGeometry[] = [], rails: BufferGeometry[] = [];
  const deckY = (s: number) => lerp(ha, hb, s / length), wingAt = (north: boolean, d: number, n: number) => at(north ? length + d : -d, n);
  const post = (north: boolean, side: number) => WINGS.find((w) => w.north === north && w.side === side)!.post;
  /** úsek zábradlí na desce podle strany [od, do] (m od začátku osy) */
  const span = (side: 1 | -1): [number, number] => [post(false, side), length - post(true, side)];
  for (const side of [1, -1] as const) {
    const ends = span(side).map((s): Spot => { const [x, z] = at(s, side * RAIL); return [x, deckY(s) + kampaRaise(s), z]; });
    rails.push(...ironRail(ends[0], ends[1]));
    for (const [x, y, z] of ends) guards.push(new CylinderGeometry(0.19, 0.22, 1.27, 8).translate(x, y + 0.515, z));
    // Spodek kolize zůstává na desce.
    const [[ax, , az], [bx, , bz]] = ends;
    walls.push({ ax, az, bx, bz, base: Math.min(ha, hb), top: Math.max(ha, hb) + 1.22 });
  }
  for (const w of WINGS) {
    const on = ([x, z]: [number, number]): Spot => [x, terrain.heightAt(x, z) + 0.05, z];
    let a = on(wingAt(w.north, -w.post, w.side * RAIL));
    for (const [i, end] of w.line.entries()) {
      const [x, z] = wingAt(w.north, ...end), [x0, , z0] = a, steps = Math.ceil(Math.hypot(x - x0, z - z0) / 2);
      const spots = Array.from({ length: steps + 1 }, (_, k) => on([lerp(x0, x, k / steps), lerp(z0, z, k / steps)]));
      for (let k = 0; k < steps;) {
        // nejdelší úsek, který se od terénu neodchýlí o víc než 3 cm
        let to = steps;
        while (to > k + 1 && spots.slice(k + 1, to).some((q, i) => Math.abs(q[1] - lerp(spots[k][1], spots[to][1], (i + 1) / (to - k))) > 0.03)) to--;
        const b = spots[to];
        k = to;
        rails.push(...ironRail(a, b));
        walls.push({ ax: a[0], az: a[2], bx: b[0], bz: b[2], base: Math.min(a[1], b[1]) - 0.1, top: Math.max(a[1], b[1]) + 1.1 });
        a = b;
      }
      if (i < w.line.length - 1) rails.push(openBottom(new BoxGeometry(0.07, 1.11, 0.07)).rotateY(Math.atan2(x - x0, z - z0)).translate(a[0], a[1] + 0.505, a[2]));
    }
  }

  /** o kolik je dlažba předpolí nejméně nad terénem (m): jako pás ulice, nad pěšími pásy (surfaceLevels.ts) */
  const LIFT = 0.05;
  function approach(north: boolean) {
    const point = (d: number, n: number) => at(north ? length + d : -d, n);
    const bank = (d: number, n: number) => terrain.heightAt(...point(d, n));
    // Navázat na skutečnou horní hranu nakloněného segmentBox, ne uvnitř přesahu.
    const { position, normal } = slab.attributes;
    let start = 0, head = 0;
    for (let i = 0; i < position.count; i++) {
      if (normal.getY(i) < 0.99) continue;
      const s = station(position.getX(i), position.getZ(i));
      const d = north ? s - length : -s;
      if (d > start) { start = d; head = position.getY(i); }
    }
    if (!(start > 0.25 && start < 0.35)) return null;
    const rows = north
      ? [start, 0.5, 1.05, WING, 1.4, 1.75, 2.25, 3, 3.5, 4, 4.75, 5.5, 6, 6.3, 6.5, 7, 7.4, END]
      : [start, 0.8, 1.5, 2, 2.5, 3, 3.5, 4, 4.75, 5.5, 6, 6.5, 7, 7.4, END];
    const east = north ? 3.55 : hw;
    const west = (d: number) => north ? 6.6 - 2.75 * Math.min(1, d / 4) : hw;

    // Relativní spád DI ukotvit k hernímu terénu, ne přenést absolutní kótu
    // na nižší herní most. Ve 4 m hlídat dosažitelnost z obou stran.
    const grade = north ? NORTH_GRADE : SOUTH_GRADE;
    const target = bank(END, 0) - (END - 4) * grade;
    const reach = (4 - start) * maxGrade;
    const middle = Math.max(head - reach, Math.min(head + reach, target));
    if (Math.abs(middle - bank(END, 0)) > maxGrade * (END - 4)) return null;
    function height(d: number, n: number): number {
      const edge = n < 0 ? -west(d) : east, rim = north && n === edge;
      // dlažba leží nad terénem jako pás ulice, jinak by mezi vrcholy sítě vyčníval
      const y = bank(d, n) + (rim ? LIFT / 2 : LIFT);
      if (d <= start && Math.abs(n) <= hw) return lerp(north ? hb : ha, head, d / start);
      if (d === END || rim) return y;
      if (!north) {
        // Napříč rovná, k zemi se vyrovná až na posledních metrech za koncem zdí.
        const blend = Math.max(0, (d - 5) / (END - 5)) ** 2;
        const ramp = d <= 4 ? lerp(head, middle, (d - start) / (4 - start)) : lerp(middle, bank(END, 0), (d - 4) / (END - 4));
        return Math.max(y, ramp + blend * (bank(END, n) - bank(END, 0)));
      }
      const flat = n > 0 ? 0.8 : hw / 3;
      const inner = Math.sign(n) * Math.min(Math.abs(n), flat);
      const ramp = d <= 4 ? lerp(head, middle, (d - start) / (4 - start)) : lerp(middle, bank(END, inner), (d - 4) / (END - 4));
      // Přechod od středního pruhu k pěšinám (#705, #720).
      const cross = lerp(ramp, bank(d, edge), Math.max(0, Math.abs(n) - flat) / (Math.abs(edge) - flat));
      const fall = Math.hypot(d - start, Math.max(0, Math.abs(n) - hw));
      const limit = head - 0.78 * fall;
      // Krátký východní výběh: nejstrmější část zůstane za zalomením parapetu.
      const bend = 2 * hw / 3;
      if (n > bend + 1e-6) {
        return Math.max(y, lerp(height(d, bend), bank(d, east), (n - bend) / (east - bend)));
      }
      return Math.max(y, cross, limit);
    }

    const columns = (d: number) => {
      const ns = Array.from({ length: 13 }, (_, j) => hw * (j - 6) / 6);
      if (north) {
        for (let j = 0; j < 5; j++) ns.push(lerp(-west(d), -hw, j / 5));
        ns.push(0.8, east);
      }
      return ns.sort((a, b) => a - b);
    };
    const stride = columns(start).length;
    const vertices: number[] = [];
    const strips: number[][] = [];
    for (const [i, d] of rows.entries()) {
      const faces: number[] = [];
      strips.push(faces);
      for (const [j, n] of columns(d).entries()) {
        const [x, z] = point(d, n);
        const active = !north || d >= WING || j >= 5;
        if (active && terrain.isWater(x, z)) return null;
        vertices.push(x, height(d, n), z);
        if (!i || !j || (north && d <= WING && j <= 5)) continue;
        const k = i * stride + j, a = k - stride - 1, b = a + 1, c = k - 1;
        const flip = north && n > 0 && n <= 2 * hw / 3 + 1e-6 && d <= 1.4;
        const quad = flip ? [a, b, k, a, k, c] : [a, b, c, k, c, b];
        if (!north) quad.reverse();
        faces.push(...quad);
      }
    }
    const surface = new BufferGeometry();
    surface.setAttribute('position', new Float32BufferAttribute(vertices, 3));
    surface.setIndex(strips.flat());
    surface.computeVertexNormals();

    // Boky uzavřít až k terénu podezdívkou v rovině dlažby.
    const run = (points: Point[]) => {
      for (let i = 1; i < points.length; i++) {
        const [from, to] = [points[i - 1], points[i]], [[ax, az], [bx, bz]] = [point(...from), point(...to)], ya = height(...from), yb = height(...to);
        const base = Math.min(bank(...from), bank(...to), ya, yb) - 0.05;
        guards.push(slanted([ax, ya, az], [bx, yb, bz], 0.18, [base, base], [ya + 0.01, yb + 0.01]));
      }
    };
    if (north) {
      run([...columns(WING).slice(0, 6), -RAIL].map((n): Point => [WING, n]));
      run([[WING, -RAIL], [0.1, -RAIL]]);
      run([[start, 2.38], [start, east]]);
    } else for (const side of [1, -1]) run([0.1, 3.5, 5, 5.75, 6.5, 7.4].map((d): Point => [d, side * RAIL]));

    // Stejné trojúhelníky jako v dávce mostů. Stačí prohledat jeden příčný pás.
    function floorAt(d: number, n: number, x: number, z: number) {
      if (d < start) return Math.abs(n) <= hw ? lerp(north ? hb : ha, head, d / start) : null;
      if (d > END + 1e-8 || n < -west(d) - 1e-8 || n > east + 1e-8) return null;
      const row = rows.findIndex(end => end > d + 1e-8);
      const faces = strips[row < 0 ? rows.length - 1 : row];
      for (let i = 0; i < faces.length; i += 3) {
        const a = 3 * faces[i], b = 3 * faces[i + 1], c = 3 * faces[i + 2];
        const dx = x - vertices[a], dz = z - vertices[a + 2];
        const u = vertices[b] - vertices[a], v = vertices[b + 2] - vertices[a + 2];
        const w = vertices[c] - vertices[a], t = vertices[c + 2] - vertices[a + 2];
        const det = u * t - v * w;
        const s = (dx * t - dz * w) / det, r = (dz * u - dx * v) / det;
        if (s >= -1e-8 && r >= -1e-8 && s + r <= 1 + 1e-8) {
          return vertices[a + 1] + s * (vertices[b + 1] - vertices[a + 1]) + r * (vertices[c + 1] - vertices[a + 1]);
        }
      }
      return null;
    }
    return { surface, floorAt, start, head };
  }

  const south = approach(false), north = approach(true);
  if (!south || !north) return null;
  const flatAt = (x: number, z: number) => {
    const s = station(x, z), n = -offset(x, z);
    if (s < 0) return south.floorAt(-s, n, x, z);
    if (s > length) return north.floorAt(s - length, n, x, z);
    return Math.abs(n) <= hw ? lerp(ha, hb, s / length) : null;
  };
  /** podlaha i se zvednutými chodníky */
  const floorAt = (x: number, z: number) => {
    const y = flatAt(x, z), s = station(x, z), n = Math.abs(offset(x, z));
    return y === null || n > hw || n < kampaHalf(s) ? y : y + kampaRaise(s);
  };
  const [x0, z0] = at(-END, 0), [x1, z1] = at(length + END, 0);
  // Dlážděná vozovka i na samotném mostě, o 2 cm nad nosnou deskou včetně jejích přesahů až k předpolím.
  const from = -south.start, to = length + north.start, ya = south.head + 0.02, yb = north.head + 0.02;
  const deck = new BufferGeometry();
  // na obou koncích doběhne k předpolí, jinak by přes vozovku svítila hrana
  const pos: number[] = [], idx: number[] = [], put = (s: number, n: number, y: number) => { const [x, z] = at(s, n); pos.push(x, y, z); };
  for (const [s0, s1] of [[from - 0.08, from], [from, to], [to, to + 0.08]]) {
    const cols = s0 === from ? 1 : 12, first = pos.length / 3, y = (s: number, n: number) => s === from ? ya : s === to ? yb : flatAt(...at(s, n * (1 - 1e-6)))! + 0.002;
    for (let j = 0; j <= cols; j++) for (const s of [s0, s1]) put(s, lerp(-hw, hw, j / cols), y(s, lerp(-hw, hw, j / cols)));
    for (let j = 0; j < cols; j++) { const k = first + j * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
  }
  deck.setAttribute('position', new Float32BufferAttribute(pos, 3));
  deck.setIndex(idx);
  deck.computeVertexNormals();
  for (let i = 0; i < pos.length / 3; i++) deck.attributes.normal.setXYZ(i, 0, 1, 0);
  const drawn = (s: number, n: number) => s >= from - 1e-6 && s <= to ? lerp(ya, yb, (s - from) / (to - from)) : flatAt(...at(s, n * (1 - 1e-6)))!;
  const walks = kampaWalks(at, drawn, hw, south.start);
  return { floorAt, bounds: { ax: x0, az: z0, bx: x1, bz: z1, hw: 6, ha, hb },
    paving: [deck, south.surface, north.surface, walks], walls, guards, rails, span };
}

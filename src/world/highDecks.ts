// Mosty, které vyhlazený výškopis stáhl k ulici: desku drží skutečná výška z DMP ČÚZK (#1805: bez detailu).
// Násep pod nájezdy nahrazují plné opěry, nad přemosťovanou ulicí zůstává celé rozpětí volné.
import deckHeights from '../data/bridgeDeckHeights.json';

type XZ = [number, number];
interface Approach {
  /** Lomené body nájezdu od konce mostu (osy cest z OpenStreetMap). */
  via: XZ[];
  /** Podélný sklon dolů od desky; 0 = deska zůstává vodorovně, dokud ji nedožene terén. */
  grade: number;
}
interface Site {
  /** Nájezd u prvního a u posledního bodu mostu. */
  start: Approach; end: Approach;
  /** Tloušťka desky, kde výchozí (1,4 m) ubírá podjezdu. */
  slab?: number;
  /** Hladký parapet vlastní barvy místo kamene opěr. */
  parapet?: string;
  /** Úzká lávka: sloup pouliční lampy by stál v cestě. */
  noPoles?: boolean;
  /** Prosté schody od pěšiny, kterou opěra odřízla: z uzlu na ose nájezdu směrem k `toward`. */
  stair?: { id: number; node: XZ; toward: XZ };
}

/** Zapnuto jen pro vyjmenované mosty; další místo znamená záznam tady a výšku v datovém souboru. */
const SITES: Record<number, Site> = {
  // most Velká Hrabovka přes Husitskou (cyklostezka po bývalé trati)
  172856036: {
    // Koruna náspu na západě ve vyhlazeném terénu chybí, proto 5% rampa.
    start: { via: [[1643.5, 77.3], [1631.4, 82.4], [1618, 86.9], [1605.6, 90.5]], grade: .05 },
    end: { via: [[1714.6, 44.7], [1735.2, 37.6], [1752.5, 32.5]], grade: 0 },
    stair: { id: 910804963, node: [1654.5, 72.3], toward: [1661.4, 78] },
  },
  // lávka pro pěší a kola přes Chotkovu mezi Letenskými a Chotkovými sady
  25401460: {
    start: { via: [[-812.9, -779], [-806, -779.5]], grade: .1 },
    end: { via: [[-870.4, -774.7], [-873.8, -780.5]], grade: .1 },
    slab: .6,
    parapet: '#b9b8b3',
    noPoles: true,
  },
};

/** Mosty se skutečnou výškou desky (testy je projdou všechny). */
export const HIGH_DECK_IDS = Object.keys(SITES).map(Number);
export const highDeckParapet = (id: number): string | undefined => SITES[id]?.parapet ?? (id in LINES ? LINE_PARAPET : undefined);
export const highDeckSlab = (id: number): number | undefined => SITES[id]?.slab ?? CRESTS[id]?.slab ?? LINES[id]?.slab ?? SLABS[id];

/**
 * Silniční mosty, kde stačí přerovnat profil uvnitř délky mostu: konce zůstávají, sousední silnice se nemění.
 * `from`–`to` je vrchol ve vzdálenosti od prvního bodu mostu, jeho výšku drží datový soubor.
 */
const CRESTS: Record<number, { from: number; to: number; slab: number }> = {
  // Povltavská nad Zenklovou; tenčí deska kvůli troleji pod ní
  134468539: { from: 52, to: 70, slab: .8 },
  // Jižní spojka nad Spořilovskou (pás s autobusy pod ním); výška je jen přiblížení podle DMP
  1240416828: { from: 32, to: 52, slab: .8 },
};

/**
 * Společný uzel mostů, který vyhlazený výškopis stáhl do zářezu: deska vede od vzdálených konců (beze změny)
 * přímo do výšky uzlu z datového souboru. Terén ani sousední silnice se nemění.
 */
const JOINT: { x: number; z: number; ids: number[] } = { x: 4082.4, z: 4106.1, ids: [1320073815, 892766996, 495684637] };
export const JOINT_IDS = JOINT.ids;

/**
 * Po zvednutí leží u Spořilovské oba směry Jižní spojky ve stejné výšce a jejich desky (osy 15,1 m od sebe)
 * se překrývají, takže by zábradlí uprostřed vypadlo. Svodidlo nese deska `id` uprostřed mezi vozovkami.
 */
export const SHARED_MEDIAN = { id: 1240416828, opposite: [1320073815, 892766996], offset: 7.55 };
/** Sjezd, který začíná uvnitř hlavní vozovky: jeho čáry se na ní nekreslí. `half` = polovina hlavní vozovky. */
export const MERGED_LINK = { id: 495684637, into: 892766996, half: 7 };

/** Části úseku čáry a–b (v m), které neleží na hlavní vozovce; hranice se dohledá půlením. */
export function offMain(a: number, b: number, onMain: (s: number) => boolean): [number, number][] {
  const count = Math.max(1, Math.ceil((b - a) / .5)), out: [number, number][] = [];
  const edge = (lo: number, hi: number): number => {
    const inside = onMain(lo);
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) / 2;
      if (onMain(mid) === inside) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  };
  let last = a, on = onMain(a), from = on ? null : a;
  for (let i = 1; i <= count; i++) {
    const s = a + (b - a) * i / count, now = onMain(s);
    if (now !== on) {
      const cut = edge(last, s);
      if (now) { out.push([from!, cut]); from = null; } else from = cut;
      on = now;
    }
    last = s;
  }
  if (from !== null) out.push([from, b]);
  return out;
}

/** Jen tenčí deska (bez změny výšky): železnice nad ulicí V Korytech a mosty se společným uzlem. */
const SLABS: Record<number, number> = {
  22822680: .8, 37854946: .8, 158876995: .8, 158876997: .8,
  1320073815: .8, 892766996: .8, 495684637: .8,
};
export const THIN_SLAB_IDS = Object.keys(SLABS).map(Number);

/** Zvedne konec mostu ve společném uzlu; mezi ním a druhým koncem je deska přímá. */
export function applyJoint(id: number, p: ArrayLike<number>, cum: ArrayLike<number>, heights: number[], waterLevelAsl: number): void {
  const level = (deckHeights.decks as Record<string, { asl: number }>)[id];
  if (!JOINT.ids.includes(id) || !level) return;
  const n = heights.length, atStart = Math.hypot(p[0] - JOINT.x, p[1] - JOINT.z) < 1;
  const far = heights[atStart ? n - 1 : 0], peak = level.asl - waterLevelAsl, length = cum[n - 1];
  for (let i = 0; i < n; i++) heights[i] = far + (peak - far) * (atStart ? length - cum[i] : cum[i]) / length;
}
export const CREST_IDS = Object.keys(CRESTS).map(Number);

/**
 * Dlouhé mosty, jejichž celý podélný profil je v datovém souboru (výška podle x, most vede od západu k východu).
 * Všechny pásy se prodlouží od `west` po `east`, kde deska dosedne na dnešní zem; pod prodloužením zůstává volno.
 */
interface Line { profile: 'dvorecky'; west: number; east: number; slab: number; widen: number; path?: boolean; eastZ?: number }
const LINES: Record<number, Line> = (() => {
  const dvorecky: Line = { profile: 'dvorecky', west: -830, east: -434, slab: .8, widen: 0 };
  // stezky rozšířené k tramvajovým pásům, jinak by mezi nimi šlo propadnout
  // Na východě vedou přesně po pozemních stezkách 1038337198 a 1038337199, které tam navazují.
  const path: Line = { ...dvorecky, widen: 1.3, path: true };
  // vozovka pro MHD a kola, dvě stezky a dvě tramvajové koleje nad Strakonickou a Vltavou
  return {
    1038337191: dvorecky, 1038337227: dvorecky, 1020502661: dvorecky,
    1038337224: { ...path, eastZ: 4134 }, 1038337225: { ...path, eastZ: 4149 },
  };
})();
export const LINE_IDS = Object.keys(LINES).map(Number);
/** Dlouhé mosty končí na zemi: kulaté zakončení desky by přesáhlo pod svah a udělalo ve vozovce jámu. */
export const highDeckClipped = (id: number): boolean => id in LINES;
/** O kolik je pás na každé straně širší než v datech. */
export const highDeckWiden = (id: number): number => LINES[id]?.widen ?? 0;
const LINE_PARAPET = '#b9b8b3';
/** Osa dlouhého mostu (z), od které se poznají vnější hrany. */
const LINE_AXIS = 4143;
/** Parapet dlouhého mostu má jen vnější hrana krajních stezek; vnitřní hrany pásů se kryjí se sousedy. */
export function lineParapet(id: number, z: number, outwardZ: number): boolean {
  return !!LINES[id]?.path && (z - LINE_AXIS) * outwardZ > 0;
}
/** Prosté kvádry společné všem pásům [x, z]: mimo cesty pod mostem, uprostřed řeky zůstává pole přes 70 m. */
export const LINE_PIERS: { x: number; z: number; along: number; across: number }[] =
  [-727, -655, -575, -500].map((x) => ({ x, z: 4142.4, along: 3, across: 14 }));

/** Osa s body po nejvýš 3 m, aby se měl oblouk profilu z čeho složit. */
export function crestAxis(id: number, p: number[]): number[] {
  const line = LINES[id];
  if (line) p = extended(p, line.west, line.east, line.eastZ);
  else if (!CRESTS[id]) return p;
  const out = [p[0], p[1]];
  for (let i = 2; i < p.length; i += 2) {
    const count = Math.max(1, Math.ceil(Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]) / 3));
    for (let k = 1; k <= count; k++) out.push(p[i - 2] + (p[i] - p[i - 2]) * k / count, p[i - 1] + (p[i + 1] - p[i - 1]) * k / count);
  }
  return out;
}

/** Prodlouží osu na obou koncích rovnoběžně s osou x, ať začíná kterýmkoli koncem. */
function extended(p: number[], west: number, east: number, eastZ?: number): number[] {
  const n = p.length, forward = p[0] < p[n - 2];
  const ends = [[west, p[forward ? 1 : n - 1]], [east, eastZ ?? p[forward ? n - 1 : 1]]];
  const [first, last] = forward ? ends : ends.reverse();
  return [...first, ...p, ...last];
}

/** Délka, na které se profil srovná s výškou země na konci, aby tam nevznikl strmý práh (m). */
const LANDING = 36;

/** Výška podle profilu; oba konce dosednou na zem a rozdíl se rozloží na posledních `LANDING` metrů. */
export function applyLine(id: number, p: ArrayLike<number>, heights: number[], ground: ArrayLike<number>, waterLevelAsl: number): void {
  const line = LINES[id];
  if (!line) return;
  const { knots } = deckHeights.profiles[line.profile];
  const at = (x: number) => {
    const k = Math.max(1, knots.findIndex(([knot]) => knot >= x));
    const [ax, a] = knots[k - 1], [bx, b] = knots[k];
    return a + (b - a) * Math.max(0, Math.min(1, (x - ax) / (bx - ax))) - waterLevelAsl;
  };
  const ends = [0, heights.length - 1].map((i) => ({ x: p[2 * i], off: ground[i] + .02 - at(p[2 * i]) }));
  for (let i = 0; i < heights.length; i++) {
    const x = p[2 * i];
    heights[i] = at(x) + ends.reduce((sum, end) => sum + end.off * Math.max(0, 1 - Math.abs(x - end.x) / LANDING), 0);
  }
}

/** Zvedne prostřední část mostu k vrcholu. Na koncích drží dosavadní výšku; sklon jen tehdy, když stoupá k vrcholu. */
export function applyCrest(id: number, cum: ArrayLike<number>, heights: number[], waterLevelAsl: number): void {
  const site = CRESTS[id], level = (deckHeights.decks as Record<string, { asl: number }>)[id];
  if (!site || !level) return;
  const n = heights.length, length = cum[n - 1], peak = level.asl - waterLevelAsl;
  const h0 = heights[0], h1 = heights[n - 1];
  // Sklon na konci jen ve směru stoupání k vrcholu: opačný by udělal před koncem mostu prohlubeň.
  const m0 = Math.max(0, (heights[1] - h0) / cum[1]), m1 = Math.min(0, (h1 - heights[n - 2]) / (length - cum[n - 2]));
  /** Kubický Hermitův oblouk z výšky a sklonu na jednom konci do výšky a sklonu na druhém. */
  const curve = (s: number, run: number, a: number, b: number, sa: number, sb: number) => {
    const t = s / run, t2 = t * t, t3 = t2 * t;
    return a * (2 * t3 - 3 * t2 + 1) + sa * run * (t3 - 2 * t2 + t) + b * (3 * t2 - 2 * t3) + sb * run * (t3 - t2);
  };
  for (let i = 0; i < n; i++) {
    const s = cum[i];
    heights[i] = s <= site.from ? curve(s, site.from, h0, peak, m0, 0)
      : s < site.to ? peak : curve(s - site.to, length - site.to, peak, h1, 0, m1);
  }
}

export interface AbutmentPiece { ax: number; az: number; bx: number; bz: number; ha: number; hb: number }
export interface HighDeck {
  /** Osa desky i s nájezdy. */
  p: number[];
  /** Výška desky v bodě osy. */
  heightAt(x: number, z: number): number;
  /** Díly nájezdů po nejvýš 2 m, směrem od mostu; pod nimi stojí opěry. */
  approaches: AbutmentPiece[][];
  hw: number;
  noPoles?: boolean;
  stair?: { id: number; ax: number; az: number; bx: number; bz: number; ha: number; hb: number;
    /** O kolik před první stupeň sahá zábradlí na straně záporného a kladného odsazení, aby dosáhlo k parapetu. */
    back: [number, number] };
}

const STAIR_RISE = .17, STAIR_TREAD = .3;
export const HIGH_DECK_STAIR_HW = 1.1;

export function highDeck(id: number, axis: ArrayLike<number>, hw: number,
  terrain: { heightAt(x: number, z: number): number; waterLevelAsl: number }): HighDeck | null {
  const site = SITES[id], level = (deckHeights.decks as Record<string, { asl: number; aslEnd?: number }>)[id];
  if (!site || !level) return null;
  const deck = level.asl - terrain.waterLevelAsl, far = (level.aslEnd ?? level.asl) - terrain.waterLevelAsl;
  const pieces: AbutmentPiece[] = [];
  /** Body nájezdu od konce mostu až po místo, kde se s deskou potká terén. */
  const walk = (x: number, z: number, deck: number, { via, grade }: Approach) => {
    const points: { x: number; z: number; h: number }[] = [];
    let ax = x, az = z, s = 0;
    for (const [bx, bz] of via) {
      const length = Math.hypot(bx - ax, bz - az);
      for (let d = .25; d < length + .25; d += .25) {
        const t = Math.min(1, d / length), px = ax + (bx - ax) * t, pz = az + (bz - az) * t;
        const ground = terrain.heightAt(px, pz);
        if (ground >= deck - grade * (s + t * length)) {
          points.push({ x: px, z: pz, h: ground + .02 });
          return points;
        }
      }
      s += length; ax = bx; az = bz;
      points.push({ x: bx, z: bz, h: deck - grade * s });
    }
    return points;
  };
  const n = axis.length / 2;
  const along = [0];
  for (let i = 1; i < n; i++) along.push(along[i - 1] + Math.hypot(axis[2 * i] - axis[2 * i - 2], axis[2 * i + 1] - axis[2 * i - 1]));
  const first = { x: axis[0], z: axis[1], h: deck }, last = { x: axis[2 * n - 2], z: axis[2 * n - 1], h: far };
  const before = walk(first.x, first.z, deck, site.start), after = walk(last.x, last.z, far, site.end);
  const inner = Array.from({ length: n - 2 }, (_, i) => ({ x: axis[2 * i + 2], z: axis[2 * i + 3], h: deck + (far - deck) * along[i + 1] / along[n - 1] }));
  const line = [...before.slice().reverse(), first, ...inner, last, ...after];
  const approaches = [[first, ...before], [last, ...after]].map((chain) => chain.slice(1).flatMap((b, i) => {
    const a = chain[i], count = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 2));
    const at = (k: number) => ({ x: a.x + (b.x - a.x) * k / count, z: a.z + (b.z - a.z) * k / count, h: a.h + (b.h - a.h) * k / count });
    return Array.from({ length: count }, (_, k) => {
      const from = at(k), to = at(k + 1);
      const piece = { ax: from.x, az: from.z, bx: to.x, bz: to.z, ha: from.h, hb: to.h };
      pieces.push(piece);
      return piece;
    });
  }));
  /** Výška desky nad nejbližším místem osy. */
  const heightAt = (x: number, z: number) => {
    let best = deck, distance = Infinity;
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i], dx = b.x - a.x, dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      const d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
      if (d < distance) { distance = d; best = a.h + (b.h - a.h) * t; }
    }
    return best;
  };
  let stair: HighDeck['stair'];
  if (site.stair) {
    const { node: [nx, nz], toward: [tx, tz] } = site.stair;
    const length = Math.hypot(tx - nx, tz - nz), ux = (tx - nx) / length, uz = (tz - nz) / length;
    // Schody začínají na hraně desky, ne na její ose: úhel k ose bereme z nejbližšího dílu nájezdu.
    let mx = 0, mz = 0, distance = Infinity;
    for (const p of pieces) {
      const d = Math.hypot((p.ax + p.bx) / 2 - nx, (p.az + p.bz) / 2 - nz);
      if (d < distance) {
        distance = d;
        const l = Math.hypot(p.bx - p.ax, p.bz - p.az);
        mx = (p.bz - p.az) / l; mz = (p.ax - p.bx) / l;
      }
    }
    if (mx * ux + mz * uz < 0) { mx = -mx; mz = -mz; }
    // Normála nájezdu míří ke schodům, její průmět směru schodů je sinus úhlu k ose.
    const sine = mx * ux + mz * uz, from = hw / sine, ax = nx + ux * from, az = nz + uz * from, ha = heightAt(nx, nz);
    let run = STAIR_TREAD;
    while (run < 15 && ha - run * STAIR_RISE / STAIR_TREAD > terrain.heightAt(ax + ux * run, az + uz * run)) run += .1;
    const bx = ax + ux * run, bz = az + uz * run;
    // Parapet vede 25 cm od hrany desky; roh šikmého schodiště leží od osy dál než jeho střed.
    const back = [-1, 1].map((side) => {
      const corner = from * sine + side * HIGH_DECK_STAIR_HW * (uz * mx - ux * mz);
      return Math.max(0, (corner - (hw - .25)) / sine);
    }) as [number, number];
    stair = { id: site.stair.id, ax, az, bx, bz, ha, hb: terrain.heightAt(bx, bz) + .05, back };
  }
  return { p: line.flatMap((q) => [q.x, q.z]), hw, heightAt, approaches, stair, noPoles: site.noPoles };
}

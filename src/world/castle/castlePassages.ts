// Průchody Hradem (#1411): poloha otvorů v průčelích a chodba mezi nimi podle os z OSM. Z jedné polohy vychází hmota, plášť v Ultra
// i kolize: otvory v obvodových zdech a boční stěny chodeb (Collision.hallPieces). Za Matyášovou branou je podle
// fotografií jedna vysoká, hladce omítnutá prostora přes celou šířku brány, na obou koncích s obloukem a dvěma vchody (docs/ultra-hrad.md).
import type { P2, Wall } from './castlePlan';

/** cesta v OSM, konce osy (u, v), dlažba u nich podle DMR a vrchol klenby */
export interface Passage { way: number; a: P2; b: P2; floor: readonly [number, number]; crown: number; /** horní mez řady, do které otvor zasahuje, když neplatí `rowTop` */ row?: number }
const CROWN = 75.95;
export const CASTLE_PASSAGES: readonly Passage[] = [
  { way: 26426943, a: [-125.41, 41.37], b: [-137.82, 43.11], floor: [72.18, 72.2], crown: 79.6 },
  { way: 428978217, a: [-133.43, 68.06], b: [-123.54, 66.76], floor: [72.03, 71.92], crown: CROWN },
  { way: 26426941, a: [-130.07, -13.81], b: [-146.08, -11.6], floor: [72.01, 72.31], crown: CROWN },
  { way: 8069208, a: [-99.96, -41.58], b: [-95.42, -70.11], floor: [70.82, 69.22], crown: CROWN },
  { way: 478850043, a: [-93.51, -41.4], b: [-91.01, -69.62], floor: [70.97, 69.36], crown: CROWN },
  { way: 317330282, a: [-101.06, -71.59], b: [-109.99, -41.61], floor: [68.9, 70.66], crown: CROWN },
  { way: 26426939, a: [-59.32, -13.57], b: [-80.87, -13.66], floor: [72.2, 71.99], crown: CROWN },
  { way: 421817885, a: [-80.87, -8], b: [-59.07, -7.7], floor: [72.01, 72.2], crown: CROWN },
  { way: 26937021, a: [44.91, 24.6], b: [58.25, 22.67], floor: [71.08, 69.96], crown: CROWN },
];
/** poloviční šířka otvoru i chodby, stejná jako výřez v kolizích (CUT_HALF) */
export const HALF = 1.6;
/** horní mez řady, do které otvor zasahuje: přízemí, u vysokého oblouku i hlavní patro */
export const rowTop = (crown: number): number => (crown < 76.3 ? 76.4 : 81.7);
/**
 * Prostora za Matyášovou branou: polovina šířky, tloušťka koncových zdí, pata fabionu a strop. Postranní vchody mají na každém
 * konci vlastní odstup od osy oblouku (na II. nádvoří padnou do sousedních okenních os), světlou polovinu šířky a výšku nadpraží.
 */
const GATE_WAY = 26426943;
export const ROOM = { half: 4.95, wall: 0.45, spring: 79.95, ceiling: 80.5, lamp: 2.4, door: { half: 0.65, off: [4.15, 3.95], top: [76, 76.4] } } as const;
/** vykrojené rohy vchodů na II. nádvoří: od ostění čtvrtoblouk k ozubu pod rovným překladem */
const EAR = { w: 0.26, h: 0.42, step: 0.12 } as const;
/** obrys nadpraží vchodu na II. nádvoří zleva doprava, `n` dílů na jeden roh */
export function doorCrest(half: number, top: number, n: number): P2[] {
  const left = Array.from({ length: n + 1 }, (_, i): P2 => { const a = Math.PI / 2 * i / n; return [EAR.w * (1 - Math.cos(a)) - half, top - EAR.h + (EAR.h - EAR.step) * Math.sin(a)]; });
  left.push([EAR.w - half, top]);
  return [...left, ...left.map(([x, y]): P2 => [-x, y]).reverse()];
}

/** otvor na úseku `seg` stěny `wall` paláce, u metrů od jeho začátku */
export interface Portal {
  wall: number; seg: number; u: number; at: P2; dir: P2; floor: number; crown: number;
  /** poloviční šířka, obrys nadpraží zleva doprava (metry od osy, výška) a horní mez řady průčelí, kterou otvor zabírá */
  half: number; crest: readonly P2[]; row: number;
  /** otvor za deskou Matyášovy brány */ gate?: boolean;
  /** pravoúhlý vchod vedle oblouku */ door?: boolean;
}
/** `doors` = postranní vchody ve dvojicích [začátek osy, konec osy], mají je jen ústí prostory za Matyášovou branou */
export interface Hall { way: number; ends: readonly [Portal, Portal]; floor: readonly [number, number]; crown: number; doors: readonly (readonly [Portal, Portal])[] }
export const hallPortals = ({ ends, doors }: Hall): Portal[] => [...ends, ...doors.flat()];
/** poloviční šířka chodby */
export const hallHalf = ({ doors }: Hall): number => (doors.length ? ROOM.half : HALF);
const archCrest = (crown: number, n = 8): P2[] => Array.from({ length: n + 1 }, (_, i): P2 => { const a = Math.PI * (1 - i / n); return [HALF * Math.cos(a), crown - HALF + HALF * Math.sin(a)]; });

/** osa otvoru nejblíž k nároží: na II. nádvoří (stěny 7 až 9) se v koutě vedle otvoru vejde i líc sousední stěny v Ultra */
const edge = (wall: number): number => HALF + (wall >= 7 && wall <= 9 ? 0.45 : 0.15);
/** Spojí osy s průčelími: průsečík s nejbližším úsekem u každého konce, odsunutý od nároží tak, aby se otvor vešel. */
export function castleHalls(walls: readonly Pick<Wall, 'p'>[], passages: readonly Passage[] = CASTLE_PASSAGES): Hall[] {
  const own = passages === CASTLE_PASSAGES;
  return passages.map(({ way, a, b, floor, crown, row = rowTop(crown) }) => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / l, dy = (b[1] - a[1]) / l;
    const find = (from: number, end: 0 | 1): Portal => {
      let best: Portal | undefined, near = 3;
      walls.forEach(({ p }, wall) => p.slice(1).forEach((q, seg) => {
        const o = p[seg], len = Math.hypot(q[0] - o[0], q[1] - o[1]), ex = (q[0] - o[0]) / len, ey = (q[1] - o[1]) / len, det = dx * ey - dy * ex;
        if (Math.abs(det) < 0.5) return;
        const px = o[0] - a[0], py = o[1] - a[1], t = (px * ey - py * ex) / det, u = (px * dy - py * dx) / det;
        if (u < 0 || u > len || Math.abs(t - from) >= near) return;
        near = Math.abs(t - from);
        // Matyášova brána stojí v ose křídla, ostatní oblouky drží osu cesty
        const c = way === GATE_WAY && end ? len / 2 : Math.min(len - edge(own ? wall : 0), Math.max(edge(own ? wall : 0), u));
        best = { wall, seg, u: c, at: [o[0] + ex * c, o[1] + ey * c], dir: [ex, ey], floor: floor[end], crown, half: HALF, crest: archCrest(crown), row, gate: way === GATE_WAY && end === 1 };
      }));
      if (!best) throw new Error(`Průchod ${way} neprotíná průčelí Hradu`);
      return best;
    };
    const ends: [Portal, Portal] = [find(0, 0), find(l, 1)], w = ROOM.door.half;
    const door = (e: 0 | 1, side: number): Portal => {
      const p = ends[e], top = ROOM.door.top[e], o = side * ROOM.door.off[e];
      const crest: P2[] = p.gate ? [[-w, top], [w, top]] : doorCrest(w, top, 3);
      return { ...p, u: p.u + o, at: [p.at[0] + p.dir[0] * o, p.at[1] + p.dir[1] * o], crown: top, half: w, crest, row: p.gate ? p.row : rowTop(top), door: true };
    };
    // průčelí obou nádvoří jdou proti sobě, vchod na téže straně osy má proto opačné znaménko
    const doors = way === GATE_WAY ? [-1, 1].map((k) => [door(0, k), door(1, -k)] as const) : [];
    return { way, ends, floor, crown, doors };
  });
}

/** Pole průčelí, která otvor zabírá: celé osy oken šířky `bay`; kde se pole sousedních otvorů kryjí, dělí se uprostřed. */
export function openRanges(portals: readonly Portal[], bay: number, len: number, margin = 0.1): { x0: number; x1: number; portal: Portal; /** celé pole před rozdělením */ full: P2 }[] {
  const out = [...portals].sort((p, q) => p.u - q.u).map((portal) => {
    // za deskou brány okna nejsou, otvor tam zabere jen vlastní šířku; vysoký oblouk a vchody nesmějí zasáhnout do pole vedle
    const h = portal.half + (portal.door || portal.row > 77 ? 0.1 : margin);
    // oblouk v desce brány je o 0,2 m širší než otvor za ní
    const x0 = portal.gate ? portal.u - portal.half - (portal.door ? 0.1 : 0.35) : Math.max(0, Math.floor((portal.u - h) / bay) * bay), x1 = portal.gate ? 2 * portal.u - x0 : Math.min(len, Math.ceil((portal.u + h) / bay) * bay);
    return { portal, x0, x1, full: [x0, x1] as P2 };
  });
  for (let i = 1; i < out.length; i++) { const p = out[i - 1], q = out[i]; if (p.x1 > q.x0) p.x1 = q.x0 = (p.portal.u + q.portal.u) / 2; }
  return out;
}

/** rohy chodby: levá a pravá strana na začátku a na konci */
export function hallSides(hall: Hall): [left: [P2, P2], right: [P2, P2]] {
  const [p, q] = hall.ends, half = hallHalf(hall), dx = q.at[0] - p.at[0], dy = q.at[1] - p.at[1];
  const corner = ({ at, dir }: Portal, side: number): P2 => { const s = side * Math.sign(dir[0] * -dy + dir[1] * dx) * half; return [at[0] + dir[0] * s, at[1] + dir[1] * s]; };
  return [[corner(p, 1), corner(q, 1)], [corner(p, -1), corner(q, -1)]];
}

/** pole chodby mezi pasy, zhruba po pěti metrech */
const bays = ({ ends: [p, q] }: Hall): number => Math.max(1, Math.round(Math.hypot(q.at[0] - p.at[0], q.at[1] - p.at[1]) / 5));
/** svítidla pod klenbou v podílu délky chodby: mezi pasy, u jediného pole ve čtvrtině */
export const hallLamps = (hall: Hall): number[] => { const n = bays(hall); return n > 1 ? Array.from({ length: n - 1 }, (_, j) => (j + 1) / n) : [0.25]; };
/** svítidla v podílu délky a příčně od osy v metrech: v prostoře za branou dvě řady */
export const hallLights = (hall: Hall): { t: number; off: number }[] => (hall.doors.length ? [0.27, 0.73].flatMap((t) => [-1, 1].map((k) => ({ t, off: k * ROOM.lamp }))) : hallLamps(hall).map((t) => ({ t, off: 0 })));
/** dlažba v podílu délky chodby */
export const hallFloor = ({ floor: [a, b] }: Hall, t: number): number => a + (b - a) * t;

type P3 = readonly [number, number, number];
export interface HallFace { p: P3[]; tone: 'wall' | 'vault' | 'plinth' | 'lamp' | 'floor' | 'ceiling'; toward: P3; /** normály v rozích klenby (u, v, výška): bez nich je líc plochý */ n?: P3[]; /** bok pilastru nebo pasu */ side?: true; /** líc koncové zdi zády k ústí na začátku (0) nebo na konci (1) */ back?: 0 | 1 }
const PLINTH = 0.55, RIB = 0.12;
/** odstup zastínění od líce prostory za branou: víc než posun stínu podle normály a jeho změkčený okraj */
const SHADE = 0.6;
/**
 * Líce chodby v rámci Hradu: sokl, stěny, valená klenba, pilastry s pasy po zhruba pěti metrech a svítidla. S `fine` jen
 * jemné pasy a hladký plášť klenby přes hranatý základní tvar (Ultra zblízka).
 */
export function hallFaces(hall: Hall, fine = false): HallFace[] {
  if (hall.doors.length) return fine ? [] : roomFaces(hall);
  const ARC = fine ? 24 : 8;
  const [l, r] = hallSides(hall), { crown } = hall, len = Math.hypot(l[1][0] - l[0][0], l[1][1] - l[0][1]), out: HallFace[] = [];
  /** bod v podílu délky t, příčně k (−1 vlevo, 1 vpravo) */
  const at = (t: number, k: number, y: number): P3 => {
    const s = (k + 1) / 2, x = (i: 0 | 1): number => (l[0][i] + (l[1][i] - l[0][i]) * t) * (1 - s) + (r[0][i] + (r[1][i] - r[0][i]) * t) * s;
    return [x(0), x(1), y];
  };
  const ground = (t: number): number => hallFloor(hall, t);
  // profil od levé paty přes vrchol k pravé, zmenšený o `inset`; záporná výška = nad dlažbou
  const profile = (inset: number): { k: number; y: number; foot?: boolean }[] => {
    const h = HALF - inset, spring = crown - HALF, arc = Array.from({ length: ARC + 1 }, (_, i) => { const a = Math.PI * (1 - i / ARC); return { k: h / HALF * Math.cos(a), y: spring + h * Math.sin(a) }; });
    return [{ k: -h / HALF, y: -0.4, foot: true }, { k: -h / HALF, y: PLINTH, foot: true }, ...arc, { k: h / HALF, y: PLINTH, foot: true }, { k: h / HALF, y: -0.4, foot: true }];
  };
  const P = (t: number, { k, y, foot }: { k: number; y: number; foot?: boolean }): P3 => at(t, k, foot ? ground(t) + y : y);
  const tone = (i: number): HallFace['tone'] => (i === 0 || i === ARC + 3 ? 'plinth' : i === 1 || i === ARC + 2 ? 'wall' : 'vault');
  // klenba je hladká: normály míří k ose oblouku a u paty navazují na stěnu
  // (průčelí svírají s chodbou šikmý úhel, příčný směr se proto bere kolmo na stěnu)
  const turn = Math.sign((r[0][0] - l[0][0]) * (l[0][1] - l[1][1]) + (r[0][1] - l[0][1]) * (l[1][0] - l[0][0])) / len, ex = (l[0][1] - l[1][1]) * turn, ey = (l[1][0] - l[0][0]) * turn;
  const round = (i: number): P3 => { const a = Math.PI * (1 - (i - 2) / ARC); return [-Math.cos(a) * ex, -Math.cos(a) * ey, -Math.sin(a)]; };
  const smooth = (i: number): P3[] | undefined => (tone(i) === 'vault' ? [round(i), round(i), round(i + 1), round(i + 1)] : undefined);
  const outer = profile(0), inner = profile(fine ? RIB + 0.03 : RIB), axis = (t: number): P3 => at(t, 0, ground(t) + 1.7);
  if (!fine) for (let i = 0; i + 1 < outer.length; i++) out.push({ p: [P(0, outer[i]), P(1, outer[i]), P(1, outer[i + 1]), P(0, outer[i + 1])], tone: tone(i), toward: axis(0.5), n: smooth(i) });
  const n = bays(hall), w = (fine ? 0.29 : 0.28) / len;
  for (let j = 0; j < n; j++) {
    const t = (j + 0.5) / n;
    for (let i = 0; i + 1 < outer.length; i++) {
      out.push({ p: [P(t - w, inner[i]), P(t + w, inner[i]), P(t + w, inner[i + 1]), P(t - w, inner[i + 1])], tone: tone(i), toward: axis(t), n: smooth(i) });
      for (const e of [-1, 1]) out.push({ p: [P(t + e * w, outer[i]), P(t + e * w, inner[i]), P(t + e * w, inner[i + 1]), P(t + e * w, outer[i + 1])], tone: tone(i), toward: axis(t + e), side: true });
    }
  }
  if (fine) {
    // tětivy hrubé klenby jsou vidět v ústí proti obloze i tam, kde na ni dosedají pasy: hladký plášť ji zakryje po celé délce
    const lip = profile(0.04);
    for (let i = 0; i + 1 < outer.length; i++) {
      out.push({ p: [P(0, lip[i]), P(1, lip[i]), P(1, lip[i + 1]), P(0, lip[i + 1])], tone: tone(i), toward: axis(0.5), n: smooth(i) });
      for (const [t, e] of [[0, -1], [1, 1]]) out.push({ p: [P(t, outer[i]), P(t, lip[i]), P(t, lip[i + 1]), P(t, outer[i + 1])], tone: tone(i), toward: axis(t + e) });
    }
    return out;
  }
  // svítidlo pod klenbou mezi pasy
  for (const t of hallLamps(hall)) {
    const d = 0.2 / len, y = crown - 0.3;
    out.push({ p: [at(t - d, -0.08, y), at(t + d, -0.08, y), at(t + d, 0.08, y), at(t - d, 0.08, y)], tone: 'lamp', toward: axis(t) });
  }
  return out;
}

/** Koncová zeď prostory: líc uvnitř, otvory zleva doprava ve směru průčelí. `at` = bod s metrů od osy oblouku a d metrů dovnitř. */
function roomEnd(hall: Hall, e: 0 | 1): { at: (s: number, d: number) => P2; holes: { c: number; half: number; crest: readonly P2[] }[] } {
  const p = hall.ends[e], q = hall.ends[1 - e], { dir } = p, side = Math.sign((q.at[0] - p.at[0]) * -dir[1] + (q.at[1] - p.at[1]) * dir[0]), n: P2 = [-dir[1] * side, dir[0] * side];
  return { at: (s, d) => [p.at[0] + dir[0] * s + n[0] * d, p.at[1] + dir[1] * s + n[1] * d],
    holes: [p, ...hall.doors.map((d) => d[e])].map((h) => ({ c: h.u - p.u, half: h.half, crest: h.crest })).sort((a, b) => a.c - b.c) };
}
/** plné úseky koncové zdi mezi otvory, od boční stěny k boční stěně */
const roomPiers = (holes: ReturnType<typeof roomEnd>['holes'], reach: number): P2[] => [-reach, ...holes.flatMap(({ c, half }) => [c - half, c + half]), reach].flatMap((s, i, l) => (i % 2 ? [] : [[s, l[i + 1]] as P2]));

/** Líce prostory za Matyášovou branou: boční stěny s pilastry, koncové zdi s ostěním otvorů, fabion, strop, dlažba a svítidla. */
function roomFaces(hall: Hall): HallFace[] {
  const { half: W, wall: T, spring, ceiling } = ROOM, [l, r] = hallSides(hall), floor = Math.max(...hall.floor), low = floor - 0.4, foot = floor + PLINTH, out: HallFace[] = [];
  const at = (t: number, off: number): P2 => {
    const s = (off / W + 1) / 2, x = (i: 0 | 1): number => (l[0][i] + (l[1][i] - l[0][i]) * t) * (1 - s) + (r[0][i] + (r[1][i] - r[0][i]) * t) * s;
    return [x(0), x(1)];
  };
  const centre: P3 = [...at(0.5, 0), floor + 3], len = Math.hypot(l[1][0] - l[0][0], l[1][1] - l[0][1]);
  const quad = (tone: HallFace['tone'], a: P2, b: P2, y0: number, y1: number, toward = centre, side?: true, back?: 0 | 1): void => { out.push({ p: [[...a, y0], [...b, y0], [...b, y1], [...a, y1]], tone, toward, side, back }); };
  /** svislý líc se soklem */
  const upright = (a: P2, b: P2, y1: number, toward = centre, side?: true, back?: 0 | 1): void => { quad('plinth', a, b, low, foot, toward, side, back); quad('wall', a, b, foot, y1, toward, side, back); };
  for (const k of [-1, 1]) {
    upright(at(0, k * W), at(1, k * W), spring);
    for (const t of [0.17, 0.5, 0.83]) {
      const w = 0.45 / len, [a, b, c, d] = [at(t - w, k * W), at(t - w, k * (W - 0.15)), at(t + w, k * (W - 0.15)), at(t + w, k * W)];
      upright(b, c, spring + 0.2); upright(a, b, spring + 0.2, [...at(t - 0.3, 0), floor], true); upright(c, d, spring + 0.2, [...at(t + 0.3, 0), floor], true);
    }
    const inset = W - 0.6;
    out.push({ p: [[...at(0, k * W), spring], [...at(1, k * W), spring], [...at(1, k * inset), ceiling], [...at(0, k * inset), ceiling]], tone: 'ceiling', toward: centre });
    // stín vrhají odvrácené líce, tedy sám povrch prostory, a posun podle normály ho v koutech mine: za zdmi a nad stropem proto stojí
    // zastínění, které zevnitř kryjí zdi a zvenku je odvrácené
    const y1 = ceiling + SHADE, side = k * (W + SHADE);
    quad('wall', at(0, side), at(1, side), low, y1);
    if (k > 0) for (const [w, h] of [[W, ceiling], [W + SHADE, y1]]) out.push({ p: [[...at(0, -w), h], [...at(1, -w), h], [...at(1, w), h], [...at(0, w), h]], tone: 'ceiling', toward: centre });
  }
  for (const e of [0, 1] as const) {
    const { at: P, holes } = roomEnd(hall, e);
    // zdi svírají s chodbou úhel asi 10°, líc proto končí až kousek za boční stěnou
    for (const [a, b] of roomPiers(holes, W + 0.15)) upright(P(a, T), P(b, T), ceiling, centre, undefined, e);
    for (const { c, half, crest } of holes) {
      const mid: P3 = [...P(c, T / 2), floor + 1.5];
      for (let i = 0; i + 1 < crest.length; i++) {
        const [[s0, y0], [s1, y1]] = [crest[i], crest[i + 1]], [a, b, a0, b0] = [P(c + s0, T), P(c + s1, T), P(c + s0, 0), P(c + s1, 0)];
        out.push({ p: [[...a, y0], [...b, y1], [...b, ceiling], [...a, ceiling]], tone: 'wall', toward: centre, back: e });
        out.push({ p: [[...a0, y0], [...b0, y1], [...b, y1], [...a, y0]], tone: 'wall', toward: mid });
      }
      for (const k of [-1, 1]) upright(P(c + k * half, 0), P(c + k * half, T), k < 0 ? crest[0][1] : crest[crest.length - 1][1], mid);
    }
  }
  // dlažba těsně nad terénem: pěšina z OSM vede jen středem a pod domem je terén bez povrchu
  const y = floor + 0.02;
  out.push({ p: [[...at(0, -W), y], [...at(1, -W), y], [...at(1, W), y], [...at(0, W), y]], tone: 'floor', toward: centre });
  for (const { t, off } of hallLights(hall)) {
    const d = 0.25 / len, h = ceiling - 0.05;
    out.push({ p: [[...at(t - d, off - 0.12), h], [...at(t + d, off - 0.12), h], [...at(t + d, off + 0.12), h], [...at(t - d, off + 0.12), h]], tone: 'lamp', toward: centre });
  }
  return out;
}

/**
 * Vnější líce pilířů prostory: na II. nádvoří v rovině průčelí, na I. nádvoří v líci pilastrů brány po celé šířce její desky.
 * Obrys z OSM tu leží až o metr jinde, kolize ho proto v šířce prostory nahrazují těmito úseky.
 */
const PLATE = { half: 6.4, front: 0.4, top: 82.7 } as const;
export function hallFronts(hall: Hall): [P2, P2][] {
  if (!hall.doors.length) return [];
  return ([0, 1] as const).flatMap((e) => {
    const { at, holes } = roomEnd(hall, e), gate = !!hall.ends[e].gate, d = gate ? -PLATE.front : 0, out = roomPiers(holes, gate ? PLATE.half : ROOM.half).map(([a, b]): [P2, P2] => [at(a, d), at(b, d)]);
    // boky desky až k obrysu paláce za ní a ostění otvorů v tloušťce desky
    if (gate) for (const k of [-1, 1]) { out.push([at(k * PLATE.half, d), at(k * PLATE.half, 1.3)]); for (const { c, half } of holes) out.push([at(c + k * half, d), at(c + k * half, 0)]); }
    return out;
  });
}
/** Líc desky brány nad úsečkami z hallFronts až pod římsu nástavce: pilíře od `low`, nad otvory od jejich nadpraží (úsečka, spodek, vršek). */
export function gateSlab(hall: Hall, low: number): [P2, P2, number, number][] {
  const e = hall.ends[0].gate ? 0 : 1; if (!hall.doors.length) return [];
  const { at, holes } = roomEnd(hall, e), d = -PLATE.front, tops = [hall.ends[e], ...hall.doors.map((p) => p[e])].sort((a, b) => a.u - b.u).map((p) => p.crown);
  return [...roomPiers(holes, PLATE.half).map(([a, b]): [P2, P2, number, number] => [at(a, d), at(b, d), low, PLATE.top]),
    ...holes.map(({ c, half }, i): [P2, P2, number, number] => [at(c - half, d), at(c + half, d), tops[i], PLATE.top]),
    ...[-1, 1].map((k): [P2, P2, number, number] => [at(k * PLATE.half, d), at(k * PLATE.half, 1.3), low, PLATE.top])];
}
/** Zdi chodby v půdorysu: boční stěny a u prostory za branou i líce koncových zdí s ostěním otvorů. */
export function hallOutline(hall: Hall): [P2, P2][] {
  const out: [P2, P2][] = hallSides(hall).map(([a, b]) => [a, b]);
  if (hall.doors.length) for (const e of [0, 1] as const) {
    const { at, holes } = roomEnd(hall, e);
    for (const [a, b] of roomPiers(holes, ROOM.half)) out.push([at(a, ROOM.wall), at(b, ROOM.wall)]);
    for (const { c, half } of holes) for (const k of [-1, 1]) out.push([at(c + k * half, 0), at(c + k * half, ROOM.wall)]);
  }
  return out;
}

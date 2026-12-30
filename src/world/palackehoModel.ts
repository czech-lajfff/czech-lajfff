import * as THREE from 'three';
import type { Terrain } from './Terrain';
import type { BridgePiece } from './historicBridgeModels';
import { LampStyle } from '../city/lampLayout';
import { archAt } from './charlesLayout';
import {
  PALACKEHO, PALACKEHO_ABUTMENT, PALACKEHO_APRON, PALACKEHO_FACE as FACE, PALACKEHO_FRAME as f, PALACKEHO_PARAPET as parapet,
  PALACKEHO_PIER_HALF as HALF, PALACKEHO_PIERS, PALACKEHO_ROAD as ROAD, PALACKEHO_UNDERPASS,
  palackehoLamps, palackehoProfile, palackehoSpans,
} from './palackehoLayout';
import { DECK_ENDS } from './streetLevels';

type Ground = Pick<Terrain, 'heightAt' | 'waterLevelAt' | 'waterLevelAsl'>;
type Wall = { ax: number; az: number; bx: number; bz: number; base: number; top: number };
type Row = [number, number, number];
/** zaoblení hranolu: střed oblouku napříč, poloosy podél a napříč, klíč barvy */
type Round = { center: number; along: number; across: number; color: string };
/** Podlaha arkýře mimo šířku mostovky; bez ní by hráč u zábradlí propadl do řeky. */
export type BalconyFloor = Pick<Wall, 'ax' | 'az' | 'bx' | 'bz'> & {
  hw: number; ha: number; hb: number;
  floorAt: (x: number, z: number) => number | null;
};

/**
 * Barvy kvádrového zdiva; bridgeMaterial podle nich kreslí spáry a odstíny kvádrů. Zaoblené plochy mají vlastní
 * klíč: mají hladké normály a kvádry se na nich odměřují podle úhlu od osy mostu.
 */
export const PALACKEHO_STONE = {
  granite: '#53514f', sandstone: '#908165', pink: '#887065', roundGranite: '#535250', roundPink: '#887166', retaining: '#918675',
} as const;
/** Podhled kleneb; podle této barvy bridgeMaterial přidává stín pod mostem. */
export const BRIDGE_SOFFIT = '#7b7467';
/** Výška řady kvádrů. Výškové rozhraní dvou kamenů patří na její násobek, aby padlo do spáry. */
export const BRIDGE_COURSE = 0.55;
/**
 * Klíče vzorů v bridgeMaterial: červená a zelená složka určují vzor, modrá nese souřadnici 0–1
 * (klenáky podél oblouku, výška kuželky, vyložení konzoly). Na oblém arkýři směr zdi plyne s normálou, polohu
 * po obvodu proto nese zelená složka od `bay` do `bay + bayWidth`. Vzor nestojí trojúhelníky ani další kreslení.
 */
export const BRIDGE_PATTERN = { banded: 0.004, ring: 0.01, baluster: 0.02, console: 0.03, bay: 0.036, bayWidth: 0.012, red: 0.9 } as const;
const CORNICE = '#6d665b', ASPHALT = '#48484a'; // stejná vozovka jako na ostatních mostech (Bridges.ts)
/** Barvy chodníku a obrubníku, podle kterých jim Ultra dává povrch (ultra/bridgeSurface.ts). */
export const PALACKEHO_WALK = '#6f6e6a', PALACKEHO_CURB = '#98938a';
const WALK = PALACKEHO_WALK, CURB = PALACKEHO_CURB;
const SLAB = 0.45, RING = 0.95;
/** Zhlaví: rovná část po líc zdi, před ním půlelipsa. */
const NOSE = 2.4, NOSE_STEPS = 5;
/** dílky polosloupu a arkýře */
const ARC = 5;
/**
 * Kuželky končí až uvnitř krycí desky: její spodek se nekreslí a zdola by nad hlavicemi prosvítala obloha.
 * Souřadnice vzoru roste stejným tempem dál nad 1, hlavice tak zůstanou ve výšce 0,94 m.
 */
const UNDER_CAP = parapet.height - 0.02;
const underCap = (_: number, upper: boolean) => upper ? UNDER_CAP / 0.94 : 0;
const BALCONY = { offset: 6.75, radius: 2.05, half: 2.02 };

export function palackehoDeck(terrain: Ground) {
  const mid = f.at(f.length / 2);
  return { ...f, ...palackehoProfile(terrain.waterLevelAsl, DECK_ENDS.palackeho), name: PALACKEHO, level: terrain.waterLevelAt(mid.x, mid.z) };
}

/** Půdorys zhlaví pilíře [podél, napříč], po obvodu. */
export function palackehoPierOutline(grow = 0): [number, number][] {
  const h = HALF + grow, nose = NOSE + grow, out: [number, number][] = [];
  for (const side of [1, -1]) for (let k = 0; k <= NOSE_STEPS; k++) {
    const angle = k * Math.PI / NOSE_STEPS;
    out.push([side * h * Math.cos(angle), side * (FACE + nose * Math.sin(angle))]);
  }
  return out;
}

export function buildPalackehoBridge(d: ReturnType<typeof palackehoDeck>, terrain: Ground,
  strip: (a: Row[], b: Row[], normals: Row[]) => THREE.BufferGeometry) {
  const pieces: (BridgePiece & { close: boolean; keep: boolean })[] = [], walls: Wall[] = [], navigation: Wall[] = [];
  const height = d.height;
  /** `keep`: vozovka, podlahy a opěry, které podrobný model Ultra nenahrazuje */
  const add = (geo: THREE.BufferGeometry, color: string, far = true, close = false, keep = false) => pieces.push({ geo, color, far, close, keep });
  const xyz = (s: number, o: number, y: number): Row => { const { x, z } = f.at(s, o); return [x, y, z]; };
  /** směr v osách mostu (podél, vzhůru, napříč) do světa */
  const dir = (s: number, y: number, o: number): Row => [s * f.ux + o * f.uz, y, s * f.uz - o * f.ux];
  const wall = (a: number, o: number, b: number, p: number, base: number, top: number): Wall => {
    const m = f.at(a, o), n = f.at(b, p);
    return { ax: m.x, az: m.z, bx: n.x, bz: n.z, base, top };
  };
  /** pás se vzorem: `coord` je modrá složka pro dvojici vrcholů v řadě */
  const pattern = (geo: THREE.BufferGeometry, green: number | ((row: number) => number), coord: (row: number, upper: boolean) => number, far = false, close = false) => {
    const n = geo.attributes.position.count, color = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) color.set([BRIDGE_PATTERN.red, typeof green === 'number' ? green : green(i >> 1), coord(i >> 1, i % 2 === 1)], i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
    geo.userData.ownColor = true;
    add(geo, CORNICE, far, close);
  };
  /** kvádr podél osy, který sleduje sklon mostovky; bez čel, líc na straně `inner` jen zblízka */
  const beam = (a: number, b: number, o: number, w: number, lo: number, hi: number, color: string, far: boolean, inner = 0) => {
    const ya = height(a), yb = height(b), l = o - w / 2, r = o + w / 2;
    const row = (q: number, y: number) => [xyz(a, q, ya + y), xyz(b, q, yb + y)];
    const face = (p: Row[], q: Row[], n: Row, close = false) => add(strip(p, q, [n, n]), color, far, close);
    face(row(l, hi), row(r, hi), dir(0, 1, 0));
    face(row(l, lo), row(l, hi), dir(0, 0, -1), inner < 0);
    face(row(r, lo), row(r, hi), dir(0, 0, 1), inner > 0);
  };
  const flat = (a: number, b: number, l: number, r: number, y: number, color: string) =>
    add(strip([xyz(a, l, height(a) + y), xyz(b, l, height(b) + y)], [xyz(a, r, height(a) + y), xyz(b, r, height(b) + y)],
      [[0, 1, 0], [0, 1, 0]]), color, true, false, true);

  for (let i = 1; i < d.breaks.length; i++) {
    const a = d.breaks[i - 1], b = d.breaks[i], ya = height(a), yb = height(b);
    for (const side of [-1, 1]) add(strip([xyz(a, side * f.hw, ya - SLAB), xyz(b, side * f.hw, yb - SLAB)],
      [xyz(a, side * f.hw, ya + 0.02), xyz(b, side * f.hw, yb + 0.02)], [dir(0, 0, side), dir(0, 0, side)]), CORNICE);
    // Podjezd Hořejšího nábřeží (s >= PALACKEHO_UNDERPASS) podrobný model Ultra nepokrývá, tam spodek desky zůstává.
    const soffit = (s0: number, s1: number, keep: boolean) =>
      add(strip([xyz(s0, -f.hw, height(s0) - SLAB), xyz(s1, -f.hw, height(s1) - SLAB)],
        [xyz(s0, f.hw, height(s0) - SLAB), xyz(s1, f.hw, height(s1) - SLAB)], [[0, -1, 0], [0, -1, 0]]), BRIDGE_SOFFIT, true, false, keep);
    if (a < PALACKEHO_UNDERPASS && b > PALACKEHO_UNDERPASS) {
      soffit(a, PALACKEHO_UNDERPASS, false);
      soffit(PALACKEHO_UNDERPASS, b, true);
    } else soffit(a, b, a >= PALACKEHO_UNDERPASS);
    // Asfalt sahá až pod obrubník: chodník začíná o centimetr výš a škvírou mezi nimi by prosvítala voda.
    flat(a, b, -ROAD - 0.17, ROAD + 0.17, 0.04, ASPHALT);
    for (const side of [-1, 1]) {
      flat(a, b, side * ROAD, side * f.hw, 0.05, WALK);
      flat(a, b, side * (ROAD - 0.1), side * (ROAD + 0.18), 0.075, CURB);
    }
  }
  // Čela desky na obou koncích.
  for (const [s, out] of [[0, -1], [f.length, 1]] as const)
    add(strip([xyz(s, -f.hw, height(s) - SLAB), xyz(s, f.hw, height(s) - SLAB)], [xyz(s, -f.hw, height(s)), xyz(s, f.hw, height(s))],
      [dir(out, 0, 0), dir(out, 0, 0)]), CORNICE);

  // Zábradlí mezi arkýři: krycí deska a pod ní pás se vzorem soklu, kuželek a sloupků.
  const stops = [...new Set([...d.breaks, ...PALACKEHO_PIERS.flatMap(s => [s - BALCONY.half, s + BALCONY.half])])].sort((a, b) => a - b);
  const inBalcony = (s: number) => PALACKEHO_PIERS.some(p => Math.abs(s - p) < BALCONY.half);
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1], b = stops[i];
    if (b - a < 0.02 || inBalcony((a + b) / 2)) continue;
    for (const side of [-1, 1]) {
      const o = side * parapet.offset;
      beam(a, b, o, parapet.width, 0.94, parapet.height, CORNICE, false, -side);
      for (const face of [-1, 1]) {
        const q = o + face * 0.12, n = dir(0, 0, face);
        pattern(strip([xyz(a, q, height(a)), xyz(b, q, height(b))],
          [xyz(a, q, height(a) + UNDER_CAP), xyz(b, q, height(b) + UNDER_CAP)], [n, n]), BRIDGE_PATTERN.baluster, underCap, false, face !== side);
      }
      const inner = o - side * parapet.width / 2, count = Math.ceil((b - a) / 2);
      for (let j = 0; j < count; j++) {
        const s0 = a + (b - a) * j / count, s1 = a + (b - a) * (j + 1) / count;
        walls.push(wall(s0, inner, s1, inner, Math.min(height(s0), height(s1)), Math.max(height(s0), height(s1)) + parapet.height));
      }
    }
  }

  // Šikmý podhled chodníku: konzoly po 1,35 m, mezi nimi stín.
  const ends = [0, ...d.breaks.slice(1, -1).filter(s => s < PALACKEHO_UNDERPASS), PALACKEHO_UNDERPASS];
  for (let i = 1; i < ends.length; i++) for (const side of [-1, 1]) {
    const a = ends[i - 1], b = ends[i], n = dir(0, -0.86, side * 0.51);
    pattern(strip([xyz(a, side * FACE, height(a) - 1.4), xyz(b, side * FACE, height(b) - 1.4)],
      [xyz(a, side * f.hw, height(a) - SLAB), xyz(b, side * f.hw, height(b) - SLAB)], [n, n]),
    BRIDGE_PATTERN.console, (_, upper) => upper ? 1 : 0, true);
  }

  const prism = (outline: [number, number][], s: number, bottom: number, top: number | ((station: number) => number), color: string, cap = true, open = false, round?: Round) => {
    const topAt = typeof top === 'function' ? top : () => top;
    // Zděné stěny s vlastní normálou každého dílku; horní plocha (`cap`) jako vějíř, spodní není vidět.
    const pos: number[] = [], nor: number[] = [], col: number[] = [];
    const flatColor = new THREE.Color(color), roundColor = round && new THREE.Color(round.color);
    let paint = flatColor;
    const push = (p: Row, n: Row) => { pos.push(...p); nor.push(...n); col.push(paint.r, paint.g, paint.b); };
    /** hladká normála zaobleného zhlaví: na malém počtu dílků se stínuje jako půlválec */
    const smooth = (a: number, o: number): Row => {
      const u = a / round!.along ** 2, v = (o - Math.sign(o) * round!.center) / round!.across ** 2, l = Math.hypot(u, v) || 1;
      return dir(u / l, 0, v / l);
    };
    // Orientace obrysu (signed area): funguje i pro zídky a opěry mimo počátek (0, 0).
    const area = outline.reduce((sum, [x0, y0], k) => {
      const [x1, y1] = outline[(k + 1) % outline.length];
      return sum + x0 * y1 - x1 * y0;
    }, 0);
    for (const [j, [a, o]] of outline.entries()) {
      if (open && j === outline.length - 1) continue; // rovná strana ve zdi
      const [b, p] = outline[(j + 1) % outline.length], l = Math.hypot(b - a, p - o) || 1;
      let n = dir((p - o) / l, 0, -(b - a) / l);
      if (area < 0) n = [-n[0], 0, -n[2]];
      const q = [xyz(s + a, o, bottom), xyz(s + b, p, bottom), xyz(s + b, p, topAt(s + b)), xyz(s + a, o, topAt(s + a))];
      const cross = (q[1][0] - q[0][0]) * n[2] - (q[1][2] - q[0][2]) * n[0];
      const curved = round && Math.abs(o + p) / 2 > round.center + 0.01;
      const m = curved ? [smooth(a, o), smooth(b, p)] : [n, n];
      paint = curved ? roundColor! : flatColor;
      for (const k of cross > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) push(q[k], m[k === 1 || k === 2 ? 1 : 0]);
    }
    paint = flatColor;
    const lid = cap ? outline.map(([a, o]) => xyz(s + a, o, topAt(s + a))) : [];
    for (let j = 1; j + 1 < lid.length; j++) {
      const [p, q, r] = [lid[0], lid[j], lid[j + 1]];
      const up = (q[2] - p[2]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[2] - p[2]) > 0;
      for (const v of up ? [p, q, r] : [p, r, q]) push(v, [0, 1, 0]);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.userData.ownColor = true;
    add(geo, color);
  };
  const solid = (outline: [number, number][], s: number, base: number, top: number) => {
    for (const [j, [a, o]] of outline.entries()) {
      const [b, p] = outline[(j + 1) % outline.length], w = wall(s + a, o, s + b, p, base, top);
      walls.push(w); navigation.push(w);
    }
  };

  const spans = palackehoSpans(height, d.level, archAt);
  const outline = palackehoPierOutline(), ledge = palackehoPierOutline(0.18);
  const nose = (grow: number): Round => ({ center: FACE, along: HALF + grow, across: NOSE + grow, color: PALACKEHO_STONE.roundGranite });
  const shaft = (r: number, color: string): Round => ({ center: FACE - 0.05, along: r, across: r, color });
  const supports: { s: number; bottom: number; top: number }[] = [];
  const floors: BalconyFloor[] = [];
  for (const [i, s] of PALACKEHO_PIERS.entries()) {
    const { x, z } = f.at(s);
    const bottom = terrain.heightAt(x, z) - 0.25;
    const top = Math.min(spans[i].crown - spans[i].rise, spans[i + 1].crown - spans[i + 1].rise);
    supports.push({ s, bottom, top });
    // Dřík končí až uvnitř hlavy: její spodek se nekreslí a z hladiny by pod ní prosvítala obloha.
    prism(outline, s, bottom, top - 0.02, PALACKEHO_STONE.granite, false, false, nose(0));
    prism(ledge, s, top - 0.3, top, PALACKEHO_STONE.granite, true, false, nose(0.18));
    solid(outline, s, bottom, top);
    // Sousední klenby začínají v různé výšce; nad pilířem by pod vyšší z nich bylo vidět skrz.
    for (const [side, span] of [[-1, spans[i]], [1, spans[i + 1]]] as const) {
      const spring = span.crown - span.rise, e = s + side * (HALF - 0.45), n = dir(side, 0, 0);
      if (spring - top > 0.02) add(strip([xyz(e, -FACE, top), xyz(e, FACE, top)], [xyz(e, -FACE, spring), xyz(e, FACE, spring)], [n, n]), PALACKEHO_STONE.granite);
    }
    for (const side of [-1, 1]) {
      // Zeď mezi patami oblouků, i když nájezd posune sousední klenbu níž.
      const l = s - HALF + 0.45, r = s + HALF - 0.45, n = dir(0, 0, side);
      add(strip([xyz(l, side * FACE, top), xyz(r, side * FACE, top)],
        [xyz(l, side * FACE, height(l) - SLAB), xyz(r, side * FACE, height(r) - SLAB)], [n, n]), PALACKEHO_STONE.sandstone);
      // Růžový polosloup s žulovou patkou, nad ním krakorec a arkýř s lampou.
      const column = (r: number, steps: number): [number, number][] => Array.from({ length: steps + 1 }, (_, k) => {
        const angle = k * Math.PI / steps;
        return [r * Math.cos(angle), side * (FACE - 0.05 + r * Math.sin(angle))];
      });
      const y = height(s), foot = Math.floor(Math.min(top + 1.5, y - 2.2) / BRIDGE_COURSE) * BRIDGE_COURSE;
      const middle = f.at(s, side * BALCONY.offset);
      floors.push({
        ax: middle.x, az: middle.z, bx: middle.x, bz: middle.z, hw: BALCONY.radius, ha: y, hb: y,
        // Jen část před zdí; na desce mezi arkýři a za ním rozhoduje běžná mostovka.
        floorAt: (px, pz) => {
          const o = f.offset(px, pz) * side - BALCONY.offset;
          return o >= 0 && Math.hypot(f.station(px, pz) - s, o) <= BALCONY.radius ? y : null;
        },
      });
      prism(column(1.5, ARC), s, top, foot, PALACKEHO_STONE.granite, false, true, shaft(1.5, PALACKEHO_STONE.roundGranite));
      prism(column(1.38, ARC), s, foot, y - 1.45, PALACKEHO_STONE.pink, false, true, shaft(1.38, PALACKEHO_STONE.roundPink));
      const ring = (r: number, h: number, o = BALCONY.offset) => Array.from({ length: ARC + 1 }, (_, k) => {
        const angle = k * Math.PI / ARC;
        return xyz(s + r * Math.cos(angle), side * (o + r * Math.sin(angle)), y + h);
      });
      const out = Array.from({ length: ARC + 1 }, (_, k) => dir(Math.cos(k * Math.PI / ARC), 0, side * Math.sin(k * Math.PI / ARC)));
      const back = out.map(([a, , c]): Row => [-a, 0, -c]);
      const R = BALCONY.radius, up = out.map((): Row => [0, 1, 0]);
      add(strip(ring(1.4, -1.45, FACE), ring(R + 0.1, -SLAB), out.map(([a, , c]): Row => [a * 0.7, -0.7, c * 0.7])), CORNICE);
      add(strip(ring(R + 0.1, -SLAB), ring(R + 0.1, 0.02), out), CORNICE);
      const floor = ring(R, 0.05);
      add(strip(floor.slice(0, 3), floor.slice(3).reverse(), up.slice(0, 3)), WALK, true, false, true);
      add(strip(ring(R - 0.35, parapet.height), ring(R + 0.1, parapet.height), up), CORNICE, false);
      add(strip(ring(R + 0.1, 0.94), ring(R + 0.1, parapet.height), out), CORNICE, false);
      add(strip(ring(R - 0.35, 0.94), ring(R - 0.35, parapet.height), back), CORNICE, false, true);
      // Čela na obou koncích oblouku: líc a bok sloupku, na který navazuje rovné zábradlí.
      for (const end of [-1, 1]) for (const [p, q, n] of [
        [[R - 0.24, BALCONY.offset], [R + 0.1, BALCONY.offset], dir(0, 0, -side)],
        [[R + 0.1, BALCONY.offset], [R + 0.1, parapet.offset], dir(end, 0, 0)],
      ] as [number[], number[], Row][]) {
        const foot = (h: number) => [p, q].map(([a, o]) => xyz(s + end * a, side * o, y + h));
        add(strip(foot(0), foot(parapet.height), [n, n]), CORNICE, false, true);
      }
      // Krycí deska přesahuje sloupek dovnitř arkýře; bez čela by jejím dutým koncem bylo vidět na vodu.
      for (const end of [-1, 1]) {
        const cap = (h: number) => [R - 0.35, R - 0.24].map(a => xyz(s + end * a, side * BALCONY.offset, y + h));
        add(strip(cap(0.94), cap(parapet.height), [dir(0, 0, -side), dir(0, 0, -side)]), CORNICE, false, true);
      }
      // Podlaha arkýře je vodorovná, mostovka na předmostích klesá: svislý schod uzavře mezeru pod okrajem podlahy.
      const edge = [s - R - 0.1, ...d.breaks.filter(b => Math.abs(b - s) < R + 0.1), s, s + R + 0.1].sort((a, b) => a - b);
      for (let j = 1; j < edge.length; j++) {
        const step = [edge[j - 1], edge[j]], n = dir(0, 0, -side);
        if (step.every(q => y - height(q) < 0.01)) continue;
        const riser = (h: (q: number) => number) => step.map(q => xyz(q, side * BALCONY.offset, h(q)));
        add(strip(riser(q => Math.min(y, height(q))), riser(() => y + 0.05), [n, n]), WALK, false, true, true);
      }
      const bay = (row: number) => BRIDGE_PATTERN.bay + BRIDGE_PATTERN.bayWidth * row / ARC;
      pattern(strip(ring(R, 0), ring(R, UNDER_CAP), out), bay, underCap);
      pattern(strip(ring(R - 0.24, 0), ring(R - 0.24, UNDER_CAP), back), bay, underCap, false, true);
      for (let k = 0; k < ARC; k++) {
        const point = (n: number) => [s + (R - 0.3) * Math.cos(n * Math.PI / ARC), side * (BALCONY.offset + (R - 0.3) * Math.sin(n * Math.PI / ARC))];
        const [a, o] = point(k), [b, p] = point(k + 1);
        walls.push(wall(a, o, b, p, y, y + parapet.height));
      }
    }
  }

  for (const { a, b, crown, rise } of spans) {
    const count = 9; // prohnutí dílku nad obloukem nejvýš 5,5 cm
    const rows = Array.from({ length: count + 1 }, (_, i) => {
      const s = a + (b - a) * i / count;
      return { s, ...archAt(a, b, crown, rise, s) };
    });
    add(strip(rows.map(q => xyz(q.s, FACE, q.y)), rows.map(q => xyz(q.s, -FACE, q.y)), rows.map(q => dir(q.ns, q.ny, 0))), BRIDGE_SOFFIT);
    for (const side of [-1, 1]) {
      const n = dir(0, 0, side), normals = rows.map(() => n), o = side * FACE;
      add(strip(rows.map(q => xyz(q.s, o, q.y)), rows.map(q => xyz(q.s, o, height(q.s) - SLAB)), normals), PALACKEHO_STONE.sandstone);
      // Věnec klenáků předstupuje o 6 cm; spáry míří do středu oblouku. Vnější hrana končí u líce pilíře.
      const p = o + side * 0.06;
      pattern(strip(rows.map(q => xyz(q.s, p, q.y)),
        rows.map(q => xyz(Math.max(a - 0.8, Math.min(b + 0.8, q.s - q.ns * RING)), p, q.y - q.ny * RING)), normals),
      BRIDGE_PATTERN.ring, row => row / count, true);
      for (let i = 1; i < rows.length; i++)
        navigation.push(wall(rows[i - 1].s, o, rows[i].s, o, Math.min(rows[i - 1].y, rows[i].y), Infinity));
    }
  }

  // Opěry: na pravém břehu jen líc u náplavky, na Smíchově blok mezi řekou a Hořejším nábřežím.
  // Pravobřežní líc sahá až pod chodníky: terén tam klesá pod desku a konzoly by z boku byly otevřené.
  for (const [a, b, w] of [[0, 0.8, parapet.offset], [PALACKEHO_ABUTMENT, PALACKEHO_UNDERPASS, FACE]]) {
    const mid = (a + b) / 2, half = (b - a) / 2, { x, z } = f.at(mid);
    const shape: [number, number][] = [[-half, -w], [half, -w], [half, w], [-half, w]];
    const bottom = Math.min(terrain.heightAt(x, z), d.level) - 0.5, top = (s: number) => height(s) - SLAB;
    prism(shape, mid, bottom, top, PALACKEHO_STONE.sandstone, false);
    pieces[pieces.length - 1].keep = true;
    solid(shape, mid, bottom, Math.max(top(a), top(b)));
  }

  // Předmostí: vozovka a chodníky ve výšce ulice až k líci nábřežní zdi, na krajích zábradlí ke koruně zdi.
  {
    const { near: [, r0, w0], far: [s1, r1, w1] } = PALACKEHO_APRON, y = height(0), up: Row[] = [[0, 1, 0], [0, 1, 0]];
    // k náměstí klesne o 2 cm, aby přes ně přesahující silnice dlaždice ležely nad ním a neblikaly
    const plate = (a0: number, a1: number, b0: number, b1: number, lift: number, color: string) =>
      add(strip([xyz(s1, a1, y + lift - 0.025), xyz(0, a0, y + lift)], [xyz(s1, b1, y + lift - 0.025), xyz(0, b0, y + lift)], up), color, true, false, true);
    plate(-r0, -r1, r0, r1, 0.04, ASPHALT);
    for (const side of [-1, 1]) {
      plate(...(side < 0 ? [-w0, -w1, -r0 + 0.17, -r1 + 0.17] as const : [r0 - 0.17, r1 - 0.17, w0, w1] as const), 0.05, WALK);
      plate(...(side < 0 ? [-r0, -r1, -r0 + 0.27, -r1 + 0.27] as const : [r0 - 0.27, r1 - 0.27, r0, r1] as const), 0.075, CURB);
      const o0 = side * parapet.offset, o1 = side * (w1 - 0.25), t = side * parapet.width / 2;
      const rail: [number, number][] = [[0, o0 - t], [s1, o1 - t], [s1, o1 + t], [0, o0 + t]];
      prism(rail, 0, y, y + parapet.height, PALACKEHO_STONE.sandstone);
      pieces[pieces.length - 1].keep = true; // Ultra model začíná až na s = 0
      walls.push(wall(0, o0, s1, o1, y - 0.2, y + parapet.height));
    }
  }

  // Předmostí stojí na zdivu mezi mostem a nábřežní zdí, na Smíchově končí mostovka u zdi, která nese ulici.
  {
    const { near: [, , w0], far: [s1, , w1] } = PALACKEHO_APRON, end = f.length + 0.2;
    for (const [shape, a, b] of [[[[0, -w0 + 0.2], [0, w0 - 0.2], [s1, w1 - 0.2], [s1, -w1 + 0.2]], 0, s1], [[[251.4, -f.hw], [end, -f.hw], [end, f.hw], [251.4, f.hw]], 251.4, end]] as [[number, number][], number, number][]) {
      const { x, z } = f.at((a + b) / 2), bottom = Math.min(terrain.heightAt(x, z), terrain.heightAt(f.at(a).x, f.at(a).z)) - 3, top = Math.min(height(a), height(b)) - (a ? SLAB : 0.02);
      prism(shape, 0, bottom, top, a ? PALACKEHO_STONE.retaining : PALACKEHO_STONE.sandstone, false);
      pieces[pieces.length - 1].keep = true;
      solid(shape, 0, bottom, top);
    }
  }

  const lamps = palackehoLamps().map(({ s, x, z, yaw }) => ({ x, z, yaw, y: height(s) + 0.05, style: LampStyle.Modern }));
  return { pieces, walls, navigation, lamps, supports, floors, spans };
}

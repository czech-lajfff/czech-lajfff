/** Železniční svazek nad Seifertovou. Výškopis bez mostu stáhl koleje do ulice (až o 6 m). Koleje drží niveletu z ČÚZK,
 * nad ulicí je prostá deska, po stranách plné opěry; bez zdí a parapetů mezi kolejemi (docs/visuals/seifertova.md). */
import * as THREE from 'three';
import data from '../data/seifertovaRails.json';
import heights from '../data/seifertovaHeights.json';
import type { MasonryWall } from './negrelliViaduct';

type Ground = { heightAt(x: number, z: number): number; waterLevelAsl: number };
type Rail = { id: number; p: ArrayLike<number> };

export const seifertovaTracks: { id: number; p: number[] }[] = (data.tracks as [number, number[]][]).map(([id, p]) => ({ id, p }));
export const seifertovaRails = new Set<number>([...data.bridges, ...seifertovaTracks.map(t => t.id)]);
/** Mostní cesta, podle které se pozná, že jde o skutečný svět (testy mají vlastní malé). */
export const SEIFERTOVA_ANCHOR = data.bridges[0];
/** Tloušťka desky a přesah obrysu za krajní kolej (m); linky vlaků vedou i mimo koleje z OSM. */
export const SEIFERTOVA_DEPTH = 1.2;
const HALF_WIDTH = 3.2;
/** Niveleta nad ulicí (m n. m.). */
export const SEIFERTOVA_LEVEL: number = heights.level;

/** Osa svazku: počátek u Seifertovy a směr k severovýchodu. */
const O = [1245, 160], D = [0.57, -0.82];
/** Úsek, kde pod svazkem vede ulice a chodníky (m po ose). */
export const SEIFERTOVA_OPENING = [-24, 16];

export const seifertovaAlong = (x: number, z: number): [number, number] =>
  [(x - O[0]) * D[0] + (z - O[1]) * D[1], -(x - O[0]) * D[1] + (z - O[1]) * D[0]];
const point = (s: number, o: number): [number, number] => [O[0] + s * D[0] - o * D[1], O[1] + s * D[1] + o * D[0]];

/** Výška koleje nad hladinou hry; mimo zvednutý úsek null. Konce navazují na dnešní terén. */
export function seifertovaLevel(x: number, z: number, terrain: Ground): number | null {
  const [s, o] = seifertovaAlong(x, z), [a, b, c, d] = heights.ramp;
  if (s < a || s > d || Math.abs(o) > 45) return null;
  const level = heights.level - terrain.waterLevelAsl;
  if (s >= b && s <= c) return level;
  const end = s < b ? a : d;
  // Bez umělé spodní meze: ta na kraji svazku nechávala desku trčet nad kolejištěm.
  const base = Math.min(level, terrain.heightAt(...point(end, o)));
  const k = s < b ? (s - a) / (b - a) : (d - s) / (d - c);
  return base + (level - base) * k;
}

/** Osa s body po nejvýš 4 m. */
export function seifertovaAxis(p: ArrayLike<number>): number[] {
  const out = [p[0], p[1]];
  for (let i = 2; i < p.length; i += 2) {
    const count = Math.max(1, Math.ceil(Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]) / 4));
    for (let k = 1; k <= count; k++) out.push(p[i - 2] + (p[i] - p[i - 2]) * k / count, p[i - 1] + (p[i + 1] - p[i - 1]) * k / count);
  }
  return out;
}

/** Pás, kde koleje kreslí jen dlaždice (jako v kolejišti), a to ve výšce desky. */
export function seifertovaArea(x: number, z: number): boolean {
  const [s, o] = seifertovaAlong(x, z);
  return s > heights.ramp[0] && s < heights.ramp[3] && Math.abs(o) <= 45;
}
/** Tramvajové cesty pod mostem značené jako tunel: koleje v nich jsou vidět, tak se kreslí. */
export const SEIFERTOVA_TRAM_TUNNELS = new Set([8102914, 477078032]);

const SOUTH_EDGE = 27.4;
/** Jihovýchodní parapet nájezdu cyklostezky 279818078 [s, odsazení]: deska za něj nepřesahuje, jinak by klínem vyčnívala nad stezku. */
const CYCLE_EDGE = [[-31, SOUTH_EDGE], [-27.1, SOUTH_EDGE], [-24.1, 26.3], [-15.4, 25.6]];

function cycleEdge(s: number): number {
  const k = CYCLE_EDGE.findIndex(([at]) => at >= s - 1e-6);
  if (k <= 0) return Infinity;
  const [s0, o0] = CYCLE_EDGE[k - 1], [s1, o1] = CYCLE_EDGE[k];
  return o0 + (o1 - o0) * Math.max(0, (s - s0) / (s1 - s0));
}

/** Obrys svazku po 4 m podél osy: [s, nejmenší a největší odsazení]. */
export function seifertovaOutline(rails: readonly Rail[]): [number, number, number][] {
  const [a, , , d] = heights.ramp, STEP = 8, n = Math.ceil((d - a) / STEP);
  const cuts = [...new Set([...Array.from({ length: n + 1 }, (_, i) => a + (d - a) * i / n), ...SEIFERTOVA_OPENING, -27.1])].sort((u, v) => u - v);
  const pts = rails.flatMap(r => {
    const q = seifertovaAxis(r.p);
    return Array.from({ length: q.length / 2 }, (_, i) => seifertovaAlong(q[2 * i], q[2 * i + 1])).filter(([, o]) => Math.abs(o) <= 45);
  });
  return cuts.map(s => {
    const near = pts.filter(([t]) => Math.abs(t - s) <= 2 * STEP).map(([, o]) => o);
    // Jihozápadně od ulice vedou po kraji náspu pěšiny 1164779069 a 1091989415: tam je deska užší.
    const cap = s > -48 && s < -20 ? SOUTH_EDGE : Infinity;
    return [s, Math.min(...near) - HALF_WIDTH, Math.min(cap, cycleEdge(s), Math.max(...near) + HALF_WIDTH)] as [number, number, number];
  }).filter(r => Number.isFinite(r[1]));
}

/** Nosná je celá deska, ne jen pásy kolejí: linky vlaků se od kolejí z OSM liší až o 2,7 m a mezi pásy by spadly do ulice. */
export function seifertovaFloors(terrain: Ground, rails: readonly Rail[]) {
  const outline = seifertovaOutline(rails);
  return outline.slice(1).map(([s1, lo1, hi1], k) => {
    const [s0, lo0, hi0] = outline[k];
    const corners = [point(s0, lo0), point(s0, hi0), point(s1, lo1), point(s1, hi1)];
    const xs = corners.map(c => c[0]), zs = corners.map(c => c[1]);
    return {
      ax: Math.min(...xs), az: Math.min(...zs), bx: Math.max(...xs), bz: Math.max(...zs),
      floorAt(x: number, z: number): number | null {
        const [s, o] = seifertovaAlong(x, z);
        if (s < s0 || s > s1) return null;
        const t = (s - s0) / (s1 - s0);
        if (o < lo0 + (lo1 - lo0) * t || o > hi0 + (hi1 - hi0) * t) return null;
        const level = seifertovaLevel(x, z, terrain);
        return level !== null && level > terrain.heightAt(x, z) + 0.02 ? level : null;
      },
    };
  });
}

/** Nejkratší a nejdelší dosah štěrku za jihozápadním koncem desky (m). */
export const SEIFERTOVA_APRON = [2, 9];

/** Deska nad ulicí a plné opěry. */
export function seifertovaMasonry(terrain: Ground, walls: MasonryWall[], rails: readonly Rail[]) {
  const position: number[] = [], topFaces: number[] = [];
  type V = [number, number, number];
  /** Čtyřúhelník obrácený ve směru `n`. */
  const quad = (a: V, b: V, c: V, d: V, n: V, to = position) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const flip = (u[1] * v[2] - u[2] * v[1]) * n[0] + (u[2] * v[0] - u[0] * v[2]) * n[1] + (u[0] * v[1] - u[1] * v[0]) * n[2] < 0;
    for (const p of flip ? [a, d, c, a, c, b] : [a, b, c, a, c, d]) to.push(...p);
  };
  const outline = seifertovaOutline(rails), [from, to] = SEIFERTOVA_OPENING;
  const open = (s: number) => s > from && s < to;
  /** Horní hrana pod pásy kolejí, spodní hrana desky nebo paty opěry. */
  const vertex = (s: number, o: number, deck: boolean): { top: V; bottom: V } => {
    const [x, z] = point(s, o), ground = terrain.heightAt(x, z);
    // Povrch kryje celý obrys (žádné cípy světlé země) a zůstává pod štěrkem kolejí, který leží 7 cm nad terénem i niveletou.
    const top = Math.max(ground + 0.04, (seifertovaLevel(x, z, terrain) ?? ground) - 0.06);
    return { top: [x, top, z], bottom: [x, deck ? top - SEIFERTOVA_DEPTH : ground - 0.35, z] };
  };
  // Nízký lem na kraji náspu nezastaví chodce na pěšině, která po něm vede.
  const wall = (a: V, b: V, base: number) => {
    const top = Math.max(a[1], b[1]), middle = (a[1] + b[1]) / 2 - terrain.heightAt((a[0] + b[0]) / 2, (a[2] + b[2]) / 2);
    if (middle > 1) walls.push({ ax: a[0], az: a[2], bx: b[0], bz: b[2], base, top });
  };
  // Povrch po malých polích: koleje drží výšku v každém bodě, hrubé pole by je na rampách překrylo.
  const across = 16, cells: [number, number, number][] = outline.slice(0, 1);
  for (let k = 1; k < outline.length; k++) {
    const [s0, lo0, hi0] = outline[k - 1], [s1, lo1, hi1] = outline[k], n = Math.ceil((s1 - s0) / 2);
    for (let i = 1; i <= n; i++) cells.push([s0 + (s1 - s0) * i / n, lo0 + (lo1 - lo0) * i / n, hi0 + (hi1 - hi0) * i / n]);
  }
  for (let k = 1; k < cells.length; k++) {
    const [s0, lo0, hi0] = cells[k - 1], [s1, lo1, hi1] = cells[k], deck = open((s0 + s1) / 2);
    const row = (s: number, lo: number, hi: number) => Array.from({ length: across + 1 }, (_, i) => vertex(s, lo + (hi - lo) * i / across, deck));
    const r0 = row(s0, lo0, hi0), r1 = row(s1, lo1, hi1);
    for (let i = 0; i < across; i++) {
      quad(r0[i].top, r0[i + 1].top, r1[i + 1].top, r1[i].top, [0, 1, 0], topFaces);
      if (deck) quad(r0[i].bottom, r0[i + 1].bottom, r1[i + 1].bottom, r1[i].bottom, [0, -1, 0]);
    }
    for (const [i, side] of [[0, -1], [across, 1]] as const) {
      const a = r0[i], b = r1[i], normal: V = [-side * D[1], 0, side * D[0]];
      if (a.top[1] - a.bottom[1] < 0.1 && b.top[1] - b.bottom[1] < 0.1) continue;
      quad(a.bottom, b.bottom, b.top, a.top, normal);
      if (!deck) wall(a.top, b.top, Math.min(a.bottom[1], b.bottom[1]));
    }
  }
  // Za jihozápadním koncem přechází štěrk do země nepravidelným okrajem, ne rovným řezem (na severovýchodě navazuje estakáda).
  const [endS, endLo, endHi] = cells[0];
  const apron = Array.from({ length: across + 1 }, (_, i) => {
    const o = endLo + (endHi - endLo) * i / across, reach = SEIFERTOVA_APRON[0] + (SEIFERTOVA_APRON[1] - SEIFERTOVA_APRON[0]) * ((i * 7) % 11) / 10;
    // po 1,5 m, ať štěrk sleduje terén
    return Array.from({ length: 7 }, (_, j) => vertex(endS - reach * j / 6, o, false).top);
  });
  for (let i = 0; i < across; i++) for (let j = 0; j < 6; j++) quad(apron[i][j], apron[i + 1][j], apron[i + 1][j + 1], apron[i][j + 1], [0, 1, 0], topFaces);
  // Líce opěr do ulice a čela na koncích úseku.
  for (const [s, dir] of [[from, 1], [to, -1], [heights.ramp[0], -1], [heights.ramp[3], 1]] as const) {
    const cut = outline.find(r => Math.abs(r[0] - s) < 1e-6);
    if (!cut) continue;
    const row = Array.from({ length: across + 1 }, (_, i) => vertex(s, cut[1] + (cut[2] - cut[1]) * i / across, false));
    for (let i = 0; i < across; i++) {
      const a = row[i], b = row[i + 1];
      if (a.top[1] - a.bottom[1] < 0.5 && b.top[1] - b.bottom[1] < 0.5) continue;
      quad(a.bottom, b.bottom, b.top, a.top, [dir * D[0], 0, dir * D[1]]);
      wall(a.top, b.top, Math.min(a.bottom[1], b.bottom[1]));
    }
  }
  const geometry = (points: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    g.setIndex(Array.from({ length: points.length / 3 }, (_, i) => i));
    g.computeVertexNormals();
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(points.length / 3 * 2), 2));
    return g;
  };
  return { body: geometry(position), bed: geometry(topFaces), triangles: (position.length + topFaces.length) / 9 };
}

/** Snížená vozovka pod mostem (odhad): uzly kolem osy ulice klesnou, dál plynule přejdou na dnešní zem. Na straně
 * rampy cyklostezky jen do 10 m (dál přechod do 15 m), jinak by se rampa propadla; druhá strana s pruhy a
 * chodníkem do 18 m (přechod do 26 m). */
const STREET = [[1190, 128], [1207, 137], [1217, 141], [1227, 146], [1270, 172], [1285, 182], [1300, 196], [1320, 221], [1335, 235]];
export function fitSeifertovaStreet(t: { x0: number; z0: number; cell: number; nx: number; nz: number; heights: Float32Array; waterLevelAsl: number }) {
  if (t.cell !== 10) return;
  const [[x0, h0], [x1, h1]] = heights.road;
  for (let row = Math.max(0, Math.ceil((100 - t.z0) / 10)); row < t.nz && t.z0 + row * 10 <= 260; row++) {
    for (let col = Math.max(0, Math.ceil((1160 - t.x0) / 10)); col < t.nx && t.x0 + col * 10 <= 1350; col++) {
      const x = t.x0 + col * 10, z = t.z0 + row * 10;
      let best = Infinity, px = x, wide = false;
      for (let i = 1; i < STREET.length; i++) {
        const [ax, az] = STREET[i - 1], [bx, bz] = STREET[i], dx = bx - ax, dz = bz - az;
        const k = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
        const d = Math.hypot(x - ax - dx * k, z - az - dz * k);
        if (d < best) { best = d; px = ax + dx * k; wide = dx * (z - az) - dz * (x - ax) > 0; }
      }
      const along = px < x0 ? (px - 1195) / (x0 - 1195) : px > x1 ? (1320 - px) / (1320 - x1) : 1;
      const w = Math.max(0, Math.min(1, along)) * Math.max(0, Math.min(1, wide ? (26 - best) / 8 : (15 - best) / 5));
      const road = h0 + (h1 - h0) * Math.max(0, Math.min(1, (px - x0) / (x1 - x0))) - t.waterLevelAsl;
      const i = row * t.nx + col;
      t.heights[i] += (Math.min(t.heights[i], road) - t.heights[i]) * w;
    }
  }
}

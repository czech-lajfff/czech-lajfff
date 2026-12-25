import { BufferGeometry, Float32BufferAttribute } from 'three';
import type { RoadRec } from '../data/types';
import type { Terrain } from './Terrain';
import { deckFrame, type DeckSeg } from './bridgeEdges';

export const KAMPA_PARK = 28702063;
const WEST = 5.8, EAST = 2.6, HALF = 1.55, GRADE = 0.10, CREST = 4.20, DEPTH = 0.60;
/** hladina Čertovky nad jezem u Velkopřevorského mlýna (úsek sitkov) */
const CERTOVKA_LEVEL = 1.15;
type Ground = Pick<Terrain, 'heightAt' | 'isWater' | 'waterLevelAt'>;
type Point = { s: number; n: number; y: number };
type Wall = { ax: number; az: number; bx: number; bz: number; base: number; endBase: number; top: number };

/** Herní profil #717, nikoli zaměření. s od Nosticovy zahrady, n kladné k jihu. */
export function kampaParkRamp(road: RoadRec, terrain: Ground, slopeLimit: number) {
  const { p } = road;
  if (road.id !== KAMPA_PARK || road.t !== 'footway' || road.bridge !== 1 || road.tunnel || road.layer !== 1 ||
      road.tram || road.bp || road.arc || road.name || road.w !== 2.5 || !(GRADE <= slopeLimit) || p.length !== 4 ||
      p[0] !== Math.fround(-988.3) || p[1] !== Math.fround(255.4) ||
      p[2] !== Math.fround(-969.8) || p[3] !== Math.fround(256.4)) return null;

  const { ux, uz, length, station, offset } = deckFrame(p[0], p[1], p[2], p[3]);
  const at = (s: number, n = 0): [number, number] => [p[0] + ux * s - uz * n, p[1] + uz * s + ux * n];
  const mid = length / 2, start = -WEST, end = length + EAST;
  const level = terrain.waterLevelAt(...at(mid));
  if (Math.abs(level - CERTOVKA_LEVEL) > 0.01) return null;
  // Suchá čela přes celou kontrolní šířku #704, včetně původní tolerance.
  function bank(s: number) {
    const heights = [];
    for (let i = -16; i <= 16; i++) {
      const q = at(s, 1.85 * i / 16);
      if (terrain.isWater(...q)) return NaN;
      heights.push(terrain.heightAt(...q));
    }
    const y = Math.max(...heights) + 0.03;
    return y - Math.min(...heights) <= 0.12 ? y : NaN;
  }
  const west = bank(start), east = bank(end);
  const a = start + (CREST - west) / GRADE, b = end - (CREST - east) / GRADE;
  const height = (s: number) => Math.min(west + GRADE * (s - start), CREST, east + GRADE * (end - s));
  if (!(0.1 < a && a < mid - 1.5 && mid + 1.5 < b && b < length - 0.1)) return null;
  // Profil #717 zůstává vůči datu stejný; nad hladinou Čertovky 1,15 m vychází podhled
  // v pásmu 2,2576 / 2,2878 m (3,4076 / 3,4378 m nad y = 0).
  if (!(height(mid - 5.3) - DEPTH >= 3.4076 && height(mid + 3.9) - DEPTH >= 3.4378)) return null;
  // Stejný vodní pás a minimální rezervy včetně obou krajních řezů.
  for (let i = -53; i <= 39; i++) {
    const s = mid + i / 10;
    for (const n of [-1.5, 0, 1.5]) {
      const q = at(s, n);
      if (!terrain.isWater(...q) || Math.abs(terrain.waterLevelAt(...q) - level) > 0.01 ||
          !(terrain.heightAt(...q) < level)) return null;
    }
  }

  // Posledních 1,10 m na obou koncích je otevřených i z boku. Střed pokračuje
  // po přímce, kraje se sklápějí k terénu. Mírné rozevření pouze na vnější
  // straně odklonu pěšin 28702057 a 1234073371 (19 a 2 cm na čele).
  // Příčný řez kolmo k pěšině zasahuje za uzel až o 5 cm.
  const left = start + 1.1, right = end - 1.1;
  const rows: Point[][] = [];
  for (const s of [start, left, -3.2, 0.1, a, b, length - 0.1, right, end]) {
    const row: Point[] = [];
    const north = HALF + 0.19 * Math.max(0, (0.1 - s) / (WEST + 0.1));
    const south = HALF + 0.02 * Math.max(0, (s - length + 0.1) / (EAST + 0.1));
    // Východní dlažba leží až 43 mm nad terénem. Na čele nechat vodorovný
    // střed užší, aby dlažba na straně vyššího břehu nevystoupila skrz desku.
    const flat = s === end ? 0.35 : 0.55;
    for (const n of [-north, -flat, flat, south]) {
      let y = height(s);
      if ((s <= left || s >= right) && Math.abs(n) >= HALF) {
        const q = at(s, n);
        y = terrain.heightAt(...q) + (s >= right ? 0.055 : 0.03);
        if (terrain.isWater(...q) || !(-0.025 <= height(s) - y && height(s) - y < 0.25)) return null;
      }
      row.push({ s, n, y });
    }
    rows.push(row);
  }

  // Znovu ověřit i vnitřek bočních nástupů, ne jen vrcholy. Na volném
  // okraji má opora přejít na souš, nikoli do vodní masky nebo nad sráz.
  for (const [from, to] of [[0, 1], [rows.length - 2, rows.length - 1]]) {
    for (const j of [0, 3]) {
      const u = rows[from][j], v = rows[to][j];
      for (let i = 1; i < 11; i++) {
        const f = i / 11, q = at(u.s + (v.s - u.s) * f, u.n + (v.n - u.n) * f);
        const gap = u.y + (v.y - u.y) * f - terrain.heightAt(...q);
        if (terrain.isWater(...q) || !(0 <= gap && gap <= 0.06)) return null;
      }
    }
  }

  // Jediná triangulace pro kresbu i oporu. Podhled je posunutý svisle,
  // nikoliv po normále. Žádné půlkruhy ani boční tolerance mimo desku.
  const positions: number[] = [];
  const surface: [Point, Point, Point][] = [];
  function vertex(v: Point, down = 0) {
    const [x, z] = at(v.s, v.n);
    positions.push(x, v.y - down, z);
  }
  function triangle(u: Point, v: Point, w: Point) {
    surface.push([u, v, w]);
    vertex(u); vertex(v); vertex(w);
    vertex(w, DEPTH); vertex(v, DEPTH); vertex(u, DEPTH);
  }
  function side(u: Point, v: Point) {
    vertex(u); vertex(u, DEPTH); vertex(v);
    vertex(v); vertex(u, DEPTH); vertex(v, DEPTH);
  }
  for (let i = 1; i < rows.length; i++) {
    const lo = rows[i - 1], hi = rows[i];
    for (let j = 1; j < lo.length; j++) {
      triangle(lo[j - 1], lo[j], hi[j - 1]);
      triangle(hi[j - 1], lo[j], hi[j]);
      if (i === 1) side(lo[j - 1], lo[j]);
      if (i === rows.length - 1) side(hi[j], hi[j - 1]);
    }
    side(hi[0], lo[0]);
    side(lo[3], hi[3]);
  }
  const deck = new BufferGeometry();
  deck.setAttribute('position', new Float32BufferAttribute(positions, 3));
  deck.computeVertexNormals();

  function floorAt(x: number, z: number) {
    const s = station(x, z), n = -offset(x, z);
    if (s < start - 1e-9 || s > end + 1e-9 || Math.abs(n) > 1.85) return null;
    for (const [u, v, w] of surface) {
      if (s < Math.min(u.s, w.s, v.s) - 1e-9 || s > Math.max(u.s, w.s, v.s) + 1e-9) continue;
      const det = (v.s - u.s) * (w.n - u.n) - (v.n - u.n) * (w.s - u.s);
      const f = ((s - u.s) * (w.n - u.n) - (n - u.n) * (w.s - u.s)) / det;
      const g = ((n - u.n) * (v.s - u.s) - (s - u.s) * (v.n - u.n)) / det;
      if (f >= -1e-10 && g >= -1e-10 && f + g <= 1 + 1e-10) return u.y + f * (v.y - u.y) + g * (w.y - u.y);
    }
    return null;
  }

  const guards: DeckSeg[] = [], walls: Wall[] = [];
  // Vnější líc je o 5 mm uvnitř desky: zapuštěná pata se nekreslí přes její bok.
  const inside = 1.05, outside = HALF - 0.005, center = (inside + outside) / 2;
  const cuts = [left, a, b, right];
  for (const sign of [-1, 1]) for (let i = 1; i < cuts.length; i++) {
    const s = cuts[i - 1], t = cuts[i], ha = height(s) + 1.1, hb = height(t) + 1.1;
    const [ax, az] = at(s, sign * center), [bx, bz] = at(t, sign * center);
    guards.push({ ax, az, bx, bz, ha, hb, hw: (outside - inside) / 2 });
    // Zvenku nesmí jít vstoupit do zdi ani se přichytit k desce skrz ni.
    function wall(from: number, u: number, to: number, v: number) {
      const [ax, az] = at(from, sign * u), [bx, bz] = at(to, sign * v);
      walls.push({ ax, az, bx, bz, base: height(from) - DEPTH, endBase: height(to) - DEPTH, top: Math.max(ha, hb) });
    }
    wall(s, inside, t, inside);
    wall(s, outside, t, outside);
    if (s === left) wall(s, inside, s, outside);
    if (t === right) wall(t, inside, t, outside);
  }
  const [ax, az] = at(start), [bx, bz] = at(end);
  return { deck, guards, walls, floorAt, bounds: { ax, az, bx, bz, hw: 1.85, ha: west, hb: east } };
}

/** Estakáda přes údolí Rokytky (Holešovická přeložka). Vyhlazený výškopis stáhl koleje do údolí:
 * výšku drží niveleta z DMP ČÚZK, pod ní stojí prosté pilíře. Moderní stavba, jen prostá hmota (#1805).
 * Polohy pilířů jsou odhad, ne zaměření (docs/visuals/rokytka-estakada.md). */
import * as THREE from 'three';
import data from '../data/rokytkaViaduct.json';
import heights from '../data/bridgeDeckHeights.json';
import { parapetRuns, type MasonryWall } from './negrelliViaduct';

type Ground = { heightAt(x: number, z: number): number; waterLevelAsl: number };

/** Mostní koleje estakády a mostu přes Primátorskou (ID cest OSM). */
const BRIDGES = [12216087, 13139725, 159059959, 159059964, 1563841850, 1563841851, 1563841854, 1563841855, 1124826547, 1124826548];
/** Pozemní koleje na náspu, které musí jet ve stejné výšce (výřezy z OSM v datech). */
export const rokytkaTracks: { id: number; p: number[] }[] = Object.entries(data.tracks).map(([id, p]) => ({ id: Number(id), p }));
export const rokytkaRails = new Set([...BRIDGES, ...rokytkaTracks.map(t => t.id)]);
/** Tloušťka desky: silnější by nad Zenklovou nenechala místo pro trolej. */
export const ROKYTKA_DEPTH = 1.9;
export const ROKYTKA_HALF_WIDTH = 2.3;

const axis = data.axis as [number, number, number][];
const profile = heights.profiles.rokytka as [number, number][];

/** Staničení nejbližšího bodu osy (m od začátku OSM cesty 13139725). */
export function rokytkaStation(x: number, z: number) {
  let best = Infinity, station = 0;
  for (let i = 1; i < axis.length; i++) {
    const [ax, az, as] = axis[i - 1], [bx, bz, bs] = axis[i];
    const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const d = (x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2;
    if (d < best) { best = d; station = as + (bs - as) * t; }
  }
  return station;
}

/** Výška nivelety v m n. m.; mimo zvednutý úsek null. */
export function rokytkaLevel(station: number) {
  for (let i = 1; i < profile.length; i++) {
    const [a, ha] = profile[i - 1], [b, hb] = profile[i];
    if (station >= a && station <= b) return ha + (hb - ha) * (station - a) / (b - a);
  }
  return null;
}

/** Osa s body po nejvýš 8 m, aby deska sledovala niveletu a násep terén. */
export function rokytkaAxis(id: number, p: ArrayLike<number>): ArrayLike<number> {
  if (!rokytkaRails.has(id)) return p;
  const out = [p[0], p[1]];
  for (let i = 2; i < p.length; i += 2) {
    const count = Math.max(1, Math.ceil(Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]) / 8));
    for (let k = 1; k <= count; k++) out.push(p[i - 2] + (p[i] - p[i - 2]) * k / count, p[i - 1] + (p[i + 1] - p[i - 1]) * k / count);
  }
  return out;
}

/** Díl nivelety nad terénem: na koncích úseku plynule od nuly, jinak by tam vlak přeskočil schůdek.
 * Na jihovýchodě začíná náběh až za začátky pozemních kolejí (staničení asi −147). */
export function rokytkaRamp(station: number) {
  const k = Math.max(0, Math.min(1, (station + 145) / 40, (690 - station) / 40));
  return k * k * (3 - 2 * k);
}

export function rokytkaProfile(p: ArrayLike<number>, out: number[], terrain: Ground) {
  for (let i = 0; i < out.length; i++) {
    const x = p[2 * i], z = p[2 * i + 1], station = rokytkaStation(x, z), level = rokytkaLevel(station);
    const ground = terrain.heightAt(x, z) + 0.02;
    out[i] = level === null ? ground : ground + Math.max(0, level - terrain.waterLevelAsl - ground) * rokytkaRamp(station);
  }
}

function block(x: number, z: number, angle: number, along: number, across: number, bottom: number, top: number) {
  const box = new THREE.BoxGeometry(across, top - bottom, along);
  // Horní a spodní stěna se schovají v desce a v zemi.
  const index = Array.from(box.index!.array);
  box.setIndex([...index.slice(0, 12), ...index.slice(24)]);
  return box.rotateY(angle).translate(x, (top + bottom) / 2, z);
}

/** Pilíře, opěry, plný násep a poprsní zdi po vnějších hranách. */
export function rokytkaMasonry(terrain: Ground, deckAt: (x: number, z: number) => number | null,
  walls: MasonryWall[], support: (x: number, z: number, bottom: number, top: number, halfWidth: number) => void,
  rails: readonly { id: number; p: ArrayLike<number> }[]) {
  const piers: THREE.BufferGeometry[] = [], parapets: THREE.BufferGeometry[] = [];
  /** `thin`: z kilometrové dálky pod pixel, do nejhrubší úrovně nepatří. */
  const solid = (x: number, z: number, angle: number, along: number, across: number, thin = false) => {
    // Deska pod bodem: u rozvětvení nemusí osa mezi kolejemi na žádné ležet, proto i krajní body.
    const vx = Math.cos(angle) * across / 2, vz = -Math.sin(angle) * across / 2;
    const y = [0, -0.7, 0.7].map(k => deckAt(x + k * vx, z + k * vz)).find(v => v !== null);
    if (y === undefined || y === null) return;
    const bottom = terrain.heightAt(x, z) - 0.35, top = y - ROKYTKA_DEPTH;
    if (top - bottom < 0.4) return;
    piers.push(block(x, z, angle, along, across, bottom, top));
    piers.at(-1)!.userData.thin = thin;
    support(x, z, bottom, top, across / 2);
    const ux = Math.sin(angle) * along / 2, uz = Math.cos(angle) * along / 2;
    const corners = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => [x + a * ux + b * vx, z + a * uz + b * vz]);
    for (let i = 0; i < 4; i++) {
      const [ax, az] = corners[i], [bx, bz] = corners[(i + 1) % 4];
      walls.push({ ax, az, bx, bz, base: bottom, top });
    }
  };
  for (const [x, z, angle, along, across] of data.piers) solid(x, z, angle, along, across);
  for (const [x, z, angle, along, across] of data.fill) solid(x, z, angle, along, across, true);
  const { segments, hidden } = parapetRuns(terrain, deckAt, rails);
  for (const [a, b] of [...segments, ...hidden]) {
    walls.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, base: Math.min(a.y, b.y) - ROKYTKA_DEPTH, top: Math.max(a.y, b.y) + 1.1 });
  }
  for (const [a, b] of segments) {
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const wall = new THREE.BoxGeometry(0.3, 1.3, length + 0.15);
    const position = wall.getAttribute('position');
    // Poprsní zeď sleduje sklon: konce kvádru posunout na výšku desky.
    for (let v = 0; v < position.count; v++) {
      position.setY(v, position.getY(v) + 0.45 + a.y + (b.y - a.y) * (position.getZ(v) / length + 0.5));
    }
    wall.rotateY(Math.atan2(b.x - a.x, b.z - a.z)).translate((a.x + b.x) / 2, 0, (a.z + b.z) / 2);
    wall.userData.thin = true;
    parapets.push(wall);
  }
  return { piers, parapets };
}

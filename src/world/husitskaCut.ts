import { BufferGeometry, Float32BufferAttribute } from 'three';
import type { BaseData } from '../data/types';
import { terrainCell } from './kosarekBank';

const tracks = [910376813, 910376814];
export const HUSITSKA_AREA = { x0: 1290, x1: 1320, z0: 60, z1: 80, cuts: [] };
type Point = { x: number; z: number };
type Height = (x: number, z: number) => number;

/** Úzký výřez pod výhybkou. Mimo něj doplňuje dlaždice původní povrch DMR. */
export function husitskaCut(rails: BaseData['bridgeRails'], ground: Height,
  deckAt: (x: number, z: number, id: number) => number | null) {
  const ways = tracks.map(id => rails.find(way => way.id === id));
  if (ways.some(way => !way || way.p.length !== 4)) return;
  const [ax, az, bx, bz] = ways[0]!.p;
  const length = Math.hypot(bx - ax, bz - az);
  if (Math.abs(ax - 1312.3) > 0.1 || Math.abs(az - 60.7) > 0.1 || Math.abs(length - 22.11) > 0.1) return;
  const ux = (bx - ax) / length, uz = (bz - az) / length;
  const along = (x: number, z: number) => (x - ax) * ux + (z - az) * uz;
  const across = (x: number, z: number) => (x - ax) * uz - (z - az) * ux;
  const start = 1.55, end = 20.45, left = 0.08;
  const right = (s: number) => 1.27 + 0.067 * s;
  const innerStart = 2.4, innerEnd = 19.45, innerLeft = 0.55, rim = 0.30;
  const cuts = [
    ...[start, end, innerStart, innerEnd].map(s => (p: Point) => along(p.x, p.z) - s),
    ...[left, innerLeft].map(t => (p: Point) => across(p.x, p.z) - t),
    ...[0, rim].map(t => (p: Point) => across(p.x, p.z) - right(along(p.x, p.z)) + t),
  ];
  const decks: Height[] = [];
  for (const way of ways) {
    const [x, z, endX, endZ] = way!.p;
    const a = deckAt(x, z, way!.id), b = deckAt(endX, endZ, way!.id);
    if (a === null || b === null) return;
    const dx = endX - x, dz = endZ - z, len2 = dx * dx + dz * dz;
    decks.push((px, pz) => a + (b - a) * (((px - x) * dx + (pz - z) * dz) / len2));
  }
  const pos: number[] = [], indices: number[] = [], vertices = new Map<string, number>();
  const vertex = ({ x, z }: Point) => {
    x = Math.fround(x); z = Math.fround(z);
    const key = `${x},${z}`, known = vertices.get(key);
    if (known !== undefined) return known;
    const s = along(x, z), t = across(x, z), y = ground(x, z);
    const weight = Math.max(0, Math.min(1, (s - start) / (innerStart - start), (end - s) / (end - innerEnd),
      (t - left) / (innerLeft - left), (right(s) - t) / rim));
    const id = pos.length / 3;
    pos.push(x, Math.fround(y - weight * Math.max(0, y - Math.min(decks[0](x, z), decks[1](x, z)) + 0.025)), z);
    vertices.set(key, id);
    return id;
  };
  const { x0, x1, z0, z1 } = HUSITSKA_AREA;
  for (let z = z0; z < z1; z += 10) for (let x = x0; x < x1; x += 10) {
    for (const polygon of terrainCell(x, z, cuts)) {
      const points = polygon.map(vertex);
      for (let i = 2; i < points.length; i++) {
        const [a, b, c] = [points[0], points[i - 1], points[i]];
        if (a !== b && b !== c && a !== c) indices.push(a, b, c);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  // Po obvodu zůstávají obě původní mostovky. Výšku svahu uvnitř čteme
  // z týchž trojúhelníků, které jsou vložené do clipmapy.
  const heightAt = (x: number, z: number): number | undefined => {
    if (x < x0 || x > x1 || z < z0 || z > z1) return;
    const s = along(x, z), t = across(x, z);
    if (s < start || s > end || t < left || t > right(s)) return;
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
      const dx = x - pos[a], dz = z - pos[a + 2];
      const bx = pos[b] - pos[a], bz = pos[b + 2] - pos[a + 2];
      const cx = pos[c] - pos[a], cz = pos[c + 2] - pos[a + 2];
      const area = bx * cz - bz * cx;
      if (Math.abs(area) < 1e-8) continue;
      const u = (dx * cz - dz * cx) / area, v = (bx * dz - bz * dx) / area;
      if (u >= -1e-7 && v >= -1e-7 && u + v <= 1 + 1e-7) {
        return pos[a + 1] + u * (pos[b + 1] - pos[a + 1]) + v * (pos[c + 1] - pos[a + 1]);
      }
    }
  };
  return { geometry, heightAt };
}

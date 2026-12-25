import { BufferAttribute, BufferGeometry, Color } from 'three';
import { FURN_DRAW_M, type MergeMesh, type MergeSource } from '../city/StreetFurniture';
import type { Collision } from './Collision';
import type { WorldStream } from './WorldStream';

const TILE = '-1,-4';
const STREET_SLOPE = .2875;
const SOUTH = 1556.5, NORTH = 1698.2;
const FENCE_H = .94, SILL_H = .15;

// Vstupy od jihu k severu (staničení −z u líce plotu a volná šířka ve směru ulice).
// Ortofoto IPR, 7.–8. 4. 2026. Adresní uzly OSM identifikují domy, nikoli branky.
export const CECHOVA_ENTRANCES = [
  { house: 18, at: 1563.8, width: 1.65 }, { house: 20, at: 1575.0, width: 1.8 },
  { house: 22, at: 1592.5, width: 1.65 }, { house: 24, at: 1604.3, width: 1.85 },
  { house: 26, at: 1618.4, width: 1.75 }, { house: 28, at: 1634.8, width: 1.95 },
  { house: 30, at: 1648.9, width: 1.65 }, { house: 32, at: 1660.4, width: 1.75 },
  { house: 34, at: 1674.5, width: 2.15 }, { house: 36, at: 1685.7, width: 2.4 },
] as const;

export interface FrontGardenSpan { start: number; end: number }
type Point = [number, number, number];
type HeightAt = (x: number, z: number) => number;

/** Segmenty mezi zaměřenými brankami. Stejné řezy používá zeleň, plot i kolize. */
export function frontGardenSpans(): FrontGardenSpan[] {
  return [...CECHOVA_ENTRANCES.map((g, i) => ({
    start: i ? CECHOVA_ENTRANCES[i - 1].at + CECHOVA_ENTRANCES[i - 1].width / 2 : SOUTH,
    end: g.at - g.width / 2,
  })), { start: CECHOVA_ENTRANCES[CECHOVA_ENTRANCES.length - 1].at + CECHOVA_ENTRANCES[CECHOVA_ENTRANCES.length - 1].width / 2, end: NORTH }];
}

/** Metráž podél Čechovy. Kladné odsazení jde od plotu kolmo k fasádě, záporné k chodníku. */
export function frontGardenPoint(station: number, inset = 0): [number, number] {
  const fence = -12.45 + STREET_SLOPE * (1499.22 - station) + 12.35;
  return [fence + inset, -station - STREET_SLOPE * inset];
}

const foliage = [1560, 1578.6, 1588.2, 1609.8, 1624.7, 1640.6];
const brickPosts = [0, 1, 3, 6, 9];
const iron = new Color(0x36443b), stone = new Color(0x63554a), brick = new Color(0x78594a);
const grass = new Color(0x596c39), shrubs = new Color(0x486136);

/** Nízký sokl, dva vodorovné pásy a řídké sloupky. Model je součástí dávky mobiliáře. */
export function frontGardenMesh(span: FrontGardenSpan, index: number, heightAt: HeightAt): MergeMesh {
  const { start, end } = span, length = end - start;
  const pos: number[] = [], col: number[] = [];
  const point = (s: number, inset: number, h: number): Point => {
    const [x, z] = frontGardenPoint(s, inset);
    return [x, heightAt(x, z) + h, z];
  };
  const tri = (a: Point, b: Point, c: Point, color: Color) => {
    pos.push(...a, ...b, ...c);
    col.push(color.r, color.g, color.b, color.r, color.g, color.b, color.r, color.g, color.b);
  };
  const quad = (a: Point, b: Point, c: Point, d: Point, color: Color, bothSides = false) => {
    tri(a, b, c, color); tri(a, c, d, color);
    if (bothSides) { tri(a, c, b, color); tri(a, d, c, color); }
  };
  const strip = (a: number, b: number, depth: number, from: number, to: number, color: Color) =>
    quad(point(a, depth, from), point(b, depth, from), point(b, depth, to), point(a, depth, to), color, true);

  // Kratší plošky sledují terén i tam, kde ulice mění spád. Branky mají celý profil volný.
  const pieces = Math.ceil(length / 5);
  for (let i = 0; i < pieces; i++) {
    const a = start + length * i / pieces, b = start + length * (i + 1) / pieces;
    quad(point(a, .11, .065), point(a, 3.65, .065), point(b, 3.65, .065), point(b, .11, .065), grass);
    strip(a, b, -.06, -.06, SILL_H, stone);
    quad(point(a, -.06, SILL_H), point(a, .11, SILL_H), point(b, .11, SILL_H), point(b, -.06, SILL_H), stone);
  }
  strip(start, end, 0, .30, .34, iron);
  strip(start, end, 0, .84, .89, iron);
  const posts = Math.ceil(length / .78);
  for (let i = 0; i < posts; i++) {
    const s = start + length * (i + .5) / posts;
    const a = point(s - .038, 0, SILL_H), b = point(s + .038, 0, SILL_H), c = point(s, 0, FENCE_H);
    tri(a, b, c, iron); tri(c, b, a, iron);
  }
  if (brickPosts.includes(index)) {
    const a = start + .035, b = start + .29;
    const A = point(a, -.055, 0), B = point(b, -.055, 0), C = point(b, .17, 0), D = point(a, .17, 0);
    const atop = point(a, -.055, 1.03), btop = point(b, -.055, 1.03), ctop = point(b, .17, 1.03), dtop = point(a, .17, 1.03);
    quad(A, atop, btop, B, brick); quad(B, btop, ctop, C, brick);
    quad(C, ctop, dtop, D, brick); quad(D, dtop, atop, A, brick);
    quad(atop, dtop, ctop, btop, brick);
  }
  for (const s of foliage) {
    if (s < start + .9 || s > end - .9) continue;
    const top = point(s, 1.9, .64), a = point(s - .82, 1.85, .09), b = point(s, 2.58, .08),
      c = point(s + .74, 1.85, .09), d = point(s, 1.17, .08);
    tri(a, b, top, shrubs); tri(b, c, top, shrubs); tri(c, d, top, shrubs); tri(d, a, top, shrubs);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geometry.computeVertexNormals();
  const mesh = {
    pos: geometry.attributes.position.array as Float32Array, nrm: geometry.attributes.normal.array as Float32Array,
    col: new Float32Array(col), verts: pos.length / 3,
  };
  geometry.dispose();
  return mesh;
}

export class FrontGardenEdges implements MergeSource {
  dirty = false;
  private pieces: { x: number; z: number; half: number; mesh: MergeMesh }[] = [];

  constructor(world: WorldStream, collision: Collision) {
    const key = `front-gardens:${TILE}`;
    const load = (tile: { key: string }) => {
      if (tile.key !== TILE) return;
      const heightAt = (x: number, z: number) => collision.terrain.heightAt(x, z);
      const spans = frontGardenSpans();
      this.pieces = spans.map((span, i) => {
        const [x, z] = frontGardenPoint((span.start + span.end) / 2);
        return { x, z, half: (span.end - span.start) * .53, mesh: frontGardenMesh(span, i, heightAt) };
      });
      collision.addSegs(key, spans.map(({ start, end }) => {
        const [ax, az] = frontGardenPoint(start), [bx, bz] = frontGardenPoint(end);
        const a = heightAt(ax, az), b = heightAt(bx, bz);
        return { ax, az, bx, bz, base: a - .16, endBase: b - .16, top: Math.max(a, b) + FENCE_H, id: -1 };
      }));
      this.dirty = true;
    };
    world.onTileLoaded.push(load);
    world.onTileUnloaded.push(tile => {
      if (tile.key !== TILE) return;
      collision.removeTile(key);
      this.pieces = [];
      this.dirty = true;
    });
    world.forEachTile(load);
  }

  collect(cx: number, cz: number, margin: number, add: Parameters<MergeSource['collect']>[3]): void {
    for (const p of this.pieces)
      if (Math.hypot(p.x - cx, p.z - cz) < FURN_DRAW_M + margin + p.half) add(p.mesh, 0, 0, 0, 0);
  }
}

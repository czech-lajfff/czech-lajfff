import * as THREE from 'three';
import type { AreaRec, BuildingRec, TileData } from '../data/types';

export const LANGWEIL_MODEL = {
  bounds: { minX: -560, maxX: 350, minZ: -260, maxZ: 260 },
  scale: 0.0029,
  heightScale: 0.006,
  maxBuildings: 800,
} as const;

export interface LangweilModelStats {
  buildings: number;
  roads: number;
  waterBodies: number;
  triangles: number;
}

export interface LangweilModel {
  geometry: THREE.BufferGeometry;
  stats: LangweilModelStats;
}

const FACADE_PALETTE = ['#d7c5a8', '#e3d3b7', '#c8b59a', '#d2c2aa', '#bca88c', '#ead9bc'];
const ROOF_PALETTE = ['#9d6750', '#ad7659', '#827e78', '#b1845f', '#8f6557'];

function polygonArea(p: ArrayLike<number>): number {
  let twice = 0;
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length;
    twice += p[i] * p[j + 1] - p[j] * p[i + 1];
  }
  return twice * 0.5;
}

function polygonCenter(p: ArrayLike<number>): [number, number] {
  const area = polygonArea(p);
  if (Math.abs(area) < 1e-4) {
    let x = 0, z = 0;
    for (let i = 0; i < p.length; i += 2) { x += p[i]; z += p[i + 1]; }
    const n = Math.max(1, p.length / 2);
    return [x / n, z / n];
  }
  let x = 0, z = 0;
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length;
    const cross = p[i] * p[j + 1] - p[j] * p[i + 1];
    x += (p[i] + p[j]) * cross;
    z += (p[i + 1] + p[j + 1]) * cross;
  }
  return [x / (6 * area), z / (6 * area)];
}

function simplifyRing(p: ArrayLike<number>, maxPoints = 12): [number, number][] {
  const points: [number, number][] = [];
  for (let i = 0; i < p.length; i += 2) {
    const point: [number, number] = [p[i], p[i + 1]];
    const prev = points[points.length - 1];
    if (!prev || Math.hypot(point[0] - prev[0], point[1] - prev[1]) > 0.8) points.push(point);
  }
  if (points.length > 2 && Math.hypot(points[0][0] - points[points.length - 1][0], points[0][1] - points[points.length - 1][1]) < 0.8) points.pop();
  if (points.length <= maxPoints) return points;
  const out: [number, number][] = [];
  const stride = points.length / maxPoints;
  for (let i = 0; i < maxPoints; i++) out.push(points[Math.floor(i * stride)]);
  return out;
}

function withinBounds(x: number, z: number): boolean {
  const b = LANGWEIL_MODEL.bounds;
  return x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;
}

/** Deduplicates tile-overlap records and keeps the historic core within the display case. */
export function selectLangweilBuildings(tiles: readonly TileData[]): BuildingRec[] {
  const seen = new Set<number>();
  const selected: { building: BuildingRec; distance: number }[] = [];
  for (const tile of tiles) for (const building of tile.buildings) {
    if (seen.has(building.id)) continue;
    seen.add(building.id);
    if (building.p.length < 6 || Math.abs(polygonArea(building.p)) < 12 || !Number.isFinite(building.h)) continue;
    const [x, z] = polygonCenter(building.p);
    if (!withinBounds(x, z)) continue;
    selected.push({ building, distance: Math.hypot(x, z) });
  }
  selected.sort((a, b) => a.distance - b.distance || a.building.id - b.building.id);
  return selected.slice(0, LANGWEIL_MODEL.maxBuildings).map(({ building }) => building);
}

function clippedRing(p: ArrayLike<number>): [number, number][] {
  let points: [number, number][] = [];
  for (let i = 0; i < p.length; i += 2) points.push([p[i], p[i + 1]]);
  const bounds = LANGWEIL_MODEL.bounds;
  const edges: ((point: [number, number]) => boolean)[] = [
    point => point[0] >= bounds.minX,
    point => point[0] <= bounds.maxX,
    point => point[1] >= bounds.minZ,
    point => point[1] <= bounds.maxZ,
  ];
  const intersections: ((a: [number, number], b: [number, number]) => [number, number])[] = [
    (a, b) => { const t = (bounds.minX - a[0]) / (b[0] - a[0]); return [bounds.minX, a[1] + (b[1] - a[1]) * t]; },
    (a, b) => { const t = (bounds.maxX - a[0]) / (b[0] - a[0]); return [bounds.maxX, a[1] + (b[1] - a[1]) * t]; },
    (a, b) => { const t = (bounds.minZ - a[1]) / (b[1] - a[1]); return [a[0] + (b[0] - a[0]) * t, bounds.minZ]; },
    (a, b) => { const t = (bounds.maxZ - a[1]) / (b[1] - a[1]); return [a[0] + (b[0] - a[0]) * t, bounds.maxZ]; },
  ];
  for (let edge = 0; edge < edges.length; edge++) {
    if (!points.length) break;
    const next: [number, number][] = [];
    let previous = points[points.length - 1];
    for (const current of points) {
      const currentInside = edges[edge](current), previousInside = edges[edge](previous);
      if (currentInside !== previousInside) next.push(intersections[edge](previous, current));
      if (currentInside) next.push(current);
      previous = current;
    }
    points = next;
  }
  return simplifyRing(points.flat(), 64);
}

function getColor(hex: string | undefined, fallback: string): THREE.Color {
  return hex && /^#[\da-f]{6}$/i.test(hex) ? new THREE.Color(hex) : new THREE.Color(fallback);
}

/** Builds one coarse, vertex-coloured mesh from the game's OSM-derived tile and base data. */
export function buildLangweilModel(tiles: readonly TileData[], water: readonly AreaRec[], baseY: number): LangweilModel {
  const positions: number[] = [];
  const colors: number[] = [];
  let triangles = 0, waterBodies = 0, roads = 0;
  const scale = LANGWEIL_MODEL.scale;
  const centerX = (LANGWEIL_MODEL.bounds.minX + LANGWEIL_MODEL.bounds.maxX) / 2;

  const vertex = (x: number, y: number, z: number, color: THREE.Color): void => {
    positions.push(x, y, z);
    colors.push(color.r, color.g, color.b);
  };
  const triangle = (a: [number, number, number], b: [number, number, number], c: [number, number, number], color: THREE.Color): void => {
    vertex(...a, color); vertex(...b, color); vertex(...c, color); triangles++;
  };
  const quad = (a: [number, number, number], b: [number, number, number], c: [number, number, number], d: [number, number, number], color: THREE.Color): void => {
    triangle(a, b, c, color); triangle(a, c, d, color);
  };

  for (const area of water) {
    if (area.k !== 'water' || area.p.length < 6) continue;
    const points = clippedRing(area.p);
    if (points.length < 3 || Math.abs(polygonArea(points.flat())) < 8) continue;
    try {
      const ring = points.map(([x, z]) => new THREE.Vector2((x - centerX) * scale, z * scale));
      const faces = THREE.ShapeUtils.triangulateShape(ring, []);
      const color = new THREE.Color('#84a8ad');
      for (const [a, b, c] of faces) {
        triangle([ring[a].x, baseY + 0.009, ring[a].y], [ring[b].x, baseY + 0.009, ring[b].y], [ring[c].x, baseY + 0.009, ring[c].y], color);
      }
      if (faces.length) waterBodies++;
    } catch { /* malformed or self-intersecting source rings are skipped */ }
  }

  for (const tile of tiles) for (const road of tile.roads) {
    const width = Math.max(2, Math.min(road.w || 3, 16)) * scale;
    const color = new THREE.Color(road.t === 'pedestrian' || road.t === 'footway' ? '#b7aa91' : '#9a968d');
    for (let i = 0; i + 3 < road.p.length; i += 2) {
      const ax = road.p[i], az = road.p[i + 1], bx = road.p[i + 2], bz = road.p[i + 3];
      const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz);
      if (length < 0.5 || !withinBounds((ax + bx) / 2, (az + bz) / 2)) continue;
      const nx = -dz / length * width / 2, nz = dx / length * width / 2;
      const y = baseY + 0.013;
      quad([(ax + nx - centerX) * scale, y, (az + nz) * scale], [(bx + nx - centerX) * scale, y, (bz + nz) * scale],
        [(bx - nx - centerX) * scale, y, (bz - nz) * scale], [(ax - nx - centerX) * scale, y, (az - nz) * scale], color);
      roads++;
    }
  }

  const buildings = selectLangweilBuildings(tiles);
  for (const building of buildings) {
    const outline = clippedRing(building.p);
    if (outline.length < 3 || Math.abs(polygonArea(outline.flat())) < 10) continue;
    const ring = outline.map(([x, z]) => new THREE.Vector2((x - centerX) * scale, z * scale));
    let faces: number[][];
    try { faces = THREE.ShapeUtils.triangulateShape(ring, []); } catch { continue; }
    const facade = getColor(building.c, FACADE_PALETTE[Math.abs(building.id) % FACADE_PALETTE.length]).lerp(new THREE.Color('#e3d5bf'), 0.2);
    const roof = getColor(building.rc, ROOF_PALETTE[Math.abs(building.id) % ROOF_PALETTE.length]);
    const top = baseY + Math.max(0.02, Math.min(90, building.h) * LANGWEIL_MODEL.heightScale);
    const bottom = baseY + Math.max(0, Math.min(building.minH ?? 0, building.h - 1)) * LANGWEIL_MODEL.heightScale;
    for (let i = 0; i < ring.length; i++) {
      const j = (i + 1) % ring.length;
      const a = ring[i], b = ring[j];
      quad([a.x, bottom, a.y], [b.x, bottom, b.y], [b.x, top, b.y], [a.x, top, a.y], facade);
    }
    for (const [a, b, c] of faces) {
      triangle([ring[a].x, top, ring[a].y], [ring[b].x, top, ring[b].y], [ring[c].x, top, ring[c].y], roof);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const stats = { buildings: buildings.length, roads, waterBodies, triangles };
  geometry.userData.langweil = stats;
  return { geometry, stats };
}

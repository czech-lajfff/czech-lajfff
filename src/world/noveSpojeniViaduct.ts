/** Estakáda přes Masarykovo nádraží. Výškopis ji nezná a koleje ležely na zemi až 17 m pod skutečností.
 * Prostá deska, hranaté sloupy a plné náspy na koncích (docs/visuals/nove-spojeni.md). */
import * as THREE from 'three';
import data from '../data/noveSpojeni.json';
import heights from '../data/noveSpojeniHeights.json';
import type { MasonryWall } from './negrelliViaduct';

type Ground = { heightAt(x: number, z: number): number; waterLevelAsl: number };
type V = [number, number, number];

export const noveSpojeniRails = new Set<number>([...data.bridges, ...data.tracks.map((t) => t[0] as number)]);
export const noveSpojeniTracks = (data.tracks as [number, number[]][]).map(([id, p]) => ({ id, p }));
/** Mostní cesta, podle které se pozná skutečný svět (testy mají vlastní malé). */
export const NOVE_SPOJENI_ANCHOR = data.bridges[0];
/** Tloušťka desky je odhad; pásy kolejí jsou tenčí, aby se schovaly uvnitř. */
export const NOVE_SPOJENI_DEPTH = 1.9, NOVE_SPOJENI_TRACK_DEPTH = 1.2;
export const NOVE_SPOJENI_HALF_WIDTH = 2;
const BEAM_DEPTH = 1;
/** Kde je od země ke spodku desky méně, je pod ní plný násep: kamera by se jinak ocitla uvnitř desky. */
const HEADROOM = 2.2;
/** Betonový okraj desky; mezi okraji leží štěrk jako na Seifertově. */
const EDGE = 0.8;

const AREAS = [data.deck, data.sw, data.ne].flatMap((rows) => rows.slice(1).map((r, i) => {
  const [ax, az, bx, bz] = rows[i], [cx, cz, dx, dz] = r;
  return [ax, az, bx, bz, dx, dz, cx, cz];
}));
/** Půdorys desky a obou náspů: koleje tu kreslí jen dlaždice, a to ve výšce desky. */
export function noveSpojeniArea(x: number, z: number): boolean {
  return AREAS.some((q) => {
    let inside = false;
    for (let i = 0, j = 6; i < 8; j = i, i += 2) {
      if ((q[i + 1] > z) !== (q[j + 1] > z) && x < q[i] + (q[j] - q[i]) * (z - q[i + 1]) / (q[j + 1] - q[i + 1])) inside = !inside;
    }
    return inside;
  });
}

export const noveSpojeniLevel = (terrain: Ground) => heights.level - terrain.waterLevelAsl;

export function noveSpojeniProfile(p: ArrayLike<number>, out: number[], terrain: Ground) {
  const level = noveSpojeniLevel(terrain);
  for (let i = 0; i < out.length; i++) out[i] = Math.max(terrain.heightAt(p[2 * i], p[2 * i + 1]) + 0.02, level);
}

/** Nízká místa pod deskou: obrys, po kterém vede čelo zdiva ([ax, az, bx, bz]), a mnohoúhelníky [x, z, …], které vyplní.
 * Okraj vede po vrstevnici terénu (interpolací na stranách buněk mřížky), takže čelo není zubaté. */
export function noveSpojeniLow(terrain: Ground): { edges: number[][]; cells: number[][] } {
  const under = noveSpojeniLevel(terrain) - NOVE_SPOJENI_DEPTH;
  /** Dílů napříč; stejný počet v každém poli, ať sousední pole sdílí uzly. */
  const across = 12;
  const nodes: [number, number][][] = [];
  data.deck.slice(1).forEach((row, i) => {
    const prev = data.deck[i], sides = [[prev[0], prev[1], prev[2], prev[3]], [row[0], row[1], row[2], row[3]]];
    const along = Math.max(1, Math.ceil(Math.max(Math.hypot(row[0] - prev[0], row[1] - prev[1]), Math.hypot(row[2] - prev[2], row[3] - prev[3])) / 2));
    for (let j = i ? 1 : 0; j <= along; j++) {
      const t = j / along;
      const [ax, az, bx, bz] = sides[0].map((v, k) => v + (sides[1][k] - v) * t);
      nodes.push(Array.from({ length: across + 1 }, (_, k) => [ax + (bx - ax) * k / across, az + (bz - az) * k / across]));
    }
  });
  /** Kladné, kde je pod deskou místa méně než HEADROOM. */
  const depth = ([x, z]: [number, number]) => terrain.heightAt(x, z) - (under - HEADROOM);
  const cells: number[][] = [];
  const sides = new Map<string, { edge: number[]; uses: number }>();
  nodes.slice(1).forEach((line, i) => {
    for (let k = 0; k < across; k++) {
      const corners = [nodes[i][k], nodes[i][k + 1], line[k + 1], line[k]];
      const values = corners.map(depth);
      const shape: [number, number][] = [];
      corners.forEach((a, n) => {
        const b = corners[(n + 1) % 4], va = values[n], vb = values[(n + 1) % 4];
        if (va > 0) shape.push(a);
        if (va > 0 !== vb > 0) shape.push([a[0] + (b[0] - a[0]) * va / (va - vb), a[1] + (b[1] - a[1]) * va / (va - vb)]);
      });
      if (shape.length < 3) continue;
      cells.push(shape.flat());
      shape.forEach((a, n) => {
        const b = shape[(n + 1) % shape.length];
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) <= 0.01) return;
        const key = [a, b].map((v) => `${v[0].toFixed(2)},${v[1].toFixed(2)}`).sort().join();
        const side = sides.get(key);
        if (side) side.uses++; else sides.set(key, { edge: [...a, ...b], uses: 1 });
      });
    }
  });
  // Obrys tvoří strany, které patří jen jednomu dílu. Kde země sahá vysoko do desky, chodí se po ní nahoře.
  const edges = [...sides.values()].filter(({ edge, uses }) => uses === 1
    && Math.min(terrain.heightAt(edge[0], edge[1]), terrain.heightAt(edge[2], edge[3])) < under + 1.65).map(({ edge }) => edge);
  return { edges, cells };
}

/** Pochozí vršek desky nad náspem: ze svahu se na desku vyjde, ne pod ni. */
export function noveSpojeniFloors(terrain: Ground, low = noveSpojeniLow(terrain)) {
  const level = noveSpojeniLevel(terrain);
  return low.cells.map((p) => {
    const xs = p.filter((_, i) => i % 2 === 0), zs = p.filter((_, i) => i % 2 === 1);
    return {
      ax: Math.min(...xs), az: Math.min(...zs), bx: Math.max(...xs), bz: Math.max(...zs),
      floorAt(x: number, z: number): number | null {
        let inside = false;
        for (let i = 0, j = xs.length - 1; i < xs.length; j = i++) {
          if ((zs[i] > z) !== (zs[j] > z) && x < (xs[j] - xs[i]) * (z - zs[i]) / (zs[j] - zs[i]) + xs[i]) inside = !inside;
        }
        return inside && level > terrain.heightAt(x, z) + 0.02 ? level : null;
      },
    };
  });
}

export function noveSpojeniMasonry(terrain: Ground, walls: MasonryWall[], solids: { p: number[]; bottom: number; top: number }[] = [],
  low = noveSpojeniLow(terrain)) {
  const position: number[] = [], bed: number[] = [];
  /** Čtyřúhelník obrácený od bodu `from`. */
  const quad = (a: V, b: V, c: V, d: V, from: V, into = position) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const flip = normal[0] * (a[0] - from[0]) + normal[1] * (a[1] - from[1]) + normal[2] * (a[2] - from[2]) < 0;
    for (const p of flip ? [a, d, c, a, c, b] : [a, b, c, a, c, d]) into.push(...p);
  };
  const top = noveSpojeniLevel(terrain) - 0.06;
  /** Dílů jemného lože napříč: stejný počet na všech řezech, ať na sebe pole navazují. */
  const BED_CROSS = 24;
  const slab = (rows: number[][], solid: boolean) => {
    for (let i = 1; i < rows.length; i++) {
      const [ax, az, bx, bz] = rows[i - 1], [cx, cz, dx, dz] = rows[i];
      const mid = (ax + bx + cx + dx) / 4, midZ = (az + bz + cz + dz) / 4;
      // Vršek náspu je rovný: kopírovat po rozích vyšší terén by plochu naklonilo skrz kolejiště na zemi.
      const at = (x: number, z: number): V => [x, solid ? top : Math.max(top, terrain.heightAt(x, z) + 0.02), z];
      const bottom = (x: number, z: number): V => [x, solid ? Math.min(top, terrain.heightAt(x, z)) - 0.35 : top - NOVE_SPOJENI_DEPTH, z];
      const centre: V = [mid, top - 0.5, midZ];
      // Kde už terén sahá po niveletu, násep není potřeba a nic se s ním nekryje.
      if (solid && [[ax, az], [bx, bz], [cx, cz], [dx, dz]].every(([x, z]) => terrain.heightAt(x, z) > top - 0.05)) continue;
      const inset = (px: number, pz: number, qx: number, qz: number) => {
        const k = EDGE / Math.hypot(qx - px, qz - pz);
        return at(px + (qx - px) * k, pz + (qz - pz) * k);
      };
      // Kde terén dosahuje nivelety, velké pole by jím prostupovalo (zubaté světlé skvrny mezi kolejemi): lože ho tam sleduje.
      // Výška bodu závisí jen na jeho místě a řez na svých koncích, takže sousední pole a boční pásy sdílí tytéž vrcholy.
      const near = ([x, , z]: V) => { const ground = terrain.heightAt(x, z); return ground > top - 0.04 && ground < top + 0.5; };
      const lift = (p: V): V => near(p) ? [p[0], terrain.heightAt(p[0], p[2]) + 0.04, p[2]] : p;
      const section = (n: V, s: V) => Array.from({ length: BED_CROSS + 1 }, (_, k) =>
        lift(at(n[0] + (s[0] - n[0]) * k / BED_CROSS, n[2] + (s[2] - n[2]) * k / BED_CROSS)));
      const ends = [[ax, az, bx, bz], [cx, cz, dx, dz]].map(([px, pz, qx, qz]) => [inset(px, pz, qx, qz), inset(qx, qz, px, pz)]);
      const [first, last] = ends.map(([n, s]) => section(n, s));
      const along = Math.ceil(Math.hypot(ends[1][0][0] - ends[0][0][0], ends[1][0][2] - ends[0][0][2]) / 1.5);
      const grid = Array.from({ length: along + 1 }, (_, j) => j === 0 ? first : j === along ? last : first.map((p, k) => {
        const q = last[k], t = j / along;
        return lift(at(p[0] + (q[0] - p[0]) * t, p[2] + (q[2] - p[2]) * t));
      }));
      // hrubé pole stačí, kde se terén nivelety nikde nedotýká
      const fine = grid.some((row) => row.some(near));
      const field = fine ? grid : [[first[0], first[BED_CROSS]], [last[0], last[BED_CROSS]]];
      for (const [k, px, pz, qx, qz] of [[0, ax, az, cx, cz], [field[0].length - 1, bx, bz, dx, dz]]) {
        const outer = (j: number) => { const t = j / (field.length - 1); const p = at(px, pz), q = at(qx, qz); return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t] as V; };
        for (let j = 0; j + 1 < field.length; j++) quad(outer(j), field[j][k], field[j + 1][k], outer(j + 1), centre);
      }
      for (let j = 0; j + 1 < field.length; j++) for (let k = 0; k + 1 < field[j].length; k++) quad(field[j][k], field[j][k + 1], field[j + 1][k + 1], field[j + 1][k], centre, bed);
      if (!solid) quad(bottom(ax, az), bottom(bx, bz), bottom(dx, dz), bottom(cx, cz), centre);
      for (const [px, pz, qx, qz] of [[ax, az, cx, cz], [bx, bz, dx, dz]]) {
        const a = at(px, pz), b = at(qx, qz), c = bottom(qx, qz), d = bottom(px, pz);
        if (a[1] - d[1] < 0.5 && b[1] - c[1] < 0.5) continue;
        quad(a, b, c, d, centre);
        // Nízký lem u konce náspu nezastaví chodce.
        if (solid && (a[1] - terrain.heightAt(px, pz) + b[1] - terrain.heightAt(qx, qz)) / 2 > 1) {
          walls.push({ ax: px, az: pz, bx: qx, bz: qz, base: Math.min(c[1], d[1]), top: Math.max(a[1], b[1]) });
        }
      }
    }
  };
  slab(data.deck, false);
  slab(data.sw, true);
  slab(data.ne, true);
  // Čela náspů proti otevřeným polím: jihozápadní a severovýchodní.
  for (const [row, outward] of [[data.deck[0], data.deck[1]], [data.deck.at(-1)!, data.deck.at(-2)!]]) {
    const [ax, az, bx, bz] = row;
    const ground = Math.min(terrain.heightAt(ax, az), terrain.heightAt(bx, bz), terrain.heightAt((ax + bx) / 2, (az + bz) / 2)) - 0.35;
    if (top - ground < 0.8) continue;
    // bod za čelem na straně náspu; normála od něj míří do pole desky
    const from: V = [ax + bx - (outward[0] + outward[2]) / 2, top, az + bz - (outward[1] + outward[3]) / 2];
    quad([ax, ground, az], [bx, ground, bz], [bx, top, bz], [ax, top, az], from);
    walls.push({ ax, az, bx, bz, base: ground, top });
  }
  const under = top - NOVE_SPOJENI_DEPTH;
  // Hmota náspu: kdo by v ní byl (starší uložená hra), toho načtení i hledání volného místa dostane ven.
  for (const p of low.cells) solids.push({ p, bottom: Math.min(...p.filter((_, i) => i % 2 === 0).map((x, i) => terrain.heightAt(x, p[2 * i + 1]))) - 0.35, top: under + 1.4 });
  for (const [ax, az, bx, bz] of low.edges) {
    const ga = terrain.heightAt(ax, az) - 0.35, gb = terrain.heightAt(bx, bz) - 0.35;
    // Bod o kousek vedle hrany jen určuje, že se čelo kreslí z obou stran.
    const nx = (bz - az) * 0.01, nz = (ax - bx) * 0.01;
    const base = Math.min(ga, gb);
    if (base < under - 0.65) for (const side of [1, -1]) quad([ax, ga, az], [bx, gb, bz], [bx, under, bz], [ax, under, az], [(ax + bx) / 2 + nx * side, under - 1, (az + bz) / 2 + nz * side]);
    // Ze svahu se nedá vejít pod desku ani tam, kde už čelo není vidět; kdo jde po desce, je nad zdí.
    walls.push({ ax, az, bx, bz, base, top: under + NOVE_SPOJENI_DEPTH - 0.05 });
  }
  /** Hranol s obdélníkovým půdorysem (rohy dokola). */
  const prism = (corners: [number, number][], base: number, roof: number, solid: boolean) => {
    const cx = corners.reduce((s, c) => s + c[0], 0) / 4, cz = corners.reduce((s, c) => s + c[1], 0) / 4;
    const centre: V = [cx, (base + roof) / 2, cz];
    for (let i = 0; i < 4; i++) {
      const [ax, az] = corners[i], [bx, bz] = corners[(i + 1) % 4];
      quad([ax, base, az], [bx, base, bz], [bx, roof, bz], [ax, roof, az], centre);
      if (solid) walls.push({ ax, az, bx, bz, base, top: roof });
    }
    if (!solid) {
      const c = corners.map(([x, z]): V => [x, base, z]);
      quad(c[0], c[1], c[2], c[3], centre);
    }
  };
  const box = (x: number, z: number, ux: number, uz: number, along: number, across: number): [number, number][] =>
    ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([i, j]) => [x + ux * i * along / 2 - uz * j * across / 2, z + uz * i * along / 2 + ux * j * across / 2]);
  for (const [ux, uz, ax, az, bx, bz, ...columns] of data.piers) {
    // Kde sloupy nepodepírají obě poloviny desky, nese ji příčník.
    const width = Math.hypot(ax - bx, az - bz);
    const offsets = Array.from({ length: columns.length / 2 }, (_, i) => Math.hypot(columns[2 * i] - ax, columns[2 * i + 1] - az) / width);
    const beam = !(offsets.some((o) => o < 0.35) && offsets.some((o) => o > 0.65));
    const head = beam ? under - BEAM_DEPTH : under;
    for (let i = 0; i < columns.length; i += 2) {
      const x = columns[i], z = columns[i + 1], ground = terrain.heightAt(x, z) - 0.35;
      if (head - ground > 0.5) prism(box(x, z, ux, uz, 2, 2.5), ground, head, true);
    }
    if (beam) prism(box((ax + bx) / 2, (az + bz) / 2, ux, uz, 2, width - 2), head, under, false);
  }
  const geometry = (points: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    g.setIndex(Array.from({ length: points.length / 3 }, (_, i) => i));
    g.computeVertexNormals();
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(points.length / 3 * 2), 2));
    return g;
  };
  return { body: geometry(position), bed: geometry(bed), triangles: (position.length + bed.length) / 9 };
}

/** Zářez před Vítkovskými tunely: desetimetrová mřížka tam vytáhla svah až k patě estakády a vlak by po něm
 * vyskočil o 6 m. Uzly u kolejí klesnou na niveletu (ČÚZK DMR 5G tam má 25,1–25,8 m), jen za běhu. */
export function fitNoveSpojeniPortal(t: { x0: number; z0: number; cell: number; nx: number; nz: number; heights: Float32Array; waterLevelAsl: number }) {
  if (t.cell !== 10) return;
  // 12 cm pod niveletou, ať štěrk náspu leží nad terénem a neprolíná se s ním.
  const level = heights.level - t.waterLevelAsl - 0.12;
  for (let row = Math.max(0, Math.ceil((-130 - t.z0) / 10)); row < t.nz && t.z0 + row * 10 <= -80; row++) {
    for (let col = Math.max(0, Math.ceil((1725 - t.x0) / 10)); col < t.nx && t.x0 + col * 10 <= 1780; col++) {
      const x = t.x0 + col * 10, z = t.z0 + row * 10;
      // Plně mezi z −120 a −90 (čtyři koleje), do stran 10 m svah zářezu.
      const w = Math.max(0, Math.min(1, 1 - Math.max(-120 - z, z + 90, 0) / 10)) * Math.max(0, Math.min(1, (1785 - x) / 10));
      const i = row * t.nx + col;
      t.heights[i] += (Math.min(t.heights[i], level) - t.heights[i]) * w;
    }
  }
}

import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Bridges, railBar } from '../../src/world/Bridges';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { nearestOnDeck, type StairRun } from '../../src/world/charlesLayout';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { preparedTest } from '../lib/preparedTest';
import { areaOf, worldNear } from '../lib/worldNear';

function loadTerrain() {
  const read = (file: string) => readFileSync('public/data/' + file);
  const world = decodeBase(read('world/base.bin'));
  const grid = decodeTerrain(read('terrain.bin'));
  fitStartTerrain(grid, world);
  levelStreetGround(grid);
  const terrain = new Terrain(grid, world.bbox, new RiverMask(world.water, readRiver(), world.bbox), 1);
  return { world, terrain };
}

function charlesNear(world: ReturnType<typeof decodeBase>) {
  const pts = world.bridges.filter((bridge) => bridge.name === 'Karlův most').flatMap((bridge) => [...bridge.p]);
  return worldNear(world, areaOf(pts));
}

function frame(run: StairRun, deck: { pts: ArrayLike<number>; heights: number[]; hw: number }) {
  const dx = run.bx - run.ax, dz = run.bz - run.az, len = Math.hypot(dx, dz) || 1;
  const ux = dx / len, uz = dz / len;
  const mx = (run.ax + run.bx) / 2, mz = (run.az + run.bz) / 2;
  let nx = -uz, nz = ux;
  const hit = nearestOnDeck([deck], mx, mz);
  if (hit && nx * (mx - hit.px) + nz * (mz - hit.pz) < 0) { nx = -nx; nz = -nz; }
  return { ux, uz, nx, nz, len, mx, mz };
}

function lineDist(lines: Bridges['kampaRailLines'], x: number, z: number) {
  return Math.min(...lines.map((line) => {
    const dx = line.bx - line.ax, dz = line.bz - line.az, l2 = dx * dx + dz * dz || 1;
    let t = ((x - line.ax) * dx + (z - line.az) * dz) / l2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return Math.hypot(x - line.ax - dx * t, z - line.az - dz * t);
  }));
}

function nearLine(lines: Bridges['kampaRailLines'], x: number, z: number, tol: number) {
  return lineDist(lines, x, z) <= tol;
}

function heightOnLines(lines: Bridges['kampaRailLines'], x: number, z: number) {
  let best = Infinity, y = NaN;
  for (const line of lines) {
    const dx = line.bx - line.ax, dz = line.bz - line.az, l2 = dx * dx + dz * dz || 1;
    let t = ((x - line.ax) * dx + (z - line.az) * dz) / l2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d = Math.hypot(x - line.ax - dx * t, z - line.az - dz * t);
    if (d < best) { best = d; y = line.ha + (line.hb - line.ha) * t; }
  }
  return { d: best, y };
}

// Terén s korytem se na pomalém runneru připravuje přes pět sekund, proto patří k načtení souboru.
const { world, terrain } = loadTerrain();

preparedTest('Zábradlí schodů na Kampu leží na fotografovaných čarách a vejde se do rozpočtu', 1, function* () {
  const bridges = new Bridges(charlesNear(world), terrain);
  yield;
  const runs = bridges.kampaStairs;
  expect(runs).toHaveLength(7);
  const charles = bridges.named.find((line) => line.name === 'Karlův most');
  expect(charles).toBeTruthy();
  const deck = { pts: charles!.pts, heights: charles!.heights, hw: charles!.hw };
  const lines = bridges.kampaRailLines;
  expect(lines.length).toBeGreaterThanOrEqual(8);

  expect(bridges.kampaRailTriangles.close).toBeGreaterThan(0);
  expect(bridges.kampaRailTriangles.close).toBeLessThanOrEqual(3000);
  expect(bridges.kampaRailTriangles.far).toBeGreaterThan(0);
  expect(bridges.kampaRailTriangles.far).toBeLessThan(300);

  const foot = runs[0];
  for (const i of [0, 3]) {
    const r = runs[i], f = frame(r, deck);
    expect(nearLine(lines, f.mx + f.nx * r.hw, f.mz + f.nz * r.hw, 0.08), `dolní rameno ${i} ke Kampě`).toBe(true);
  }
  for (const i of [2, 5]) {
    const r = runs[i], f = frame(r, deck);
    expect(nearLine(lines, f.mx + f.nx * r.hw, f.mz + f.nz * r.hw, 0.08), `horní rameno ${i} ke Kampě`).toBe(true);
    expect(nearLine(lines, f.mx - f.nx * r.hw, f.mz - f.nz * r.hw, 0.08), `horní rameno ${i} k mostu`).toBe(false);
  }
  for (const i of [1, 4]) {
    const r = runs[i], f = frame(r, deck);
    const side = -f.uz * (f.mx - foot.ax) + f.ux * (f.mz - foot.az) >= 0 ? 1 : -1;
    const px = -f.uz * side * r.hw, pz = f.ux * side * r.hw;
    expect(nearLine(lines, f.mx + px, f.mz + pz, 0.08), `podesta ${i} od paty`).toBe(true);
  }
  for (const i of [2, 5]) {
    const r = runs[i], f = frame(r, deck);
    expect(lineDist(lines, r.ax - f.nx * r.hw, r.az - f.nz * r.hw), `roh podesty ${i} k mostu`).toBeGreaterThan(1);
  }
  const pad = runs[6], f = frame(pad, deck);
  for (const side of [-1, 1]) {
    expect(nearLine(lines, f.mx + f.nx * pad.hw * side, f.mz + f.nz * pad.hw * side, 0.08), `nástup ${side}`).toBe(true);
  }
  const posts = bridges.kampaRailPosts;
  const onPad = posts.filter((post) => [-1, 1].some((side) => {
    const ax = pad.ax + f.nx * pad.hw * side, az = pad.az + f.nz * pad.hw * side;
    const bx = pad.bx + f.nx * pad.hw * side, bz = pad.bz + f.nz * pad.hw * side;
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    let t = ((post.x - ax) * dx + (post.z - az) * dz) / l2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return Math.hypot(post.x - ax - dx * t, post.z - az - dz * t) <= 0.45;
  }));
  expect(onPad, 'sloupky na nástupu').toHaveLength(4);
  for (let i = 0; i < posts.length; i++) for (let j = i + 1; j < posts.length; j++) {
    expect(Math.hypot(posts[i].x - posts[j].x, posts[i].z - posts[j].z), `sloupky ${i} a ${j}`).toBeGreaterThanOrEqual(0.6);
  }
  const overlap = (a: typeof lines[0], b: typeof lines[0]) => {
    const ax = a.bx - a.ax, az = a.bz - a.az, bx = b.bx - b.ax, bz = b.bz - b.az;
    const al = Math.hypot(ax, az) || 1, bl = Math.hypot(bx, bz) || 1;
    if (Math.abs((ax * bz - az * bx) / (al * bl)) > 0.08) return 0;
    const dist = (x: number, z: number) => {
      let t = ((x - a.ax) * ax + (z - a.az) * az) / (al * al);
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      return Math.hypot(x - a.ax - ax * t, z - a.az - az * t);
    };
    if (dist(b.ax, b.az) > 0.06 && dist(b.bx, b.bz) > 0.06 && dist((b.ax + b.bx) / 2, (b.az + b.bz) / 2) > 0.06) return 0;
    const proj = (x: number, z: number) => ((x - a.ax) * ax + (z - a.az) * az) / al;
    const b0 = proj(b.ax, b.az), b1 = proj(b.bx, b.bz);
    return Math.max(0, Math.min(al, Math.max(b0, b1)) - Math.max(0, Math.min(b0, b1)));
  };
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
    expect(Math.max(overlap(lines[i], lines[j]), overlap(lines[j], lines[i])), `madla ${i} a ${j}`).toBeLessThanOrEqual(0.05);
  }

  for (const i of [0, 3]) {
    const r = runs[i], land = runs[i + 1], fr = frame(r, deck);
    const edge = fr.len - land.hw;
    const x = r.ax + fr.ux * edge + fr.nx * r.hw, z = r.az + fr.uz * edge + fr.nz * r.hw;
    const at = heightOnLines(lines, x, z);
    expect(at.d, `hrana podesty dolního ramene ${i}`).toBeLessThanOrEqual(0.08);
    expect(at.y, `výška madla na hraně podesty ${i}`).toBeCloseTo(r.hb, 5);
    const flat = heightOnLines(lines, r.ax + fr.ux * (fr.len + r.hw * 0.5) + fr.nx * r.hw, r.az + fr.uz * (fr.len + r.hw * 0.5) + fr.nz * r.hw);
    expect(flat.y, `vodorovné madlo za podestou ${i}`).toBeCloseTo(r.hb, 5);
  }
  for (const i of [2, 5]) {
    const r = runs[i], land = runs[6], fr = frame(r, deck);
    const edge = fr.len - land.hw;
    const at = heightOnLines(lines, r.ax + fr.ux * edge + fr.nx * r.hw, r.az + fr.uz * edge + fr.nz * r.hw);
    expect(at.d, `hrana nástupu horního ramene ${i}`).toBeLessThanOrEqual(0.08);
    expect(at.y, `výška madla na hraně nástupu ${i}`).toBeCloseTo(r.hb, 5);
    const flat = heightOnLines(lines, r.ax + fr.ux * (fr.len - land.hw * 0.5) + fr.nx * r.hw, r.az + fr.uz * (fr.len - land.hw * 0.5) + fr.nz * r.hw);
    expect(flat.y, `vodorovné madlo na nástupu ${i}`).toBeCloseTo(r.hb, 5);
  }
});

it('Pruty zábradlí Kampy mají vinutí shodné s normálami', () => {
  const g = railBar(0, 0.55, 0);
  const pos = g.getAttribute('position'), nor = g.getAttribute('normal'), idx = g.getIndex()!;
  for (let t = 0; t < idx.count; t += 3) {
    const ia = idx.getX(t), ib = idx.getX(t + 1), ic = idx.getX(t + 2);
    const ax = pos.getX(ia), ay = pos.getY(ia), az = pos.getZ(ia);
    const bx = pos.getX(ib) - ax, by = pos.getY(ib) - ay, bz = pos.getZ(ib) - az;
    const cx = pos.getX(ic) - ax, cy = pos.getY(ic) - ay, cz = pos.getZ(ic) - az;
    const nx = by * cz - bz * cy, ny = bz * cx - bx * cz, nz = bx * cy - by * cx;
    expect(nx * nor.getX(ia) + ny * nor.getY(ia) + nz * nor.getZ(ia), `trojúhelník ${t / 3}`).toBeGreaterThan(0);
  }
});

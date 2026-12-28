import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { expect } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { nearestOnDeck, type StairRun } from '../../src/world/charlesLayout';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { preparedTest } from '../lib/preparedTest';
import { areaOf, worldNear } from '../lib/worldNear';
import { readComponent } from '../../src/world/halfArray';

const WALL = new THREE.Color('#70665a'), PAVING = new THREE.Color('#a39b90'), TREAD = new THREE.Color('#6e655a');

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

function near(color: THREE.Color, r: number, g: number, b: number) {
  return Math.abs(color.r - r) < 0.004 && Math.abs(color.g - g) < 0.004 && Math.abs(color.b - b) < 0.004;
}

function hitFace(mesh: THREE.BatchedMesh, from: THREE.Vector3, dir: THREE.Vector3, far = 4) {
  return new THREE.Raycaster(from, dir.clone().normalize(), 0, far).intersectObject(mesh, false)[0];
}

function faceColor(mesh: THREE.BatchedMesh, hit: THREE.Intersection) {
  const color = mesh.geometry.getAttribute('color');
  const [r, g, b] = [0, 1, 2].map((k) => readComponent(color, hit.face!.a, k));
  return new THREE.Color(r, g, b);
}

function hitColor(mesh: THREE.BatchedMesh, from: THREE.Vector3, dir: THREE.Vector3) {
  const hit = hitFace(mesh, from, dir);
  expect(hit, `zásah z ${from.toArray().map((v) => v.toFixed(2))}`).toBeTruthy();
  return faceColor(mesh, hit);
}

// Terén s korytem se na pomalém runneru připravuje přes pět sekund, proto patří k načtení souboru.
const { world, terrain } = loadTerrain();

preparedTest('Zdi schodů na Kampu mají zdivo Karlova mostu a nástup čistě navazuje na dlažbu', 1, function* () {
  const bridges = new Bridges(charlesNear(world), terrain);
  yield;
  const runs = bridges.kampaStairs;
  expect(runs).toHaveLength(7);
  const body = bridges.charlesBody!;
  const deck = { pts: body.p, heights: body.heights, hw: body.hw };
  const mesh = bridges.group.getObjectByName('bridges') as THREE.BatchedMesh;
  bridges.updateVisibility(new THREE.Vector3(runs[6].ax, runs[6].ha + 2, runs[6].az));

  const source = readFileSync('src/world/Bridges.ts', 'utf8');
  expect(source).toContain('float along = dot(p.xz, normalize(vec2(-n.z, n.x))), px = max(fwidth(along), fwidth(p.y)), row = floor(p.y / 0.44);');
  expect(source).toContain('} else if (abs(nb.y) < 0.3 && bridgeKey(vColor.rgb, uCharles[0])) {');

  expect(bridges.kampaStairTriangles).toBeGreaterThan(1000);
  expect(bridges.kampaStairTriangles).toBeLessThanOrEqual(1236 + 200);

  for (const i of [0, 2, 3, 5]) {
    const run = runs[i], f = frame(run, deck);
    const y = (run.ha + run.hb) / 2 - 0.35;
    for (const side of [-1, 1]) {
      const from = new THREE.Vector3(f.mx + f.nx * (run.hw + 0.55) * side, y, f.mz + f.nz * (run.hw + 0.55) * side);
      const color = hitColor(mesh, from, new THREE.Vector3(-f.nx * side, 0, -f.nz * side));
      expect(near(color, WALL.r, WALL.g, WALL.b), `bok ramene ${i} strana ${side}`).toBe(true);
    }
    const tread = hitColor(mesh, new THREE.Vector3(f.mx, run.hb + 0.4, f.mz), new THREE.Vector3(0, -1, 0));
    expect(near(tread, TREAD.r, TREAD.g, TREAD.b), `nášlap ramene ${i}`).toBe(true);
  }

  const pad = runs[6], f = frame(pad, deck);
  const landing = hitColor(mesh, new THREE.Vector3(f.mx, pad.ha + 0.45, f.mz), new THREE.Vector3(0, -1, 0));
  expect(near(landing, PAVING.r, PAVING.g, PAVING.b), 'povrch nástupu').toBe(true);
  const side = hitColor(
    mesh,
    new THREE.Vector3(f.mx + f.nx * (pad.hw + 0.5), pad.ha - 0.4, f.mz + f.nz * (pad.hw + 0.5)),
    new THREE.Vector3(-f.nx, 0, -f.nz),
  );
  expect(near(side, WALL.r, WALL.g, WALL.b), 'bok nástupu').toBe(true);

  const inside = nearestOnDeck([deck], pad.bx, pad.bz)!;
  expect(inside.dist).toBeLessThan(deck.hw);
  const over = hitColor(mesh, new THREE.Vector3(pad.bx, pad.ha + 0.45, pad.bz), new THREE.Vector3(0, -1, 0));
  expect(near(over, PAVING.r, PAVING.g, PAVING.b), 'dlažba mostu u nástupu').toBe(true);

  bridges.showBody('charles', false);
  const upper = frame(runs[2], deck);
  const hidden = hitColor(
    mesh,
    new THREE.Vector3(upper.mx + upper.nx * (runs[2].hw + 0.55), (runs[2].ha + runs[2].hb) / 2 - 0.35, upper.mz + upper.nz * (runs[2].hw + 0.55)),
    new THREE.Vector3(-upper.nx, 0, -upper.nz),
  );
  expect(near(hidden, WALL.r, WALL.g, WALL.b), 'zdivo schodů zůstává i v Ultra').toBe(true);
  const landingLeft = hitColor(mesh, new THREE.Vector3(f.mx, pad.ha + 0.45, f.mz), new THREE.Vector3(0, -1, 0));
  expect(near(landingLeft, PAVING.r, PAVING.g, PAVING.b), 'nástup zůstává i po skrytí mostu').toBe(true);
  // Bez ořezu sahá kvádr nástupu asi 2,2 m do mostu, takže v pad.b by paprsek trefil jeho dlažbu.
  const atB = hitFace(mesh, new THREE.Vector3(pad.bx, pad.ha + 0.45, pad.bz), new THREE.Vector3(0, -1, 0));
  if (atB) expect(near(faceColor(mesh, atB), PAVING.r, PAVING.g, PAVING.b), 'paprsek v pad.b nesmí trefit dlažbu nástupu').toBe(false);
  bridges.showBody('charles', true);
});

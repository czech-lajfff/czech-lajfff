import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { AREA_COLORS } from '../../src/world/groundPaint';
import { anyGreenNear, greenCells, packGreenCells } from '../../src/world/greenCells';
import { Grass, GRASS_RINGS } from '../../src/world/ultra/grass';

afterEach(() => { vi.unstubAllGlobals(); });

/** Jednoduchý softwarový rasterizer ploch dlaždice do RGBA bufferu (`px × px`), bez závislosti na OffscreenCanvas. */
function rasterTileAreas(file: string, rect: { minX: number; minZ: number; maxX: number; maxZ: number }, px: number): Uint8Array {
  const tile = decodeTile(readFileSync(`public/data/world/${file}`));
  const rgba = new Uint8Array(px * px * 4);
  const w = rect.maxX - rect.minX, h = rect.maxZ - rect.minZ;
  const hex = (c: string): [number, number, number] => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
  // Neutrální dlažba jako pozadí.
  for (let i = 0; i < px * px; i++) { rgba[i * 4] = 175; rgba[i * 4 + 1] = 168; rgba[i * 4 + 2] = 156; rgba[i * 4 + 3] = 255; }
  const inPoly = (x: number, z: number, p: ArrayLike<number>) => {
    let inside = false;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1];
      if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) inside = !inside;
    }
    return inside;
  };
  for (const a of tile.areas) {
    const col = AREA_COLORS[a.k as keyof typeof AREA_COLORS];
    if (!col || !a.p?.length) continue;
    const [r, g, b] = hex(col);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < a.p.length; i += 2) {
      minX = Math.min(minX, a.p[i]); maxX = Math.max(maxX, a.p[i]);
      minZ = Math.min(minZ, a.p[i + 1]); maxZ = Math.max(maxZ, a.p[i + 1]);
    }
    const i0 = Math.max(0, Math.floor((minX - rect.minX) * px / w));
    const i1 = Math.min(px - 1, Math.floor((maxX - rect.minX) * px / w));
    const j0 = Math.max(0, Math.floor((minZ - rect.minZ) * px / h));
    const j1 = Math.min(px - 1, Math.floor((maxZ - rect.minZ) * px / h));
    for (let j = j0; j <= j1; j++) {
      const wz = rect.minZ + (j + 0.5) * h / px;
      for (let i = i0; i <= i1; i++) {
        const wx = rect.minX + (i + 0.5) * w / px;
        if (!inPoly(wx, wz, a.p)) continue;
        const o = (j * px + i) * 4;
        rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = 255;
      }
    }
  }
  return rgba;
}

function oldGreenMap(rgba: Uint8Array, srcPx: number): Uint8Array {
  const MAP = 128, step = srcPx / MAP, avg = new Uint8Array(MAP * MAP * 4);
  for (let y = 0; y < MAP; y++) for (let cx = 0; cx < MAP; cx++) {
    let rs = 0, gs = 0, bs = 0;
    for (let dy = 0; dy < step; dy++) for (let dx = 0; dx < step; dx++) {
      const o = ((y * step + dy) * srcPx + cx * step + dx) * 4;
      rs += rgba[o]; gs += rgba[o + 1]; bs += rgba[o + 2];
    }
    const o = (y * MAP + cx) * 4, n = step * step;
    avg[o] = Math.round(rs / n); avg[o + 1] = Math.round(gs / n); avg[o + 2] = Math.round(bs / n); avg[o + 3] = 255;
  }
  return greenCells(avg);
}

function oldNearFrom(green: Uint8Array, rect: { minX: number; minZ: number; maxX: number; maxZ: number }, x: number, z: number): boolean {
  const MAP = 128, k = MAP / (rect.maxX - rect.minX), r = GRASS_RINGS[GRASS_RINGS.length - 1].to + 1 / k;
  const at = (v: number, o: number) => Math.max(0, Math.min(MAP - 1, Math.floor((v - o) * k)));
  for (let j = at(z - r, rect.minZ); j <= at(z + r, rect.minZ); j++) {
    for (let i = at(x - r, rect.minX); i <= at(x + r, rect.minX); i++) {
      if (green[j * MAP + i]) return true;
    }
  }
  return false;
}

it('na skutečných datech Staroměstského náměstí a Letné 0,5m maska nikdy nevypne trávu, kde byla podle starého 128×128 skenu', () => {
  const cases = [
    { name: 'Staroměstské náměstí', file: 't_0_-1.bin', rect: { minX: -512, minZ: -512, maxX: 512, maxZ: 512 } },
    { name: 'Letná', file: 't_0_-2.bin', rect: { minX: -512, minZ: -1024, maxX: 512, maxZ: 0 } },
  ];
  for (const c of cases) {
    const px = 2048; // plných 0,5 m/px pro 1024×1024 m (shodné s workerem)
    const rgba = rasterTileAreas(c.file, c.rect, px);
    const oldGreen = oldGreenMap(rgba, px);
    const grid = packGreenCells(rgba, px, px);
    const rCheck = GRASS_RINGS[GRASS_RINGS.length - 1].to + 1; // 28 m = celý vnější pás trávy + 1 m okraj
    const rNew = GRASS_RINGS[GRASS_RINGS.length - 1].to + (c.rect.maxX - c.rect.minX) / grid.px;
    let oldTrue = 0, newTrue = 0, droppedInsideReach = 0, oldOnlyMargin = 0;
    for (let z = c.rect.minZ + 40; z < c.rect.maxZ - 40; z += 64) {
      for (let x = c.rect.minX + 40; x < c.rect.maxX - 40; x += 64) {
        const o = oldNearFrom(oldGreen, c.rect, x, z);
        const n = anyGreenNear(grid, c.rect, x, z, rNew);
        const realGreen = anyGreenNear(grid, c.rect, x, z, rCheck);
        if (o) oldTrue++;
        if (n) newTrue++;
        if (o && !n) {
          if (realGreen) droppedInsideReach++;
          else oldOnlyMargin++;
        }
      }
    }
    expect(newTrue, c.name).toBeGreaterThan(0);
    // Žádný skutečně zelený bod uvnitř dosahu trávy (27 m + 1 m okraj) nesmí vypadnout.
    expect(droppedInsideReach, `${c.name}: starý=${oldTrue}, nový=${newTrue}, jen 28–35m okraj=${oldOnlyMargin}`).toBe(0);
  }
});

it('šedá (120,120,120) vedle zelené (80,160,50) na posunutém rect a záloha bez masky fungují správně', async () => {
  const rect = { minX: 1000, minZ: -2000, maxX: 1064, maxZ: -1936 }; // 64×64 m posunutý rect, 128 px -> 0,5 m/px
  const px = 128;
  const rgba = new Uint8Array(px * px * 4);
  for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) {
    const o = (y * px + x) * 4;
    const isGreen = x >= 64; // hrana přesně na x = 1032 m
    rgba[o] = isGreen ? 80 : 120;
    rgba[o + 1] = isGreen ? 160 : 120;
    rgba[o + 2] = isGreen ? 50 : 120;
    rgba[o + 3] = 255;
  }
  const grid = packGreenCells(rgba, px, px);
  const r = GRASS_RINGS[GRASS_RINGS.length - 1].to + 0.5; // 27,5 m
  expect(anyGreenNear(grid, rect, 1003, -1968, r)).toBe(false); // 29 m od hrany 1032
  expect(anyGreenNear(grid, rect, 1006, -1968, r)).toBe(true);  // 26 m od hrany 1032
  expect(anyGreenNear(grid, rect, 1050, -1968, r)).toBe(true);

  // Záloha bez masky (původní cesta přes OffscreenCanvas 128×128) + přechod maska -> záloha -> maska.
  const getImageData = vi.fn(() => ({ data: rgba }));
  const drawImage = vi.fn();
  const fakeCanvas = vi.fn(function () { return { getContext: () => ({ drawImage, getImageData }) }; });
  vi.stubGlobal('OffscreenCanvas', fakeCanvas);
  const grass = new Grass(
    { uniforms: {}, shade: () => {}, at: [new THREE.Vector2(), new THREE.Vector2()] },
    () => 0,
    null,
  );
  await new Promise((ok) => setTimeout(ok, 0));
  const withMask = { bitmap: {} as ImageBitmap, rect, green: grid };
  const withoutMask = { bitmap: {} as ImageBitmap, rect };
  grass.update(new THREE.Vector3(1050, 2, -1968), withMask);
  expect(grass.group.visible).toBe(true);
  expect(fakeCanvas).not.toHaveBeenCalled();

  grass.update(new THREE.Vector3(1050, 2, -1968), withoutMask);
  expect(fakeCanvas).toHaveBeenCalledTimes(1);
  expect(drawImage).toHaveBeenCalledTimes(1);
  expect(getImageData).toHaveBeenCalledTimes(1);
  expect(grass.group.visible).toBe(true);

  grass.update(new THREE.Vector3(1002, 2, -1968), withMask);
  expect(grass.group.visible).toBe(false);
  expect(fakeCanvas).toHaveBeenCalledTimes(1);
  grass.dispose();
});

it('Grass.update s předpočítanou maskou nikdy nevytvoří OffscreenCanvas ani nevolá getImageData', async () => {
  const offscreen = vi.fn(function () { throw new Error('OffscreenCanvas nesmí být použit'); });
  vi.stubGlobal('OffscreenCanvas', offscreen);
  const grass = new Grass(
    { uniforms: {}, shade: () => {}, at: [new THREE.Vector2(), new THREE.Vector2()] },
    () => 0,
    null,
  );
  await new Promise((r) => setTimeout(r, 0));
  const rect = { minX: -512, minZ: -512, maxX: 512, maxZ: 512 };
  const rgba = new Uint8Array(4 * 4 * 4);
  // Levá polovina zelená (x < 0), pravá asfalt (x >= 0).
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    const o = (y * 4 + x) * 4;
    rgba[o] = x < 2 ? 60 : 120;
    rgba[o + 1] = x < 2 ? 140 : 120;
    rgba[o + 2] = x < 2 ? 50 : 120;
    rgba[o + 3] = 255;
  }
  const painted = { bitmap: {} as ImageBitmap, rect, green: packGreenCells(rgba, 4, 4) };
  grass.update(new THREE.Vector3(-256, 2, 0), painted);
  expect(grass.group.visible).toBe(true);
  grass.update(new THREE.Vector3(400, 2, 0), painted);
  expect(grass.group.visible).toBe(false);
  grass.update(new THREE.Vector3(-256, 2, 0), null);
  expect(grass.group.visible).toBe(false);
  expect(offscreen).not.toHaveBeenCalled();
  grass.dispose();
});

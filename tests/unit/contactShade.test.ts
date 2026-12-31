import { deepStrictEqual } from 'node:assert';
import { describe, expect, it } from 'vitest';
import { MeshStandardMaterial, ShaderLib, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { applyContactShade, CAR_GRID, ContactShade, WALL_ROW } from '../../src/vehicles/contactShade';
import { wallBits } from '../../src/world/weirWalls';

const sedan = { width: 1.8, length: 4.7 };

/** nahrání tabulek při vykreslení, jak ho dělá three.js */
function upload(s: ContactShade): void {
  for (const t of [s.uniforms.uCarGrid.value, s.uniforms.uCarPoses.value]) { t.clearUpdateRanges(); t.onUpdate?.(t); }
}

/** Čte tytéž dvě tabulky jako přijímač v shaderu, bez WebGL. */
function heights(s: ContactShade, x: number, z: number): number[] {
  const cells = s.uniforms.uCarGrid.value.image.data!, cars = s.uniforms.uCarPoses.value.image.data!;
  const u = Math.floor(x / 3) & 255, v = Math.floor(z / 3) & 255;
  const tile = (v >> 4) * 16 + (u >> 4), i = (tile * 256 + (v & 15) * 16 + (u & 15)) * 4;
  return Array.from(cells.slice(i, i + 4)).filter(Boolean).map(id => cars[id * 8 + 1]);
}

describe('kontaktní stíny vozidel', () => {
  it('uchová stání při pohybu provozu a odliší dvě úrovně vozovky', () => {
    const s = new ContactShade();
    s.beginMoving(true); s.add(-1, 15, -3, 0, sedan);
    s.beginParking(); s.add(-1, 3, -3, 0, sedan); s.endParking(); s.end(0.7);
    expect(heights(s, -1, -3)).toEqual([15, 3]);
    upload(s);
    s.beginMoving(true); s.add(52, 16, -3, 0, sedan); s.end(0.7);
    expect(heights(s, -1, -3)).toEqual([3]);
    expect(heights(s, 52, -3)).toEqual([16]);
    expect(s.uniforms.uCarGrid.value.updateRanges.length).toBeGreaterThan(0);
    s.beginMoving(true); s.beginParking(); s.endParking(); s.end(0.7);
    expect(heights(s, -1, -3)).toEqual([]);
    expect(s.uniforms.uCarShade.value).toBe(0);
  });

  it('při změně počtu vozidel nahraje jen zasažené řádky a mřížka odpovídá novému výpočtu', () => {
    const s = new ContactShade(), cars = [[0, 0], [30, 9], [100, -60], [-40, 200]];
    const frame = (c: ContactShade, n: number) => { c.beginMoving(true); for (const [x, z] of cars.slice(0, n)) c.add(x, 1, z, 0.3, sedan); c.end(0.5); };
    frame(s, 2);
    const { value: grid } = s.uniforms.uCarGrid, { value: poses } = s.uniforms.uCarPoses;
    for (const n of [4, 1, 3]) {
      upload(s);
      const before = (grid.image.data as Uint16Array).slice();
      frame(s, n);
      const fresh = new ContactShade(); frame(fresh, n);
      const after = grid.image.data as Uint16Array;
      deepStrictEqual(after, fresh.uniforms.uCarGrid.value.image.data);
      const rows = new Set(grid.updateRanges.map((r) => r.start / 1024));
      expect(rows.size).toBeGreaterThan(0);
      for (let i = 0; i < after.length; i++) if (after[i] !== before[i]) expect(rows.has(Math.floor(i / 1024))).toBe(true);
      expect(poses.updateRanges.every((r) => r.start < 2048 && r.count === 1024)).toBe(true);
    }
  });

  it('první nahrání a nahrání po obnově kontextu je úplné, řádky jdou až potom', () => {
    const s = new ContactShade(), tables = [s.uniforms.uCarGrid.value, s.uniforms.uCarPoses.value];
    const frame = (x: number) => { s.beginMoving(true); s.add(x, 1, 0, 0, sedan); s.end(0.5); };
    const ranges = () => tables.map((t) => t.updateRanges.length);
    // několik snímků před prvním vykreslením
    for (const x of [0, 30, 60]) { frame(x); expect(ranges()).toEqual([0, 0]); }
    upload(s); frame(90);
    expect(ranges().every((n) => n > 0)).toBe(true);
    // řádky čekající při ztrátě kontextu se zahodí, nahraje se vše
    s.reload(); expect(ranges()).toEqual([0, 0]);
    frame(120); expect(ranges()).toEqual([0, 0]);
    upload(s); frame(150);
    expect(ranges().every((n) => n > 0)).toBe(true);
  });

  it('po dlouhé době bez vykreslení nahraje tabulky celé, i když pak přibude další změna', () => {
    const s = new ContactShade(), { value: grid } = s.uniforms.uCarGrid, { value: poses } = s.uniforms.uCarPoses;
    const frame = (x: number) => { s.beginMoving(true); s.add(x, 1, 0, 0, sedan); s.end(0.5); };
    frame(0); upload(s);
    for (let i = 1; i < 120; i++) {
      const before = [grid.updateRanges.length, poses.updateRanges.length];
      frame(i * 3);
      expect(grid.updateRanges.length).toBeLessThanOrEqual(48);
      expect(poses.updateRanges.length).toBeLessThanOrEqual(48);
      if (i > 60) expect([before, [grid.updateRanges.length, poses.updateRanges.length]]).toEqual([[0, 0], [0, 0]]);
    }
    upload(s); frame(0);
    expect(grid.updateRanges.length).toBeGreaterThan(0);
    expect(poses.updateRanges.length).toBeGreaterThan(0);
  });

  it('při stejných polohách znovu neposílá textury a ze vzduchu stín vypne', () => {
    const s = new ContactShade();
    const frame = () => { s.beginMoving(true); s.add(18, 8, 24, 1, sedan); s.end(0.5); };
    frame();
    const versions = () => [s.uniforms.uCarGrid.value.version, s.uniforms.uCarPoses.value.version];
    const first = versions(); frame(); expect(versions()).toEqual(first);
    s.beginMoving(false); s.end(0.5);
    expect(s.uniforms.uCarShade.value).toBe(0);
    frame(); expect(s.uniforms.uCarShade.value).toBe(0.5);
  });

  it('připojená maska zdí leží za mřížkou, auta ji nepřepíšou a nahraje se celá', () => {
    const s = new ContactShade(), nx = 751, nz = 1052, data = Uint8Array.from({ length: nx * nz }, (_, k) => (k * 7919 % 13 < 4 ? 255 : 0));
    s.beginMoving(true); s.add(0, 1, 0, 0, sedan); s.end(0.5); upload(s);
    const { value: grid } = s.uniforms.uCarGrid; let freed = 0;
    grid.addEventListener('dispose', () => freed++);
    s.append(wallBits({ x0: 0, z0: 0, nx, nz, cell: 4, data }));
    expect(freed).toBe(1);
    expect(grid.updateRanges).toEqual([]);
    expect(heights(s, 0, 0)).toEqual([1]);
    upload(s);
    s.beginMoving(true); s.add(300, 2, 40, 0, sedan); s.add(-300, 3, 40, 0, sedan); s.end(0.5);
    s.beginParking(); s.add(9, 4, 9, 0, sedan); s.endParking(); s.end(0.5);
    expect(heights(s, 300, 40)).toEqual([2]);
    // stejné čtení jako wallBit v shaderu terénu
    const all = grid.image.data as Uint16Array;
    expect(all.length).toBe((WALL_ROW + 49) * CAR_GRID * 4);
    let wrong = 0;
    for (let k = 0; k < data.length; k++) {
      const x = (k >> 6) & (CAR_GRID - 1), y = WALL_ROW + Math.floor(k / (CAR_GRID * 64));
      if (((all[(y * CAR_GRID + x) * 4 + ((k >> 4) & 3)] >> (k & 15)) & 1) !== (data[k] ? 1 : 0)) wrong++;
    }
    expect(wrong).toBe(0);
  });

  it('maska se nahraje jen při založení textury a po obnově kontextu, jinak se posílá jen mřížka', () => {
    const s = new ContactShade(), { value: grid } = s.uniforms.uCarGrid, bits = new Uint16Array(49_378);
    const ROW = CAR_GRID * 8, GRID = WALL_ROW * ROW, MASK = 49 * ROW;
    let version = grid.version;
    /** bajty, které three.js pošle na GPU: bez rozsahů width × height, s rozsahy jen ty */
    const sent = (): number => {
      if (grid.version === version) return 0;
      const n = grid.updateRanges.length ? grid.updateRanges.reduce((b, r) => b + r.count * 2, 0) : grid.image.width * grid.image.height * 8;
      version = grid.version; upload(s);
      return n;
    };
    const drive = (x: number) => { s.beginMoving(true); s.add(x, 1, 0, 0, sedan); s.end(0.5); };
    const park = (x: number) => { s.beginParking(); s.add(x, 1, 30, 0, sedan); s.endParking(); };
    drive(0); s.append(bits);
    expect(sent()).toBe(GRID + MASK);
    drive(0); expect(sent()).toBe(0);
    drive(3); expect(sent()).toBeLessThanOrEqual(4 * ROW);
    park(9); drive(3); expect(sent()).toBe(GRID);
    // ztráta kontextu: textura se zakládá znovu, i s maskou
    s.reload(); grid.needsUpdate = true;
    expect(sent()).toBe(GRID + MASK);
    drive(6); expect(sent()).toBeLessThanOrEqual(4 * ROW);
    // nová velikost: založí se znovu a auta zůstanou
    s.append(new Uint16Array(1024)); expect(sent()).toBe(GRID + ROW);
    expect(heights(s, 6, 0)).toEqual([1]);
  });
});

it('stín dostane rovina, svah a obrubník vedle vozu, ne podhled ani bok desky pod ním', () => {
  const mat = new MeshStandardMaterial();
  applyContactShade(mat, 'vBW');
  const sh = { ...ShaderLib.standard, uniforms: {} } as unknown as WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(sh, null as unknown as WebGLRenderer);
  const f = sh.fragmentShader;
  // spočítá se přímo text funkce ze shaderu: její tělo je platný i jako JavaScript
  const body = /float carFacing\(float up, float dy\) \{([\s\S]*?)\n\}/.exec(f)![1];
  const smoothstep = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const facing = new Function('smoothstep', 'up', 'dy', body).bind(null, smoothstep) as (up: number, dy: number) => number;
  expect(facing(-1, -0.3)).toBe(0); // podhled
  expect(facing(0, -0.3)).toBe(0); // svislá hrana desky v polovině boku
  expect(facing(0, -0.55)).toBe(0); // spodek hrany
  for (const dy of [0, 0.07, 0.15, 0.5]) expect(facing(0, dy)).toBe(1); // obrubník a zeď vedle vozu
  for (const degrees of [0, 8, 30, 50]) for (const dy of [-0.4, 0, 0.4]) expect(facing(Math.cos(degrees * Math.PI / 180), dy)).toBe(1); // rovina, nájezd, svah
  // obě smyčky (vozidla i chodidla) výsledek používají
  expect(f.match(/\* carFacing\(up, d\.y\)\)/g)).toHaveLength(2);
});

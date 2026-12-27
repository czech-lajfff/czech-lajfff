// Přímé světlo za mrakem v Ultra: výpočet na CPU (sunCover) proti průchodu mrakem v shaderu, jehož vzorce se berou přímo z GLSL.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BEND, CLOUD_BASE, CLOUD_SIZE, CLOUD_TILE, cloudDensity, cloudThreshold, cloudUv, DEEP_CLOUD_GLSL, DEEP_HEIGHT, DEEP_STEPS } from '../../src/city/clouds';
import { smoothstep } from '../../src/core/util';
import { cloudIsles, sunCover } from '../../src/render/ultraClouds';
import { CLOUD_NOISE } from '../../src/world/Environment';

type Read = (u: number, v: number, lod: number) => number;
/** nezávislá obdoba `textureLod`: opakování, bilineární čtení a všechny mipmapy až po 1 × 1; bez alokací při čtení, volá se miliony krát */
function texture(value: (i: number) => number): Read {
  const maps = [Float64Array.from({ length: CLOUD_SIZE * CLOUD_SIZE }, (_, i) => value(i) / 255)];
  for (let n = CLOUD_SIZE / 2; n >= 1; n /= 2) {
    const a = maps[maps.length - 1];
    maps.push(Float64Array.from({ length: n * n }, (_, i) => { const x = 2 * (i % n), y = 2 * Math.floor(i / n), w = 2 * n; return (a[y * w + x] + a[y * w + x + 1] + a[(y + 1) * w + x] + a[(y + 1) * w + x + 1]) / 4; }));
  }
  const flat = (m: number, u: number, v: number) => {
    const t = maps[m], n = CLOUD_SIZE >> m, x = u * n - 0.5, y = v * n - 0.5, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const i = ((x0 % n) + n) % n, j = ((y0 % n) + n) % n, i1 = i + 1 === n ? 0 : i + 1, j1 = j + 1 === n ? 0 : j + 1;
    return t[j * n + i] * (1 - fx) * (1 - fy) + t[j1 * n + i] * (1 - fx) * fy + t[j * n + i1] * fx * (1 - fy) + t[j1 * n + i1] * fx * fy;
  };
  return (u, v, lod) => { const l = Math.min(maps.length - 1, Math.max(0, lod)), m = Math.floor(l); return l === m ? flat(m, u, v) : flat(m, u, v) * (1 - l + m) + flat(m + 1, u, v) * (l - m); };
}
const isles = cloudIsles(CLOUD_NOISE), r = texture((i) => isles[2 * i]), g = texture((i) => isles[2 * i + 1]), fine = texture((i) => CLOUD_NOISE[i]);

/** `cloudField` přepsaný do JS; neznámá konstrukce v GLSL test shodí, aby se změna shaderu neztratila */
const body = /float cloudField\([^)]*\)\{([\s\S]*?)\n {2}\}/.exec(DEEP_CLOUD_GLSL)![1]
  .replace('vec2 field = textureLod(uCloudIsles, uv, lod).rg;', 'const field = { r: r(u, v, lod), g: g(u, v, lod) };')
  .replace(/textureLod\(uCloudTex, uv \* ([\d.]+) \+ vec2\(([-\d.]+), ([-\d.]+)\) \* high \* small, (lod \+ [\d.]+)\)\.r/, 'fine(u * $1 + $2 * high * small, v * $1 + $3 * high * small, $4)')
  .replace(/textureLod\(uCloudTex, uv \* ([\d.]+) \+ high \* ([\d.]+), (lod \+ [\d.]+)\)\.r/, 'fine(u * $1 + high * $2, v * $1 + high * $2, $3)')
  .replace(/float v = /, 'let total = ').replace('small, v - 0.4', 'small, total - 0.4').replace(/float /g, 'let ').replace(/\bmax\(/g, 'Math.max(');
if (/vec2|texture/.test(body) || !body.includes('total -')) throw new Error('cloudField se změnil, uprav přepis i sunCover');
const field = new Function('smoothstep', 'r', 'g', 'fine', 'uCover', 'u', 'v', 'high', 'lod', body) as (s: typeof smoothstep, r: Read, g: Read, f: Read, cover: number, u: number, v: number, high: number, lod: number) => number;
const [, thick, most, layer] = /1\.0 - exp\(-m \* ([\d.]+) \* min\(slope, ([\d.]+)\) \* ([\d.]+)\)/.exec(DEEP_CLOUD_GLSL)!.map(Number);
const least = Number(/if \(m < ([\d.]+)\) continue;/.exec(DEEP_CLOUD_GLSL)![1]), stop = Number(/if \(through < ([\d.]+)\) break;/.exec(DEEP_CLOUD_GLSL)![1]);
const [, from, to] = /smoothstep\(([\d.]+), ([\d.]+), 1\.0 - through\)/.exec(DEEP_CLOUD_GLSL)!.map(Number);

interface Dir { x: number; y: number; z: number }
const cam = { x: 120, y: 20, z: -80 };
/** krytí nakreslené shaderem ve směru `d` (deepClouds, složka z) */
function drawn(d: Dir, off: { x: number; z: number }, cloud: number): number {
  const up = CLOUD_BASE - cam.y, slope = 1 / (d.y + BEND), lod = Math.max(0, Math.log2(up * slope * slope * 0.00004));
  let through = 1;
  for (let i = 0; i < DEEP_STEPS; i++) {
    const high = (i + 0.5) / DEEP_STEPS, far = (up + high * DEEP_HEIGHT) * slope;
    const m = field(smoothstep, r, g, fine, cloudThreshold(cloud), (cam.x - off.x + d.x * far) / CLOUD_TILE, (cam.z - off.z + d.z * far) / CLOUD_TILE, high, lod);
    if (m < least) continue;
    through *= Math.exp(-m * thick * Math.min(slope, most) * layer);
    if (through < stop) break;
  }
  return smoothstep(from, to, 1 - through);
}
const cover = sunCover(CLOUD_NOISE, isles), unit = (x: number, y: number, z: number): Dir => { const l = Math.hypot(x, y, z); return { x: x / l, y: y / l, z: z / l }; };
const SUNS = { poledne: unit(0.27, 0.86, 0.44), odpoledne: unit(-0.89, 0.46, -0.04), 'nízko': unit(-0.9, 0.2, 0.4), 'těsně nad obzorem': unit(-0.9, 0.1, 0.4), 'při západu': unit(-0.9, 0.05, 0.4) };
/** poloměr nakresleného kotouče: polovina jeho měkkého okraje v shaderu oblohy */
const [, dim, bright] = /smoothstep\((0\.999\d+), (0\.999\d+), sd\)/.exec(readFileSync('src/world/Environment.ts', 'utf8'))!.map(Number), RADIUS = Math.acos((dim + bright) / 2);
/** jaká část kotouče je nakreslená za mrakem: průměr krytí shaderu z 37 míst rovnoměrně po ploše */
function hiddenDisc(d: Dir, off: { x: number; z: number }, cloud: number): number {
  const h = Math.hypot(d.x, d.z);
  let sum = 0;
  for (let i = 0; i < 37; i++) {
    const far = RADIUS * Math.sqrt((i + 0.5) / 37), a = far * Math.cos(i * 2.399963), b = far * Math.sin(i * 2.399963);
    sum += drawn(unit(d.x - d.z / h * a - d.y * d.x / h * b, d.y + h * b, d.z + d.x / h * a - d.y * d.z / h * b), off, cloud);
  }
  return sum / 37;
}
const before = (d: Dir, off: { x: number; z: number }, cloud: number): number => { const [u, v] = cloudUv(cam, d.x, d.y, d.z, off.x, off.z); return cloudDensity(CLOUD_NOISE, u, v, cloud); };
const place = (i: number) => ({ x: (i * 137.7) % CLOUD_TILE, z: (i * 391.3) % CLOUD_TILE });

describe('světlo za mrakem v Ultra', () => {
  for (const [name, d] of Object.entries(SUNS)) it(`${name}: světlo slábne podle toho, jak velká část kotouče je za mrakem`, () => {
    const gaps: number[] = [], old: number[] = [];
    for (const c of [0.2, 0.35, 0.6]) for (let i = 0; i < 450; i++) {
      const off = place(i), real = hiddenDisc(d, off, c), now = cover(cam, d, off, c);
      // jen místa, kde kotouč za okraj zachází; volná obloha a střed mraku by shodu vylepšily
      if (Math.max(real, now) < 0.02 || Math.min(real, now) > 0.98) continue;
      gaps.push(Math.abs(now - real)); old.push(Math.abs(before(d, off, c) - real));
    }
    const p95 = (a: number[]) => a.sort((x, y) => x - y)[Math.floor(a.length * 0.95)];
    expect(gaps.length).toBeGreaterThan(80);
    expect(p95(gaps)).toBeLessThan(0.05);
    expect(gaps[gaps.length - 1]).toBeLessThan(0.15); // jednotlivá místa při západu, kde i 37 míst vzoru kotouč jen odhaduje
    expect(p95(old)).toBeGreaterThan(0.5); // dřívější výpočet z jednoho místa základny
  });
  it('bez mraků svítí naplno, při zatažené obloze vůbec', () => {
    for (const d of Object.values(SUNS)) for (let i = 0; i < 50; i++) { expect(cover(cam, d, place(i), 0)).toBe(0); expect(cover(cam, d, place(i), 1)).toBeGreaterThan(0.99); }
  });
  // každý směr a každé místo zvlášť: mez času platí pro jeden test
  for (const [name, d] of Object.entries(SUNS)) it(`${name}: při posunu mraků se mění plynule a čtvrtina míst na snímek dá totéž jako celý kotouč`, () => {
    let step = 0, half = 0;
    for (const z of [0, 5100]) {
      const whole = sunCover(CLOUD_NOISE, isles);
      let last = -1;
      for (let x = 0, n = 0; x < CLOUD_TILE; x += 0.5, n++) {
        const now = cover(cam, d, { x, z }, 0.35);
        if (last >= 0) step = Math.max(step, Math.abs(now - last));
        // skok jinam vynutí celý přepočet
        if (n % 40 === 0) { whole(cam, d, { x: x + 4000, z }, 0.35); half = Math.max(half, Math.abs(now - whole(cam, d, { x, z }, 0.35))); }
        last = now;
      }
    }
    expect(step).toBeLessThan(0.02);
    expect(half).toBeLessThan(0.02); // zpoždění čtyř volání, tady po 0,5 m
  });
  it('po přesunu a změně směru světla nezbude nic ze starého místa, i když paprsek vstoupí do mraků tamtéž', () => {
    const off = { x: 275.4, z: 782.6 }, there = { x: -3447.8960113283, y: 20, z: -1068.01658146357 }, one = sunCover(CLOUD_NOISE, isles);
    expect(one(cam, SUNS.odpoledne, off, 0.35)).toBeGreaterThan(0.5);
    expect(one(there, SUNS.poledne, off, 0.35)).toBe(sunCover(CLOUD_NOISE, isles)(there, SUNS.poledne, off, 0.35));
    // kamera o 400 m výš na témže paprsku: vstup i výstup jsou stejné, kotouč ale zabírá v mracích menší kus
    const d = SUNS['při západu'], place = { x: 2153.7, z: 4695.3 }, above = { x: cam.x + d.x * 400 / (d.y + BEND), y: cam.y + 400, z: cam.z + d.z * 400 / (d.y + BEND) }, two = sunCover(CLOUD_NOISE, isles);
    two(cam, d, place, 0.35);
    expect(two(above, d, place, 0.35)).toBe(sunCover(CLOUD_NOISE, isles)(above, d, place, 0.35));
  });
  for (const off of [{ x: 2615.4, z: 6242.6 }, { x: 700, z: 2300 }, { x: 5400, z: 7100 }]) it(`plynule se mění i s výškou Slunce, bez přeskočení vrstev (posun ${off.x}, ${off.z})`, () => {
    let step = 0, last = -1;
    // krok výšky posune místo, kam paprsek dopadne na mraky, asi o 0,5 m
    for (let y = 0.03; y < 0.97; y += 0.5 * (y + BEND) ** 2 / CLOUD_BASE) {
      const now = cover(cam, { x: -Math.sqrt(1 - y * y), y, z: 0 }, off, 0.35);
      if (last >= 0) step = Math.max(step, Math.abs(now - last));
      last = now;
    }
    expect(step).toBeLessThan(0.03); // pětkrát jemnější krok dá pětkrát menší změnu: je to sklon, ne skok
  });
});

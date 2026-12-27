import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { cloudDensity, cloudNoise, cloudThreshold, cloudUv, CLOUD_SIZE, CLOUD_TILE, DEEP_CLOUD_GLSL, LIT_COVER } from '../../src/city/clouds';
import { flashAt, flashPower, nextStrike, strikeGap, thunderDelay, thunderGain, thunderLength } from '../../src/city/storm';
import { mulberry32, smoothstep } from '../../src/core/util';
import { WEATHER_PARAMS } from '../../src/city/weatherModel';
import { cloudIsles, MIN_CLOUD, openLevels } from '../../src/render/ultraClouds';
import { Sky } from '../../src/world/Environment';

const noise = cloudNoise();
const area = (cover: number): number => {
  const rnd = mulberry32(3);
  let sum = 0;
  for (let i = 0; i < 8000; i++) sum += cloudDensity(noise, rnd(), rnd(), cover);
  return sum / 8000;
};

describe('mraky', () => {
  it('šum je deterministický a hodnoty jsou rovnoměrně rozdělené', () => {
    expect(cloudNoise()).toEqual(noise);
    for (const q of [0.1, 0.25, 0.5, 0.75, 0.9]) expect(noise.filter((v) => v < q * 255).length / noise.length).toBeCloseTo(q, 1);
  });
  it('zakrytý podíl oblohy odpovídá oblačnosti z dat', () => {
    expect(area(0)).toBe(0);
    expect(area(1)).toBe(1);
    for (const c of [0.1, 0.25, 0.5, 0.75, 0.9]) expect(Math.abs(area(c) - c), `oblačnost ${c}`).toBeLessThan(0.05);
  });
  it('práh s oblačností klesá', () => {
    for (let c = 0; c < 1; c += 0.05) expect(cloudThreshold(c + 0.05)).toBeLessThan(cloudThreshold(c));
  });
  it('krajní oblačnost drží hustotu v mezích: jasno 0 i při nejvyšším šumu, plné zatažení 1 i při nejnižším', () => {
    const zero = new Uint8Array(CLOUD_SIZE * CLOUD_SIZE), full = new Uint8Array(zero.length).fill(255);
    expect(cloudThreshold(0)).toBeGreaterThan(1);
    expect(cloudThreshold(1)).toBeLessThan(0);
    expect(cloudDensity(zero, 0.2, 0.7, 0)).toBe(0);
    expect(cloudDensity(full, 0.2, 0.7, 1)).toBe(1);
    expect(cloudDensity(zero, 0.2, 0.7, 1)).toBeGreaterThan(0.99);
  });
  it('mraky stojí ve světě: posun kamery i větru posune vzor o stejnou vzdálenost', () => {
    const a = cloudUv({ x: 0, y: 0, z: 0 }, 0.3, 0.8, 0.1, 0, 0), b = cloudUv({ x: 900, y: 0, z: 0 }, 0.3, 0.8, 0.1, 0, 0), c = cloudUv({ x: 900, y: 0, z: 0 }, 0.3, 0.8, 0.1, 900, 0);
    expect((b[0] - a[0]) * CLOUD_TILE).toBeCloseTo(900);
    expect(c[0]).toBeCloseTo(a[0]);
  });
});

describe('okraj mraků v Ultra', () => {
  it('při sněžení a dešti nedostane světlo Slunce, v oblačnu jen slabé, jinak plné', () => {
    for (const w of ['snow', 'rain'] as const) expect(cloudThreshold(WEATHER_PARAMS[w].cloud), w).toBeLessThan(LIT_COVER[0]);
    expect(cloudThreshold(WEATHER_PARAMS.cloudy.cloud)).toBeLessThan((LIT_COVER[0] + LIT_COVER[1]) / 2);
    for (const w of ['clear', 'wind'] as const) expect(cloudThreshold(WEATHER_PARAMS[w].cloud), w).toBeGreaterThan(LIT_COVER[1]);
  });
  it('mrak zhasne hvězdy už na svém okraji, jen v Ultra a až po výpočtu zakrytí', () => {
    const f = (new Sky(new THREE.Scene()).dome.material as THREE.ShaderMaterial).fragmentShader;
    const cover = f.lastIndexOf('cover = mix(cover,'), stars = f.indexOf('st *= 1.0 - smoothstep(0.03, 0.3, cover)'), add = f.indexOf('c += vec3(st) * open');
    expect(cover).toBeGreaterThan(0); expect(stars).toBeGreaterThan(cover); expect(add).toBeGreaterThan(stars);
    expect(f.slice(f.lastIndexOf('#ifdef', stars), stars)).toMatch(/^#ifdef ULTRA_SKY[^#]*if \(uHdrScene > 0\.5\) $/);
  });
});

describe('malé osamělé mraky v Ultra', () => {
  const level = openLevels(noise), size = Math.sqrt(noise.length);
  /** velikost souvislého kusu nad prahem pro každý bod (0 = pod prahem) */
  const areas = (th: number): Uint32Array => {
    const out = new Uint32Array(noise.length);
    for (let i = 0; i < noise.length; i++) {
      if (out[i] || noise[i] <= th) continue;
      const part = [i]; out[i] = 1;
      for (let k = 0; k < part.length; k++) {
        const x = part[k] % size, y = (part[k] - x) / size;
        for (const [a, b] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
          const j = ((b + size) % size) * size + (a + size) % size;
          if (!out[j] && noise[j] > th) { out[j] = 1; part.push(j); }
        }
      }
      for (const j of part) out[j] = part.length;
    }
    return out;
  };
  it('hladina odliší ostrůvek od velkého mraku při každé oblačnosti', () => {
    let isles = 0;
    for (const c of [0.08, 0.2, 0.35, 0.5]) {
      const th = Math.round(cloudThreshold(c) * 255), area = areas(th);
      let wrong = 0;
      for (let i = 0; i < noise.length; i++) {
        if (!area[i]) continue;
        if (area[i] < MIN_CLOUD) isles++;
        if ((area[i] < MIN_CLOUD) !== (level[i] <= th)) wrong++;
      }
      expect(wrong, `oblačnost ${c}`).toBe(0);
    }
    expect(isles).toBeGreaterThan(100);
  });
  /** podíl řidší podoby v bodě vzoru, vzorec je přímo z `cloudField` */
  const formula = /float small = (.+?), torn/.exec(DEEP_CLOUD_GLSL)![1];
  const share = new Function('smoothstep', 'uCover', 'field', `return ${formula}`) as (s: typeof smoothstep, cover: number, field: { r: number; g: number }) => number;
  const both = cloudIsles(noise);
  const small = (th: number, i: number): number => share(smoothstep, th / 255, { r: both[2 * i] / 255, g: both[2 * i + 1] / 255 });
  it('řidší podoba platí i pro nižší okolí ostrůvku, takže se neláme v půlce jeho měkkého okraje', () => {
    expect(noise.every((v, i) => both[2 * i] === v && level[i] <= v)).toBe(true);
    let edge = 0, weak = 0;
    for (const c of [0.08, 0.2, 0.35, 0.5]) {
      const th = cloudThreshold(c) * 255; // jako Weather.ts, nezaokrouhlený
      for (let i = 0; i < noise.length; i++) {
        // vršek aspoň 2 stupně nad hladinou, která je už bezpečně pod prahem, ale pata ostrůvku je ještě v dosahu drobného šumu
        if (noise[i] - level[i] < 2 || level[i] > th - 25 || level[i] < th - 45) continue;
        const x = i % size, y = (i - x) / size;
        for (const [a, b] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
          const j = ((b + size) % size) * size + (a + size) % size;
          if (noise[j] > level[i]) continue;
          edge++;
          if (small(th, j) < 0.9) weak++;
        }
      }
    }
    expect(edge).toBeGreaterThan(100);
    expect(weak / edge).toBeLessThan(0.05);
  });
  it('velký mrak zůstane celý při každém prahu', () => {
    // bod patří k velkému mraku, dokud je práh pod jeho hladinou, a podíl řidší podoby s prahem roste: rozhoduje práh těsně pod hladinou
    let most = 0, inside = 0;
    for (let i = 0; i < noise.length; i++) { most = Math.max(most, small(level[i], i)); inside = Math.max(inside, small(level[i] - 8, i)); }
    expect(most).toBeLessThan(0.2);
    expect(inside).toBeLessThan(0.02);
  });
  it('hladina přechází i přes opakující se okraj vzoru', () => {
    // ostrůvek 3 × 3 v rohu (přes oba okraje) a velký mrak uprostřed
    const n = 64, v = new Uint8Array(n * n).fill(100), at = (x: number, y: number) => ((y + n) % n) * n + (x + n) % n;
    for (let y = 18; y < 46; y++) for (let x = 18; x < 46; x++) v[at(x, y)] = 180;
    for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) v[at(x, y)] = 200;
    const both = cloudIsles(v), g = (x: number, y: number) => both[2 * at(x, y) + 1];
    for (const [x, y] of [[0, 0], [-1, -1], [1, -1], [2, 0], [-3, 0], [0, -3], [0, 3]]) expect(g(x, y), `${x}, ${y}`).toBe(100);
    for (const [x, y] of [[32, 32], [19, 19], [44, 30]]) expect(g(x, y), `${x}, ${y}`).toBeGreaterThan(180);
    expect(g(10, 10)).toBe(140); // mimo dosah ostrůvku leží hladina nad vzorem
  });
});

describe('bouřka', () => {
  it('hrom přijde po záblesku podle vzdálenosti a s ní slábne', () => {
    expect(thunderDelay(3400)).toBeCloseTo(10);
    expect(thunderGain(600)).toBeGreaterThan(thunderGain(3000));
    expect(thunderGain(9000)).toBeGreaterThan(0.1);
    expect(flashPower(600)).toBeGreaterThan(3 * flashPower(6000));
  });
  it('zpoždění hromu je lineární od nuly (340 m/s) a délka dunění roste se vzdáleností', () => {
    expect(thunderDelay(0)).toBe(0);
    expect(thunderDelay(340)).toBeCloseTo(1);
    for (const d of [1, 170, 1234, 4500, 9000]) expect(thunderDelay(d)).toBeCloseTo(d / 340, 12);
    expect(thunderLength(0)).toBe(3);
    expect(thunderLength(9000)).toBe(9);
    for (let d = 800; d <= 9000; d += 800) expect(thunderLength(d + 400)).toBeGreaterThan(thunderLength(d));
  });
  it('nejvýš dva záblesky za sekundu (citlivost na blikání)', () => {
    let peaks = 0;
    for (let t = 0.005; t < 1; t += 0.005) if (flashAt(t) > flashAt(t - 0.005) && flashAt(t) >= flashAt(t + 0.005)) peaks++;
    expect(peaks).toBeLessThanOrEqual(2);
    expect(flashAt(-1)).toBe(0);
    expect(flashAt(1.1)).toBe(0);
  });
  it('úder je v dohledu bouřky a pauza nikdy nesplyne s předchozím zábleskem', () => {
    const rnd = mulberry32(1);
    for (let i = 0; i < 500; i++) {
      const s = nextStrike(rnd);
      expect(s.dist).toBeGreaterThanOrEqual(600);
      expect(s.dist).toBeLessThanOrEqual(9000);
      expect(s.az).toBeGreaterThanOrEqual(0);
      expect(s.az).toBeLessThan(Math.PI * 2);
      expect(s.seed).toBeGreaterThanOrEqual(0);
      expect(s.seed).toBeLessThan(1);
      expect(strikeGap(rnd)).toBeGreaterThan(2);
    }
  });
});

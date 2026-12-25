// Kaluže spočítané na procesoru a cákance z nich (#1408).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GROUND_LAYER } from '../../src/world/printLog';
import { puddleAt, puddleDepth } from '../../src/world/puddles';
import { PUFF, PUFF_FIELDS, Stir, streak } from '../../src/world/stir';

const spots = Array.from({ length: 40000 }, (_, i) => ({ x: (i % 200) * 0.2, z: Math.floor(i / 200) * 0.2 }));
const pool = spots.find((p) => puddleAt(p.x, p.z) === 1)!, dry = spots.find((p) => puddleAt(p.x, p.z) === 0)!;
const kinds = (s: Stir) => Array.from({ length: Math.min(s.ring.total, s.ring.capacity) }, (_, i) => s.ring.data[i * PUFF_FIELDS + 10]);
const step = (p: { x: number; z: number }) => ({ ...p, angle: 0, len: 0.3, paw: false, layer: GROUND_LAYER });

describe('kaluže', () => {
  it('pokrývají menší část plochy a jsou souvislé', () => {
    const share = spots.filter((p) => puddleAt(p.x, p.z) > 0.5).length / spots.length;
    expect(share).toBeGreaterThan(0.08); expect(share).toBeLessThan(0.5);
    const edges = spots.filter((p) => Math.abs(puddleAt(p.x, p.z) - puddleAt(p.x + 0.02, p.z)) > 0.4).length / spots.length;
    expect(edges).toBeLessThan(0.02);
  });
  it('mají stejná čísla jako shader země', () => {
    const glsl = readFileSync(new URL('../../src/city/Weather.ts', import.meta.url), 'utf8');
    for (const part of ['vec2(0.1031, 0.11369)', '34.56', '0.82 * wetBasinNoise(worldXZ * 0.36) + 0.18 * wetBasinNoise(worldXZ * 1.45 + vec2(17.0, 31.0))', 'smoothstep(0.59, 0.63, field)', 'smoothstep(0.04, 0.34, wetHere)']) expect(glsl).toContain(part);
    expect(puddleDepth(0)).toBe(0); expect(puddleDepth(0.5)).toBe(1);
  });
});

/** nejvyšší bod dráhy nad zemí, stejný výpočet jako v puffs.ts */
const top = (d: Float32Array, o: number, drag: number, fall: number): number => { let h = 0; for (let t = 0; t < d[o + 7]; t += 0.01) h = Math.max(h, d[o + 1] + d[o + 5] * (1 - Math.exp(-drag * t)) / drag - fall * t * t); return h; };

describe('cákance', () => {
  const splash = (p: typeof pool, wet: number) => { const s = new Stir({ feet: true, wheels: true }); s.splash(1, { ...p, y: 1.7 }, step(p), () => 0, wet); return kinds(s); };
  it('krok do kaluže rozstříkne vodu a udělá kruh, na mokru jen pár kapek, na suchu nic', () => {
    expect(splash(pool, 0.8).filter((k) => k === PUFF.ring)).toHaveLength(1);
    expect(splash(pool, 0.8).filter((k) => k === PUFF.drop || k === PUFF.sheet)).toHaveLength(26);
    expect(splash(dry, 0.8)).toEqual([PUFF.drop, PUFF.drop]);
    expect(splash(dry, 0.3)).toEqual([]);
    expect(splash(pool, 0)).toEqual([]);
  });
  it('kolo v kaluži zvedne vějíř vody na obě strany, po dešti i na skoro suché ulici', () => {
    const drive = (wet: number, snowCover = 0) => {
      const s = new Stir({ feet: true, wheels: true });
      for (let i = 0; i < 120; i++) s.spray(i / 60, 1 / 60, { x: 0, y: 1.7, z: 10 }, [{ id: 1, x: 5, y: 0, z: i / 6, h: 0, spec: { axleZ: 1.3, track: 1.5 } }], { temp: 8, wet, snowCover });
      return s;
    };
    const wet = drive(0.3), all = kinds(wet);
    expect(all.length).toBeGreaterThan(30);
    expect(all).toContain(PUFF.mist); expect(new Set(all)).toEqual(new Set([PUFF.drop, PUFF.mist, PUFF.sheet]));
    const d = wet.ring.data;
    for (let i = 0; i < all.length; i++) {
      const o = i * PUFF_FIELDS;
      // voda letí od auta ven; při 36 km/h nic nevystoupí ke dveřím (dráha podle shaderu)
      if (all[i] !== PUFF.mist) { expect(Math.sign(d[o] - 5)).toBe(Math.sign(d[o + 4])); expect(d[o + 6]).toBeLessThan(10 * 0.5); }
      expect(top(d, o, all[i] !== PUFF.mist ? 1.1 : 2.6, all[i] !== PUFF.mist ? 3.6 : 1.6)).toBeLessThan(all[i] !== PUFF.mist ? 0.4 : 0.6); // tříšť nejvýš k nárazníku
    }
    expect(kinds(drive(0))).toEqual([]);
    expect(new Set(kinds(drive(0.3, 1)))).toEqual(new Set([PUFF.snow]));
  });
});

it('listí zvedne jen krok, kde nějaké leží', () => {
  const run = (litter: number) => { const s = new Stir(); s.rustle(1, { x: 0, y: 1.7, z: 0 }, step({ x: 1, z: 1 }), 5, litter); return kinds(s); };
  expect(run(0)).toEqual([]);
  expect(run(1)).toEqual(Array(9).fill(PUFF.leaf));
});

describe('vějíř od kol', () => {
  const wide = (speed: number, fps: number, green = false, wet = 0.9) => {
    const s = new Stir({ feet: true, wheels: true }), n = Math.round(6 / speed * fps);
    for (let i = 0; i <= n; i++) s.spray(i / fps, 1 / fps, { x: 5, y: 1.7, z: 3 }, [{ id: 1, x: 5, y: 0, z: i * speed / fps, h: 0, spec: { axleZ: 1.3, track: 1.5 } }], { temp: 8, wet, snowCover: 0 }, () => green);
    return Array.from({ length: s.ring.total }, (_, i) => [...s.ring.data.slice(i * PUFF_FIELDS, (i + 1) * PUFF_FIELDS)]);
  };
  it('na stejné dráze vznikne stejně kusů při 30 i 60 FPS a nejsou mezi nimi mezery', () => {
    const count = (fps: number) => wide(8.3, fps, false, 0.4).filter((v) => v[10] !== PUFF.mist).length;
    expect(Math.abs(count(30) - count(60)) / count(60)).toBeLessThan(0.1);
    // u jednoho kola: sousední kusy jsou po dráze nejvýš dva kroky od sebe
    const z = wide(8.3, 30, false, 0.4).filter((v) => v[10] !== PUFF.mist && v[4] > 0).map((v) => v[2]).sort((a, b) => a - b), gaps = z.slice(1).map((v, i) => v - z[i]);
    expect(gaps.filter((g) => g < 0.16).length / gaps.length).toBeGreaterThan(0.95);
  });
  it('voda vzniká jen u pneumatik a zmizí, jakmile dopadne', () => {
    for (const v of wide(16.7, 60)) {
      // jen nízká tříšť pod autem spojuje oba pruhy
      if (v[10] === PUFF.mist && v[4] === 0) { expect(Math.abs(v[0] - 5)).toBeLessThan(0.5); expect(top(Float32Array.from(v), 0, 2.6, 1.6)).toBeLessThan(0.3); continue; }
      expect(Math.abs(Math.abs(v[0] - 5) - 0.75)).toBeLessThan(0.11);
      if (v[10] === PUFF.mist) continue;
      // výška na konci života: kus zmizí nejpozději při dopadu, pod hladinou nezůstává
      const t = v[7]; expect(v[5] * (1 - Math.exp(-1.1 * t)) / 1.1 - 3.6 * t * t).toBeGreaterThan(-0.06); expect(t).toBeLessThan(0.45);
    }
  });
  it('tříšť je jen za zadními koly, v rychlosti; na trávě z kaluže nic', () => {
    const mist = (speed: number) => wide(speed, 60).filter((v) => v[10] === PUFF.mist);
    expect(mist(16.7).length).toBeGreaterThan(20); expect(mist(4)).toEqual([]);
    for (const v of mist(16.7).filter((v) => Math.abs(v[4]) < 0.7)) expect(v[2] - v[3] * 16.7).toBeLessThan(-1.3);
    // vějíř letí ven od auta, jen z kaluže
    const fan = (wet: number) => wide(16.7, 60, false, wet).filter((v) => v[10] === PUFF.mist && Math.abs(v[4]) >= 0.8);
    expect(fan(0.9).length).toBeGreaterThan(20);
    for (const v of fan(0.9)) expect(Math.sign(v[4])).toBe(Math.sign(v[0] - 5));
    expect(wide(16.7, 60, true).some((v) => v[10] === PUFF.mist || v[10] === PUFF.sheet)).toBe(false);
  });
  it('vějíř z kaluže má při 60 km/h výšku 0,6–0,8 m a dosah 1,2–1,5 m, při 30 km/h zůstane do 0,2 m', () => {
    // viditelný okraj měkkého obláčku je asi v polovině jeho poloměru
    const fan = (kmh: number) => wide(kmh / 3.6, 60).filter((v) => v[10] === PUFF.mist && Math.abs(v[4]) >= 0.8), high = (kmh: number) => Math.max(...fan(kmh).map((v) => top(Float32Array.from(v), 0, 2.6, 1.6) + v[9] / 2));
    const far = Math.max(...fan(60).map((v) => Math.abs(v[4]) * (1 - Math.exp(-2.6 * v[7])) / 2.6 + v[9] / 2));
    expect(high(60)).toBeGreaterThan(0.6); expect(high(60)).toBeLessThan(0.8);
    expect(far).toBeGreaterThan(1.2); expect(far).toBeLessThan(1.6);
    expect(high(30)).toBeLessThan(0.2); expect(high(45)).toBeLessThan(high(60)); expect(high(38)).toBeLessThan(high(45));
  });
  it('tříšť zná směr pruhu za kolem: při 60 km/h dozadu a do strany, při 30 km/h zůstává vzhled beze změny', () => {
    expect(streak(0.08, 0, -1, 1)).toBeCloseTo(7 * 360 + 180 + 0.08); expect(streak(0.12, 1, 0, 0)).toBeCloseTo(90.12); expect(streak(0.12, -1e-9, 1, 0)).toBeCloseTo(0.12);
    const mist = (kmh: number) => wide(kmh / 3.6, 60).filter((v) => v[10] === PUFF.mist).map((v) => ({ side: Math.sign(v[0] - 5), out: Math.abs(v[4]) > 0.8, turn: Math.floor(v[8]) % 360, fast: Math.floor(v[8] / 360), size: v[8] % 1 }));
    for (const m of mist(60)) {
      expect(m.fast).toBe(7); expect(m.size).toBeGreaterThan(0.07); expect(m.size).toBeLessThan(0.13);
      const back = Math.cos(m.turn * Math.PI / 180), aside = Math.sin(m.turn * Math.PI / 180); // auto jede po +z
      expect(back).toBeLessThan(-0.8); if (m.out) expect(Math.sign(aside)).toBe(m.side);
    }
    for (const m of mist(30)) expect(m.fast).toBe(0);
  });
  it('elektrokolo stříká na obě strany stejně, tříští i cáry vody', () => {
    const s = new Stir({ feet: true, wheels: true }), sides: Record<number, [number, number]> = { [PUFF.mist]: [0, 0], [PUFF.sheet]: [0, 0] };
    for (let i = 0; i < 240; i++) s.spray(i / 60, 1 / 60, { x: 5, y: 1.7, z: 20 }, [{ id: 1, x: 5, y: 0, z: i * 9.7 / 60, h: 0, spec: { axleZ: 0.55, track: 0 } }], { temp: 8, wet: 0.9, snowCover: 0 });
    for (let o = 0; o < s.ring.total * PUFF_FIELDS; o += PUFF_FIELDS) { const v = s.ring.data[o + 4], k = s.ring.data[o + 10]; if (sides[k] && Math.abs(v) > 0.8) sides[k][v > 0 ? 1 : 0]++; }
    for (const [left, right] of Object.values(sides)) { expect(left + right).toBeGreaterThan(20); expect(Math.abs(left - right) / (left + right)).toBeLessThan(0.2); }
  });
  it('světlomety rozzáří kapky jen v protisvětle, od kola a zhasnutého auta nikdy', () => {
    const glow = (z: number, lit?: boolean) => { const s = new Stir({ feet: true, wheels: true }); for (let i = 0; i < 40; i++) s.spray(i / 60, 1 / 60, { x: 5, y: 1.7, z }, [{ id: 1, x: 5, y: 0, z: i / 4, h: 0, spec: { axleZ: 1.3, track: 1.5 }, lit }], { temp: 8, wet: 0.4, snowCover: 0 }); return Math.max(...Array.from({ length: s.ring.total }, (_, i) => i * PUFF_FIELDS).filter((o) => s.ring.data[o + 10] !== PUFF.mist).map((o) => s.ring.data[o + 9] - 1)); };
    expect(glow(20)).toBeGreaterThan(0.2); expect(glow(-20)).toBe(0); expect(glow(20, false)).toBe(0);
  });
  it('světlomety hráčova auta osvítí závoj auta před ním, po vystoupení už ne', () => {
    const white = (own: boolean) => {
      const s = new Stir({ feet: true, wheels: true }), car = (id: number, z: number) => ({ id, x: 5, y: 0, z, h: 0, spec: { axleZ: 1.3, track: 1.5 } });
      let from = 0;
      for (let i = 0; i < 80; i++) { if (i === 40) from = s.ring.total; s.spray(i / 60, 1 / 60, { x: 5, y: 1.7, z: i / 4 - 12 }, [car(1, i / 4)], { temp: 8, wet: 0.9, snowCover: 0 }, undefined, own || i < 40 ? car(-1, i / 4 - 8) : null); }
      const codes = Array.from({ length: s.ring.total - from }, (_, i) => (from + i) * PUFF_FIELDS).filter((o) => s.ring.data[o + 10] === PUFF.mist && s.ring.data[o + 2] > s.ring.data[o + 3] * 15 - 4).map((o) => Math.floor(s.ring.data[o + 11] / 128));
      expect(codes.length).toBeGreaterThan(10);
      return Math.max(...codes);
    };
    expect(white(true)).toBeGreaterThan(2); expect(white(false)).toBe(0);
  });
  it('hustý provoz nezvedne víc kusů, než kruh unese po dobu dechu, blízké auto o vodu nepřijde', () => {
    const run = (n: number, driving = false) => {
      const s = new Stir({ feet: true, wheels: true }), at = () => s.ring.total;
      let mark = 0;
      for (let i = 0; i < 240; i++) {
        if (i === 120) mark = at();
        // kolona jede kolem kamery na délce 60 m, první auto drží 5 m od ní
        s.spray(i / 60, 1 / 60, { x: 0, y: 1.7, z: i * 14 / 60 }, Array.from({ length: n }, (_, k) => ({ id: k, x: k ? 12 + (k % 5) * 3 : 5, y: 0, z: i * 14 / 60 + (k ? k - n / 2 : 0), h: 0, spec: { axleZ: 1.3, track: 1.5 } })), { temp: 8, snowCover: 0, wet: 1 }, undefined, driving ? { id: -1, x: 0, y: 0, z: i * 14 / 60 + 5, h: 0, spec: { axleZ: 1.3, track: 1.5 } } : null);
      }
      return (at() - mark) / 2;
    };
    const one = run(1);
    expect(one).toBeGreaterThan(100);
    expect(run(30)).toBeLessThan(2000 * 1.25 + one); expect(run(30) * 1.1).toBeLessThan(9000);
    // hráčovo auto u kamery strop pro vzdálená auta neuvolní
    expect(run(30, true)).toBeLessThan(run(30) + run(0, true) * 1.1); expect(run(30, true) * 1.26).toBeLessThan(9000);
  });
  it('dech se neutne ani v koloně po devíti metrech těsně u kamery, skoro celá v kalužích', () => {
    // nejhorší nalezený pás silnice, kaluže na 72 % dráhy kol: dva proudy po 12 autech, 50 km/h, čtyři auta do 10 m od kamery
    const s = new Stir({ feet: true, wheels: true }), marks: number[] = [], x0 = 168.8, z0 = 312;
    let most = 0; // po první sekundě: než se omezení rozběhne, všechna auta se tu objeví naráz
    for (let i = 0; i < 360; i++) {
      s.spray(i / 60, 1 / 60, { x: x0 + 4, y: 1.7, z: z0 }, Array.from({ length: 24 }, (_, k) => {
        const lane = k % 2 ? 1 : -1, a = ((k >> 1) * 9 + i * 14 / 60) % 108 - 54;
        return { id: k, x: x0 + lane * 1.2, y: 0, z: z0 + lane * a, h: lane > 0 ? 0 : Math.PI, spec: { axleZ: 1.35, track: 1.5 } };
      }), { temp: 1, snowCover: 0, wet: 1 });
      marks.push(s.ring.total);
      if (i >= 60 && i % 10 === 0) most = Math.max(most, Array.from({ length: Math.min(s.ring.total, s.ring.capacity) }, (_, k) => k * PUFF_FIELDS).filter((o) => i / 60 < s.ring.data[o + 3] + s.ring.data[o + 7]).length);
    }
    let least = Infinity;
    for (let i = 120; i < 360; i++) { let j = i; while (j < 360 && marks[j] - marks[i] < s.ring.capacity) j++; if (j < 360) least = Math.min(least, (j - i) / 60); }
    expect(least).toBeLessThan(3); expect(least).toBeGreaterThan(1.27); // nejdelší výdech trvá 1,265 s
    expect(most).toBeGreaterThan(500); expect(most).toBeLessThan(1500);
  });
  it('v dešti při 1 °C lidé u kamery dýchají i vedle provozu v kalužích a kruh jim výdech neutne', () => {
    const run = (temp: number, near = 3) => {
      const s = new Stir({ feet: true, wheels: true }), x0 = 168.8, z0 = 312, eye = { x: x0 + 4, y: 1.7, z: z0 }, n = 5, live: [number, number][] = [];
      const people = { n, ids: [0, 1, 2, 3, 4], x: Array(n).fill(eye.x), y: Array(n).fill(0), z: Array.from({ length: n }, (_, i) => z0 + near + i * 0.9), heading: Array(n).fill(1.5), size: () => 1, state: Array(n).fill(1), hidden: [], riders: new Set<number>() };
      let born = 0, cut = 0, empty = 0, last = 0;
      for (let i = 0; i < 480; i++) {
        const now = i / 60, w = { temp, snowCover: 0, wet: 1 };
        s.breathe(now, eye, people, w, { sit: 4, walk: 1, run: 2, skip: [15] });
        s.spray(now, 1 / 60, eye, Array.from({ length: 24 }, (_, k) => { const lane = k % 2 ? 1 : -1, a = ((k >> 1) * 14 + i * 14 / 60) % 168 - 84; return { id: k, x: x0 + lane * 1.2, y: 0, z: z0 + lane * a, h: lane > 0 ? 0 : Math.PI, spec: { axleZ: 1.35, track: 1.5 } }; }), w);
        for (; last < s.ring.total; last++) { const o = (last % s.ring.capacity) * PUFF_FIELDS; if (s.ring.data[o + 10] === PUFF.breath) { born++; live.push([last, s.ring.data[o + 3] + s.ring.data[o + 7]]); } }
        for (let k = live.length - 1; k >= 0; k--) if (live[k][1] <= now) live.splice(k, 1); else if (s.ring.total - live[k][0] > s.ring.capacity) { cut++; live.splice(k, 1); }
        if (i >= 300 && !live.length) empty++;
      }
      return { born, cut, empty };
    };
    const cold = run(1);
    expect(cold.born).toBeGreaterThan(80); expect(cold.cut).toBe(0); expect(cold.empty).toBe(0);
    expect(run(7).born).toBe(0); expect(run(1, 15).born).toBe(0); // nad 6 °C a dál než 14 m dech není
  });
  it('stojící kolona u kamery projíždějícímu autu vodu neubere', () => {
    const run = (parked: number) => {
      const s = new Stir({ feet: true, wheels: true }), still = Array.from({ length: parked }, (_, k) => ({ id: 10 + k, x: 8, y: 0, z: k * 2, h: 0, spec: { axleZ: 1.3, track: 1.5 } }));
      for (let i = 0; i < 60; i++) s.spray(i / 60, 1 / 60, { x: 7, y: 1.7, z: 7 }, [{ id: 1, x: 5, y: 0, z: i / 4, h: 0, spec: { axleZ: 1.3, track: 1.5 } }, ...still], { temp: 8, wet: 0.9, snowCover: 0 });
      return s.ring.total;
    };
    expect(run(0)).toBeGreaterThan(100); expect(run(8)).toBe(run(0));
  });
  it('kapky zůstávají do 1,5 m od kola, při 60 km/h do 3 m a při 30 do 1,5 m a nejvýš třetina', () => {
    const live = [30, 60].map((kmh) => {
      const speed = kmh / 3.6, all = wide(speed, 60).filter((v) => v[10] !== PUFF.mist);
      for (const v of all) {
        expect((speed - v[6]) * v[7]).toBeLessThan(kmh > 40 ? 3 : 1.5);
        expect(Math.abs(Math.abs(v[0] + v[4] * v[7] - 5) - 0.75)).toBeLessThan(kmh > 40 ? 1.25 : 0.45);
        if (v[10] === PUFF.sheet) expect(top(Float32Array.from(v), 0, 1.1, 3.6)).toBeLessThan(0.7);
      }
      return all.reduce((sum, v) => sum + v[7], 0) / (6 / speed); // průměrně naráz ve vzduchu
    });
    expect(live[0] / live[1]).toBeLessThan(1 / 3);
  });
});

it('korunka od boty nevystoupí nad kotník', () => {
  const s = new Stir({ feet: true, wheels: true }); s.splash(1, { ...pool, y: 1.7 }, step(pool), () => 0, 0.8);
  kinds(s).forEach((k, i) => { if (k !== PUFF.ring) expect(top(s.ring.data, i * PUFF_FIELDS, 1.1, 3.6)).toBeLessThan(0.12); });
});

it.each([[false, false], [true, false], [false, true]])('voda od bot (%s) a od kol (%s) se vypíná zvlášť, listí a sníh zůstanou', (feet, wheels) => {
  const s = new Stir({ feet, wheels }), eye = { x: 0, y: 1.7, z: 0 };
  s.splash(1, eye, step({ x: 1, z: 1 }), () => 0, 1);
  expect(s.ring.total > 0).toBe(feet);
  const before = s.ring.total;
  for (let i = 0; i < 60; i++) s.spray(i / 60, 1 / 60, eye, [{ id: 1, x: i / 5, y: 0, z: 2, h: Math.PI / 2, spec: { axleZ: 1.3, track: 1.5 } }], { temp: 8, snowCover: 0, wet: 1 });
  expect(s.ring.total > before).toBe(wheels);
  const water = s.ring.total;
  s.rustle(1, eye, step({ x: 1, z: 1 }), 0, 1);
  s.kick(1, eye, step({ x: 1, z: 1 }), () => 0, 1);
  expect(new Set(kinds(s).slice(water))).toEqual(new Set([PUFF.leaf, PUFF.snow]));
});

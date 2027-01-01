import { Color, DirectionalLight, HemisphereLight, ShaderChunk } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { installCityLighting } from '../../src/core/cityLighting';
import { acesToneMap, colorToScene, displayToScene } from '../../src/render/displaySpace';
import { litWindows, skySignature } from '../../src/render/SkyReflections';
import { airLook, clearFogNear, eyeGain } from '../../src/render/ultraAir';
import { applyUltraLight, blueHour, blueLate, directShare, lightGain } from '../../src/render/ultraLight';
import { farStale } from '../../src/render/UltraShadows';
import { STALL_MS, UltraMode } from '../../src/render/ultraMode';

it('tabulku DFG čtou všechny shadery přes cityDfg, terén ji v Ultra nahradí výpočtem', () => {
  installCityLighting();
  const { lights_fragment_begin: begin, lights_physical_pars_fragment: pars } = ShaderChunk;
  expect(begin).toContain('material.dfg = cityDfg( vec2( material.roughness, dotNVms ) );');
  expect((begin + pars).match(/textureLod\( dfgLUT/g)).toHaveLength(1);
});

describe('převod barvy obrazovky do HDR scény', () => {
  it('po ACES vyjde původní barva', () => {
    for (const c of [[0.02, 0.02, 0.03], [0.18, 0.18, 0.18], [0.35, 0.42, 0.6], [0.5, 0.66, 0.82], [0.7, 0.75, 0.8], [0.9, 0.9, 0.9]] as [number, number, number][]) {
      const back = acesToneMap(displayToScene(c));
      c.forEach((x, i) => expect(back[i]).toBeCloseTo(x, 2));
    }
  });
  it('bílá zůstane konečná a jas nad bílou dál roste', () => {
    const white = displayToScene([1, 1, 1]), sun = displayToScene([3, 2.8, 2.4]);
    for (const x of [...white, ...sun]) expect(Number.isFinite(x) && x < 40).toBe(true);
    expect(sun[0]).toBeGreaterThan(white[0] + 5);
  });
  it('barvu mlhy převede na místě', () => {
    const c = new Color(0.5, 0.66, 0.82);
    expect(colorToScene(c)).toBe(c);
    expect(c.b).toBeGreaterThan(0.82);
  });
  it('chunk display_color při přímém kreslení nic nepočítá', () => {
    expect((ShaderChunk as unknown as Record<string, string>).display_color.trim()).toMatch(/^#ifndef TONE_MAPPING[\s\S]*#endif$/);
  });
});

describe('mapa odlesků', () => {
  it('obnoví se jen při viditelné změně oblohy', () => {
    expect(skySignature([0.5, 0.6])).toBe(skySignature([0.503, 0.6]));
    expect(skySignature([0.5, 0.6])).not.toBe(skySignature([0.55, 0.6]));
  });
});

it('v mapě odlesků svítí v noci okna: v přízemí hustěji než v patrech, všude kolem dokola', () => {
  const w = litWindows(), ground = w.filter(([, y]) => y < 1).length;
  expect(w.length).toBeGreaterThan(60);
  expect(w.length).toBeLessThan(240);
  expect(ground).toBeGreaterThan(40);
  for (let q = 0; q < 4; q++) expect(w.some(([a]) => a >= q * Math.PI / 2 && a < (q + 1) * Math.PI / 2)).toBe(true);
});

describe('světlo a vzduch', () => {
  it('po snímku vrátí světla přesně do původního stavu', () => {
    const sun = new DirectionalLight('#fff3dc', 2.1), hemi = new HemisphereLight('#e0e6ee', '#b3a590', 1.72);
    const before = JSON.stringify([sun.intensity, sun.color, hemi.intensity, hemi.color, hemi.groundColor]);
    const restore = applyUltraLight(sun, hemi, 1);
    expect(sun.intensity).toBeGreaterThan(2.5);
    // stín je skoro neutrální, ne modrý
    expect(hemi.color.b / hemi.color.r).toBeGreaterThan(0.95);
    expect(hemi.color.b / hemi.color.r).toBeLessThan(1.1);
    restore();
    expect(JSON.stringify([sun.intensity, sun.color, hemi.intensity, hemi.color, hemi.groundColor])).toBe(before);
  });
  it('pod mraky a v noci se poměr světel nemění', () => {
    expect(lightGain(0)).toEqual({ sun: 1, sunTint: [1, 1, 1], sky: 1, skyTint: [1, 1, 1], bounce: [1, 1, 1] });
    expect(lightGain(0, 1)).toEqual(lightGain(0));
    for (const low of [0, 1]) expect(lightGain(1, low).sky).toBeGreaterThanOrEqual(1);
  });
  it('pod souvislou oblačností nezbude z přímého světla nic, na slunci zůstane celé', () => {
    expect(directShare(0)).toBe(0);
    expect(directShare(1)).toBe(1);
    // podíl se sčítá s 6 %, která pod mraky nechává Weather: výsledek nikde neskočí a s viditelností jen roste
    let last = 0;
    for (let v = 0; v <= 1.0001; v += 0.01) {
      const now = directShare(v) * (0.06 + 0.94 * v);
      expect(now).toBeGreaterThanOrEqual(last);
      expect(now - last).toBeLessThan(0.03);
      last = now;
    }
    const sun = new DirectionalLight('#ffffff', 0.13), hemi = new HemisphereLight('#ffffff', '#888888', 1);
    const restore = applyUltraLight(sun, hemi, 0, 0, 0);
    expect(sun.intensity).toBe(0);
    restore();
    expect(sun.intensity).toBe(0.13);
  });
  it('sníh: po západu Slunce modrá hodina, ve dne přivřená clona a měkčí sněžení než déšť', () => {
    expect(airLook(20, 0, 0, 0)).toEqual(airLook(20, 0));
    expect(airLook(-4, 0, 0, 1).balance[2]).toBeGreaterThan(airLook(-4, 0).balance[2] + 0.01);
    expect(airLook(-14, 0, 0, 1).balance).toEqual(airLook(-14, 0).balance);
    expect(airLook(16, 0, 0, 1).exposure).toBeLessThan(airLook(16, 0).exposure);
    expect(airLook(16, 1, 1, 1).contrast).toBeLessThan(airLook(16, 1).contrast);
  });
  it('sníh na zemi zesvětlí odraz zespodu a po snímku se světla vrátí', () => {
    const sun = new DirectionalLight('#ffffff', 2), hemi = new HemisphereLight('#c0d0ff', '#4a4038', 1), before = hemi.groundColor.getHex();
    const restore = applyUltraLight(sun, hemi, 0, 0, 1, 1);
    expect(hemi.groundColor.b).toBeGreaterThan(0.4);
    restore();
    expect(hemi.groundColor.getHex()).toBe(before);
  });
  it('za soumraku zem a lidé neztratí světlo oblohy a dostanou i odraz od nasvícených domů', () => {
    const hemi = new HemisphereLight('#9db2da', '#6f6a68', 1.25), sky = hemi.color.clone();
    const restore = applyUltraLight(new DirectionalLight('#ffffff', 0), hemi, 0, 0, 0, 0, 1, new Color(0.13, 0.1, 0.07));
    expect(hemi.intensity).toBeGreaterThan(1.05);
    expect(hemi.color.r * hemi.intensity).toBeGreaterThan(sky.r * 1.25);
    restore();
    expect(hemi.color.equals(sky)).toBe(true);
    expect(hemi.intensity).toBe(1.25);
  });
  it('za jasného dne mlha začne až za Hradem, za mlhy, deště a v noci tam, kde ji nechalo počasí', () => {
    expect(clearFogNear(300, 3200, 40, 0)).toBe(1600);
    expect(clearFogNear(300, 3200, 40, 1)).toBe(300);
    expect(clearFogNear(300, 3200, -10, 0)).toBe(300);
    expect(clearFogNear(300, 3200, 40, 0.5)).toBeLessThan(700);
    expect(clearFogNear(2000, 3200, 40, 0)).toBe(2000);
    // čistý vzduch: na 1 400 m zmizí v přízemním oparu méně než třetina, za deště přes dvě třetiny
    expect(Math.exp(-airLook(40, 0).density * 1400)).toBeGreaterThan(0.7);
    expect(Math.exp(-airLook(40, 1).density * 1400)).toBeLessThan(0.33);
  });
  it('vzduch se mění plynule a nízké Slunce je teplejší než poledne', () => {
    let last = airLook(-20, 0);
    for (let e = -20; e <= 65; e += 0.25) {
      const now = airLook(e, 0);
      expect(Math.abs(now.density - last.density)).toBeLessThan(0.0001);
      expect(Math.abs(now.balance[2] - last.balance[2])).toBeLessThan(0.02);
      last = now;
    }
    // soumrak bez celoplošného nádechu: žádná složka se od ostatních neliší o víc než desetinu
    for (const e of [-6, -4, -2, 0, 2]) { const b = airLook(e, 0).balance; expect(Math.max(...b) - Math.min(...b)).toBeLessThan(0.1); }
    expect(airLook(5, 0).balance[2]).toBeLessThan(airLook(40, 0).balance[2]);
    expect(airLook(40, 1).density).toBeGreaterThan(airLook(40, 0).density * 3);
    expect(airLook(40, 1).shafts).toBe(0);
  });
  it('expozice se přizpůsobí jen v úzkých mezích, v noci užších', () => {
    expect(eyeGain(0.2, 0.2, 0)).toBe(1);
    expect(eyeGain(0.1, 0.2, 0)).toBeGreaterThan(1.05);
    expect(eyeGain(0.4, 0.2, 0)).toBeLessThan(0.95);
    expect(eyeGain(0, 0.2, 0)).toBeLessThanOrEqual(1.1);
    expect(eyeGain(0, 0.2, 1)).toBeLessThan(1.15);
    expect(eyeGain(8, 0.03, 1)).toBeGreaterThan(0.85);
  });
  it('vzdálená stínová mapa se překreslí jen po posunu, otočení světla nebo po čase', () => {
    expect(farStale(3, 1, 100)).toBe(false);
    expect(farStale(20, 1, 100)).toBe(true);
    expect(farStale(3, Math.cos(0.01), 100)).toBe(true);
    expect(farStale(3, 1, 5000)).toBe(true);
  });
});

describe('doplňky Ultra', () => {
  it('mimo Ultra nic nestahuje, po zapnutí stáhne jednou a při vypnutí vrátí vzhled', async () => {
    const mode = new UltraMode();
    const load = vi.fn(async () => 'data'), apply = vi.fn((_data: string, _current: () => boolean) => {}), remove = vi.fn();
    mode.register({ name: 'test', load, apply, remove });
    await mode.settled();
    expect(load).not.toHaveBeenCalled();
    mode.set(true);
    await mode.settled();
    expect(apply).toHaveBeenCalledWith('data', expect.any(Function));
    const current = apply.mock.calls[0][1];
    expect(current()).toBe(true);
    mode.set(false);
    expect(current()).toBe(false);
    expect(remove).toHaveBeenCalledTimes(1);
    mode.set(true);
    await mode.settled();
    expect(load).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledTimes(2);
  });
  it('vypnutí nebo odhlášení během stahování nic nenasadí', async () => {
    const mode = new UltraMode(), apply = vi.fn();
    mode.register({ name: 'a', load: async () => 1, apply });
    const off = mode.register({ name: 'b', load: async () => 2, apply });
    mode.set(true);
    off();
    mode.set(false);
    await mode.settled();
    expect(apply).not.toHaveBeenCalled();
  });
  it('odložené stahování: po uvolnění jedno po druhém podle pořadí, pak zase běžně', async () => {
    const mode = new UltraMode(), log: string[] = [];
    let busy = 0;
    const add = (name: string) => mode.register({ name, part: name === 'auta' ? 'cars' : undefined, load: async () => { expect(++busy).toBe(1); log.push(name); await Promise.resolve(); busy--; return 1; }, apply: () => { log.push(`+${name}`); } });
    mode.hold();
    for (const name of ['neznámý', 'auta', 'fasády', 'země']) add(name);
    mode.set(true, ['cars']);
    await Promise.resolve();
    expect(log).toEqual([]);
    expect(mode.progress).toBe(0);
    expect(mode.loading).toBe(true);
    mode.release();
    mode.release(); // úvod i pojistka ve smyčce ho volají nezávisle
    expect(mode.progress).toBe(0);
    await mode.settled();
    expect(log).toEqual(['země', '+země', 'fasády', '+fasády', 'neznámý', '+neznámý']);
    expect([mode.progress, mode.loading]).toEqual([null, false]);
    mode.set(true, []);
    await mode.settled();
    expect(log.slice(-2)).toEqual(['auta', '+auta']);
  });
  it('odložené stahování: chyba ostatní nezdrží, nižší úroveň už nic nestáhne', async () => {
    let now = 0, fail = true;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const mode = new UltraMode(() => now), first = vi.fn(async () => { if (fail) throw new Error('síť'); return 1; }), second = vi.fn(async () => 2);
    mode.hold();
    mode.register({ name: 'země', load: first, apply: () => {} });
    mode.register({ name: 'stromy', load: second, apply: () => {} });
    mode.set(true);
    await mode.settled();
    expect([first.mock.calls.length, second.mock.calls.length, mode.loading]).toEqual([1, 1, true]);
    fail = false; now = 60_000;
    mode.update();
    await mode.settled();
    expect(mode.loading).toBe(false);
    const saver = new UltraMode(), load = vi.fn(async () => 1);
    saver.hold();
    saver.register({ name: 'země', load, apply: () => {} });
    saver.set(true); saver.set(false); saver.release();
    await saver.settled();
    expect(load).not.toHaveBeenCalled();
    expect(saver.loading).toBe(false);
    warn.mockRestore();
  });
  it('zaseknuté odložené stahování po minutě pustí další doplňky', async () => {
    let now = 0;
    const mode = new UltraMode(() => now), stuck = vi.fn(() => new Promise<number>(() => {})), second = vi.fn(async () => 2);
    mode.hold();
    mode.register({ name: 'země', load: stuck, apply: () => {} });
    mode.register({ name: 'stromy', load: second, apply: () => {} });
    mode.set(true);
    mode.release();
    now = STALL_MS - 1; mode.update();
    expect(second).not.toHaveBeenCalled();
    now = STALL_MS; mode.update(); mode.update();
    expect([stuck.mock.calls.length, second.mock.calls.length, mode.loading]).toEqual([1, 1, true]);
  });
  it('po chybě zkouší stahování znovu až po prodlevě', async () => {
    let now = 0, fail = true;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const mode = new UltraMode(() => now), apply = vi.fn();
    const load = vi.fn(async () => { if (fail) throw new Error('síť'); return 3; });
    mode.register({ name: 'c', load, apply });
    mode.set(true);
    await mode.settled();
    mode.update();
    expect(load).toHaveBeenCalledTimes(1);
    fail = false;
    now = 60_000;
    mode.update();
    await mode.settled();
    expect(apply).toHaveBeenCalledWith(3, expect.any(Function));
    warn.mockRestore();
  });
});

it('modrá hodina nastoupí po západu Slunce a před úplnou tmou zmizí', () => {
  // 24. 12. v 16.30, 16.40 a 16.50 je Slunce asi 4,3°, 5,7° a 7,1° pod obzorem
  for (const elevation of [-4.3, -5.7, -7.1]) expect(blueHour(elevation)).toBeGreaterThan(0.85);
  for (const elevation of [20, 0, -1.5, -13, -40]) expect(blueHour(elevation)).toBe(0);
  // začátek (16.24) si drží původní barvy, tlumenější jsou až od 16.40
  expect(blueLate(-3.5)).toBe(0);
  expect(blueLate(-5.6)).toBe(1);
});

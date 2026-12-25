import { describe, expect, it, vi } from 'vitest';
import { classifySpace, enclosure, occlusion, occlusionFilter, SPACE_REACH } from '../../src/audio/space';
import { CEILING, impulseResponse, LIMIT_DB, makeupCompensation, softClip } from '../../src/audio/mixer';
import { SampleBank } from '../../src/audio/sampleBank';
import { SampleLoops } from '../../src/audio/sampleLoops';
import { SAMPLES } from '../../src/audio/sampleList';
import { ambienceMix, type AmbientCtx, type AmbientEnv } from '../../src/city/ambienceMix';
import { CITY_LOOPS, marketLevel, soundscape, sourcePan, type CityLoop } from '../../src/city/soundscape';
import { SoundCaptions } from '../../src/audio/soundCaptions';
import { existsSync, statSync } from 'node:fs';

const FAR = SPACE_REACH;
const probe = (walls: number[], more = {}) => classifySpace({ walls, covered: false, inside: false, underground: false, ...more });

describe('prostor', () => {
  it('rozliší ulici, náměstí, volno, podloubí, interiér a metro', () => {
    const street = [6, 9, FAR, 9, 6, 9, FAR, 9];
    expect(probe(street)).toBe('street');
    expect(probe([40, 45, 50, 42, 41, 55, 48, FAR])).toBe('square');
    expect(probe([FAR, FAR, 30, FAR, FAR, FAR, FAR, FAR])).toBe('open');
    expect(probe(street, { covered: true })).toBe('arcade');
    expect(probe(street, { covered: true, inside: true })).toBe('room');
    expect(probe(street, { inside: true, underground: true })).toBe('hall');
    expect(enclosure(street)).toBe(0.75);
  });

  it('zeď mezi hráčem a zdrojem zvuk zeslabí a ubere výšky, na nároží plynule', () => {
    const at = { x: 0, z: 0 }, source = { x: 50, z: 0 };
    const clear = (x0: number, z0: number, x1: number, z1: number) => Math.hypot(x1 - x0, z1 - z0);
    expect(occlusion(clear, at, source, 1.6)).toBe(0);
    expect(occlusion(() => 10, at, source, 1.6)).toBe(1);
    // zeď zakrývá jen jeden okraj
    expect(occlusion((x0, z0, x1, z1) => (z1 > 1 ? 10 : clear(x0, z0, x1, z1)), at, source, 1.6)).toBeCloseTo(1 / 3);
    expect(occlusionFilter(0)).toEqual({ gain: 1, cutoff: 16_000 });
    expect(occlusionFilter(1).gain).toBeLessThan(0.5);
    expect(occlusionFilter(1).cutoff).toBeCloseTo(650);
  });
});

describe('výstup', () => {
  it('tichý signál nemění a špičku nepustí nad strop', () => {
    expect(softClip(0.5)).toBe(0.5);
    for (const x of [0.8, 1, 3, -3]) expect(Math.abs(softClip(x))).toBeLessThanOrEqual(CEILING);
    expect(softClip(1)).toBeGreaterThan(softClip(0.8));
    // Web Audio: (1 / útlum plné úrovně) ^ 0,6
    const full = Math.pow(10, (LIMIT_DB - LIMIT_DB / 20) / 20);
    expect(makeupCompensation(LIMIT_DB, 20) * Math.pow(1 / full, 0.6)).toBeCloseTo(1, 6);
  });

  it('odezva prostoru má jednotkovou energii a doznívá', () => {
    for (const data of impulseResponse(16_000, 'hall')) {
      const energy = (from: number, to: number) => data.slice(from * data.length, to * data.length).reduce((s, v) => s + v * v, 0);
      expect(energy(0, 1)).toBeCloseTo(1, 3);
      expect(energy(0.75, 1)).toBeLessThan(energy(0, 0.25) / 100);
    }
  });
});

const buffer = (length = 1000) => ({ length, numberOfChannels: 2, duration: length / 32_000 }) as AudioBuffer;
const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

describe('nahrávky', () => {
  it('všechny soubory existují a mají nejvýš 0,4 MB', () => {
    for (const s of Object.values(SAMPLES)) {
      const path = `public/data/audio/${s.file}`;
      expect(existsSync(path), path).toBe(true);
      expect(statSync(path).size).toBeLessThan(400_000);
    }
  });

  it('před startem hry nic nestahuje a po chybě čeká s dalším pokusem', async () => {
    let now = 0, fail = true;
    const load = vi.fn(async () => { if (fail) throw new Error('síť'); return new ArrayBuffer(1); });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const bank = new SampleBank(load, async () => buffer(), () => now);
    bank.get('crowd');
    expect(load).not.toHaveBeenCalled();
    bank.enabled = true;
    bank.get('crowd'); await flush();
    now = 500; bank.get('crowd'); await flush();
    expect(load).toHaveBeenCalledTimes(1);
    fail = false; now = 120_000;
    expect(bank.get('crowd')).toBeNull(); await flush();
    expect(load).toHaveBeenCalledTimes(2);
    expect(bank.get('crowd')).not.toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('hrající zvuk drží v paměti, nepoužitý uvolní', async () => {
    let now = 0;
    const bank = new SampleBank(async () => new ArrayBuffer(1), async () => buffer(), () => now, 12_000);
    bank.enabled = true;
    bank.get('crowd'); await flush(); bank.pin('crowd', true);
    now = 2000; bank.get('quay'); await flush();
    expect(bank.bytes).toBe(16_000);
    now = 5000; bank.trim();
    expect(bank.loaded).toEqual(['crowd']);
    now = 100_000; bank.trim();
    expect(bank.loaded).toEqual(['crowd']);
    bank.pin('crowd', false); bank.trim();
    expect(bank.bytes).toBe(0);
  });

  it('smyčka se po ztišení zastaví a odpojí', async () => {
    const bank = new SampleBank(async () => new ArrayBuffer(1), async () => buffer(), () => 0);
    bank.enabled = true;
    const node = () => ({ gain: { value: 0, setTargetAtTime: vi.fn() }, connect: vi.fn((n: unknown) => n), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn() });
    const source = node();
    const ctx = { currentTime: 0, createBufferSource: () => source, createGain: node };
    const loops = new SampleLoops(bank);
    const set = (level: number) => loops.set(ctx as unknown as BaseAudioContext, {} as AudioNode, 'crowd', level);
    expect(set(0.4)).toBe(false);
    await flush();
    expect(set(0.4)).toBe(true);
    expect(loops.playing).toBe(1);
    set(0); ctx.currentTime = 7; set(0);
    expect(loops.playing).toBe(0);
    expect(source.stop).toHaveBeenCalledOnce();
    expect(source.disconnect).toHaveBeenCalledOnce();
  });
});

const day: AmbientCtx = { month: 11, day: 22, hour: 13, elevation: 15, temp: 3, rain: 0, snow: 0, wind: 1 };
const place = { enclosure: 0.75, covered: false, market: 0 };
const env = (e: Partial<AmbientEnv>): AmbientEnv => ({ traffic: 0, crowd: 0, water: 0, park: 0, height: 0, tram: 0, ...e });
const mix = (e: Partial<AmbientEnv>, c: Partial<AmbientCtx> = {}, p = {}) => {
  const ctx = { ...day, ...c }, full = env(e);
  return soundscape(full, ctx, ambienceMix(full, ctx, 0), { ...place, ...p }, Object.fromEntries(CITY_LOOPS.map((id) => [id, 0])) as Record<CityLoop, number>);
};
const total = (m: Record<CityLoop, number>) => Math.hypot(...Object.values(m));

describe('ruch podle místa a času', () => {
  it('noční ulice je aspoň o 9 dB tišší než denní', () => {
    const street = { traffic: 0.55, crowd: 0.3 };
    expect(20 * Math.log10(total(mix(street)) / total(mix(street, { hour: 3 })))).toBeGreaterThan(9);
  });

  it('letní večer na náplavce je živější než zimní', () => {
    const quay = { water: 0.8, crowd: 0.6 };
    expect(mix(quay, { month: 6, temp: 24, hour: 21 }).crowd).toBeGreaterThan(mix(quay, { hour: 21 }).crowd * 1.3);
    expect(mix(quay).quay).toBeGreaterThan(0.3);
  });

  it('drobný a prudký déšť hrají jiné nahrávky, okapy jen u domů a podloubí déšť ztlumí', () => {
    const light = mix({}, { rain: 0.25 }), heavy = mix({}, { rain: 1 });
    expect(light.rainLight).toBeGreaterThan(light.rainHeavy);
    expect(heavy.rainHeavy).toBeGreaterThan(0.6);
    expect(heavy.rainLight).toBe(0);
    expect(mix({}, { rain: 1 }, { enclosure: 0 }).gutter).toBe(0);
    expect(mix({}, { rain: 1 }, { covered: true }).rainHeavy).toBeLessThan(heavy.rainHeavy * 0.6);
    expect(mix({})).toMatchObject({ rainLight: 0, rainHeavy: 0, gutter: 0 });
  });

  it('trh slábne se vzdáleností, zastoupí obecný dav a sedí na správné straně', () => {
    const levels = [0, 28, 60, 120, 170].map((d) => marketLevel(d, day));
    expect(levels[0]).toBe(1);
    expect(levels[4]).toBe(0);
    for (let i = 2; i < levels.length; i++) expect(levels[i]).toBeLessThan(levels[i - 1]);
    expect(mix({ crowd: 0.8 }, {}, { market: 1 }).crowd).toBeLessThan(mix({ crowd: 0.8 }).crowd * 0.5);
    // pohled k jihu (+z): západ (−x) je vpravo
    expect(sourcePan(-80, 0, 0, 30)).toBeGreaterThan(0.8);
    expect(sourcePan(80, 0, 0, 30)).toBeLessThan(-0.8);
    expect(sourcePan(10, 0, 0, 30)).toBeCloseTo(0);
  });
});

it('titulky trhu a deště ustoupí důležitějším zvukům', () => {
  const c = new SoundCaptions(); c.enabled = true;
  c.emit('rain', 'caption.rain', 0);
  c.emit('market', 'caption.market', 0);
  expect(c.current(1, true)).toHaveLength(2);
  c.emit('thunder', 'caption.thunder', 0); c.emit('tram', 'caption.tram', 0); c.emit('orloj', 'caption.orloj', 0);
  expect(c.current(1, true).map((r) => r.kind)).toEqual(['tram', 'thunder', 'orloj']);
});

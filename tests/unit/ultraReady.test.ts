import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFER_ORDER, ultraMode } from '../../src/render/ultraMode';
import { registerUltraReady } from '../../src/people/ultra/ultraReady';
import { ARCHETYPES, BODIES } from '../../src/people/archetypes';
import { sampleLooks } from '../../src/people/ultra/ultraReadyPeople';
import { ultraOutfit } from '../../src/people/ultra/ultraLook';

const DAYS = [{ temp: 1, month: 12 }, { temp: 24, month: 7 }, { temp: 12, month: 10, rain: 0.5 }];

describe('příprava podrobných postav pod načítací obrazovkou', () => {
  it.each(DAYS)('vzoroví lidé mají kůži obou pohlaví, vousy, brýle a aspoň tři účesy ($temp °C)', (weather) => {
    const looks = sampleLooks(weather), outfits = looks.map((l) => ultraOutfit(l.arch, l.hair, l.palette, l.swim, l.wear));
    expect(looks.length).toBeLessThanOrEqual(5);
    const adults = outfits.filter((_, i) => BODIES[ARCHETYPES[looks[i].arch].body].kind !== 'child');
    expect(new Set(adults.map((o) => o.female)).size).toBe(2);
    expect(new Set(outfits.map((o) => o.hair)).size).toBeGreaterThanOrEqual(3);
    expect(looks.some((l) => l.face!.beard > 0.5)).toBe(true);
    expect(looks.some((l) => l.face!.glasses)).toBe(true);
    expect(outfits.some((o) => o.garments.includes('jeans'))).toBe(true);
  });

  it('výběr je při stejném počasí vždy stejný', () => {
    expect(sampleLooks(DAYS[0])).toEqual(sampleLooks(DAYS[0]));
  });
});

describe('čekání na přípravu postav', () => {
  afterEach(() => { ultraMode.set(false); vi.restoreAllMocks(); });

  it('na pomalém připojení se s odloženými daty nečeká', async () => {
    const register = vi.spyOn(ultraMode, 'register').mockReturnValue(Object.assign(() => {}, { refresh: () => {} }));
    const wait = registerUltraReady({ dress: () => DAYS[0] } as never), names = Object.keys(DEFER_ORDER), name = register.mock.calls[0][0].name;
    // vlastní jméno kvůli ukazateli stahování; na pomalé lince až po všem, co je vidět
    expect(names.at(-1)).toBe(name);
    ultraMode.hold(); ultraMode.set(true);
    expect(ultraMode.held).toBe(true);
    let from = performance.now();
    await wait(500);
    expect(performance.now() - from).toBeLessThan(100);
    ultraMode.release();
    from = performance.now();
    await wait(60);
    expect(performance.now() - from).toBeGreaterThan(50);
  });
});

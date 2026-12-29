import { PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import { PART } from '../../src/people/rig';
import { BODIES, cutParts } from '../../src/people/archetypes';
import { DEFAULT_LOOK, sanitizeLook, wornLook } from '../../src/player/playerLook';
import { deepWinter, generatePerson, generateWorker, type DressWeather, type PersonLook } from '../../src/people/generator';
import { PeopleRenderer } from '../../src/people/PeopleRenderer';
import { PeopleGroup } from '../../src/people/PlacePeople';
import { needsRedress, outOfView, wornFor } from '../../src/people/wardrobe';
import { ultraOutfit } from '../../src/people/ultra/ultraLook';

const outer = (l: PersonLook) => l.outfit.top === 'jacket' || l.outfit.top === 'coat';
const share = (w: DressWeather, f: (l: PersonLook) => boolean) => { let n = 0; for (let i = 0; i < 4000; i++) if (f(generatePerson(i, w))) n++; return n / 40; };

describe('oblečení podle teploty', () => {
  it('při červnovém ochlazení na nulu nezůstane úředník v košili', () => {
    const hot = { temp: 25, month: 6 }, cold = { temp: 0, month: 6 };
    expect(needsRedress(wornFor(hot), cold)).toBe(true);
    // Semínko 29 losuje v chladu svetr. Společenský střih ho dřív změnil na košili.
    for (const why of ['office', 'evening'] as const) {
      expect(outer(generatePerson(29, cold, undefined, 'local', why))).toBe(true);
    }
    expect(needsRedress(wornFor(cold), cold)).toBe(false);
  });
  it('v mrazu mají všichni bundu nebo kabát, v 10 °C většina, v 25 °C nikdo', () => {
    const frost = { temp: 0, month: 1 }, cool = { temp: 10, month: 10 }, hot = { temp: 25, month: 6 };
    expect(share(frost, outer)).toBeGreaterThan(97);
    expect(share(cool, outer)).toBeGreaterThan(60); expect(share(cool, outer)).toBeLessThan(90);
    expect(share(hot, outer)).toBeLessThan(3);
    const short = (l: PersonLook) => l.outfit.bottom === 'shorts' || l.outfit.bottom === 'dress';
    expect(share(frost, short)).toBe(0); expect(share(cool, short)).toBe(0); expect(share(hot, short)).toBeGreaterThan(25);
    expect(share(frost, (l) => l.outfit.bottom === 'trousers')).toBeGreaterThan(90);
    const hat = (l: PersonLook) => l.outfit.winter;
    expect(share(frost, hat)).toBeGreaterThan(40); expect(share(cool, hat)).toBeLessThan(5); expect(share(hot, hat)).toBe(0);
  });
  it('v prosinci a při sněhu jsou bez výjimky všichni v bundě nebo kabátu, dlouhých kalhotách a většina má čepici nebo šálu', () => {
    const winters: DressWeather[] = [{ temp: 10, month: 12 }, { temp: 3, month: 12, rain: 0.6 }, { temp: -8, month: 12, snow: 1 }, { temp: 2, month: 3, snow: 0.3 }, { temp: 4, month: 2, snowCover: 0.6 }];
    for (const w of winters) {
      expect(deepWinter(w)).toBe(true);
      const kinds = new Set<string>(); let warm = 0;
      for (let i = 0; i < 3000; i++) for (const l of [generatePerson(i, w, undefined, i % 2 ? 'centre' : 'local'), generateWorker(i, w)]) {
        const parts = cutParts(l.cut);
        kinds.add(BODIES[l.body].kind); if (l.wear!.head || l.wear!.scarf !== null) warm++;
        if (!outer(l) || l.outfit.bottom !== 'trousers' || l.outfit.winter !== parts.cap || parts.skirt) throw new Error(`semínko ${i}: ${JSON.stringify(l.outfit)}`);
      }
      expect(kinds.size).toBe(3); expect(warm / 6000).toBeGreaterThan(0.75);
    }
    expect(deepWinter({ temp: -3, month: 1 })).toBe(false); expect(deepWinter({ temp: 21, month: 12, indoors: true })).toBe(false);
    expect(needsRedress(wornFor({ temp: 1, month: 11 }), { temp: 1, month: 12 })).toBe(true);
    expect(needsRedress(wornFor({ temp: 9, month: 12 }), { temp: -5, month: 12, snow: 1 })).toBe(false);
    expect(needsRedress(wornFor({ temp: 0, month: 12 }), { temp: 0, month: 1 })).toBe(true);
  });
  it('zimní dav je pestrý: bundy i kabáty a barvy bez převahy jediné', () => {
    const looks = Array.from({ length: 4000 }, (_, i) => generatePerson(i, { temp: 0, month: 12 }));
    const top = (n: number) => { const c = new Map<number, number>(); for (const l of looks) c.set(l.palette[n], (c.get(l.palette[n]) ?? 0) + 1); return c; };
    for (const part of [PART.TOP, PART.ACCENT]) { expect(top(part).size).toBeGreaterThan(13); expect(Math.max(...top(part).values()) / looks.length).toBeLessThan(0.12); }
    const coats = looks.filter((l) => l.outfit.top === 'coat').length / looks.length;
    expect(coats).toBeGreaterThan(0.3); expect(coats).toBeLessThan(0.7);
  });
  it('hráč: v zimě se přestrojí jen výchozí vzhled, vlastní volba zůstane', () => {
    const def = sanitizeLook(undefined), own = { ...def, top: 0x2f6fb0 };
    expect(wornLook(def, true).cut).toBe('coat-winter');
    expect(wornLook(def, true, true)).toEqual({ ...wornLook(def, true), cut: 'jacket-winter' }); // na běžkách bunda
    expect(wornLook(def, false, true).cut).toBe('jacket-winter'); expect(wornLook(own, true, true)).toBe(own);
    expect(wornLook(def, false)).toBe(def); expect(wornLook(own, true)).toBe(own);
    expect(def).toEqual(DEFAULT_LOOK);
  });
  it('převlékne až znatelná změna pocitové teploty, i déšť a sníh', () => {
    const worn = wornFor({ temp: 24, month: 6 });
    expect(needsRedress(worn, { temp: 22, month: 6 })).toBe(false);
    expect(needsRedress(worn, { temp: 15, month: 6 })).toBe(true);
    expect(needsRedress(worn, { temp: 24, month: 6, rain: 1 })).toBe(true);
    // začátek deště stačí i za stejné teploty a v prosinci, mrholení ne
    for (const month of [6, 11, 12]) { expect(needsRedress(wornFor({ temp: 8, month }), { temp: 8, month, rain: 0.4 })).toBe(true); expect(needsRedress(wornFor({ temp: 8, month }), { temp: 8, month, rain: 0.2 })).toBe(false); }
    // déšť nevyruší ani souběžná změna teploty, sucho, déšť a hluboká zima se nepřekryjí
    for (const month of [1, 6, 11, 12]) for (let a = -20; a <= 38; a += 2) for (let b = -20; b <= 38; b += 2) for (const rain of [0.35, 0.6, 1]) {
      expect(needsRedress(wornFor({ temp: a, month }), { temp: b, month, rain })).toBe(true); expect(needsRedress(wornFor({ temp: a, month, rain }), { temp: b, month })).toBe(true);
      expect(needsRedress(wornFor({ temp: a, month: 11, rain }), { temp: b, month: 12 })).toBe(true);
    }
    expect(needsRedress(wornFor({ temp: 6, month: 11 }), { temp: 4, month: 11, snow: 0.8 })).toBe(true);
  });
  it('mimo záběr hned, v záběru až po odvrácení; po skoku v čase všichni a tělo i místo zůstanou', () => {
    const people = new PeopleRenderer({ capacity: 16 }), cam = new PerspectiveCamera(50, 16 / 9, 0.1, 500);
    let w: DressWeather = { temp: 25, month: 6 };
    const g = new PeopleGroup(people, () => w); g.seasonal = true;
    cam.position.set(0, 1.7, 0); cam.lookAt(0, 1.7, 10); people.update(0.1, cam);
    const front = g.spawn({ seed: 5, x: 0, z: 10, kind: 'adult' }), back = g.spawn({ seed: 6, x: 0, z: -10, kind: 'adult', uniform: 0x123456 });
    expect(outOfView(cam)(0, 0, 10)).toBe(false); expect(outOfView(cam)(0, 0, -10)).toBe(true); expect(outOfView(null)(0, 0, 10)).toBe(true);
    const old = front.look, body = back.look.body;
    w = { temp: 0, month: 12 };
    g.update(1.1);
    expect(front.look).toBe(old);
    expect(outer(back.look)).toBe(true); expect(back.look.body).toBe(body); expect(back.look.palette).toContain(0x123456); expect([back.x, back.z]).toEqual([0, -10]);
    cam.lookAt(0, 1.7, -10); people.update(0.1, cam); g.update(1.1);
    expect(outer(front.look)).toBe(true);
    w = { temp: 25, month: 6, jumped: true };
    g.update(0.3); g.update(0.3);
    expect(outer(front.look) || outer(back.look)).toBe(false);
    // skupina s pevnou teplotou (interiér) se nepřevléká
    const inside = new PeopleGroup(people, () => w), p = inside.spawn({ seed: 9, x: 0, z: 50 }), look = p.look;
    w = { temp: -5, month: 1, jumped: true }; inside.update(2);
    expect(p.look).toBe(look);
    people.dispose();
  });
  it('krempu má jednoduchá postava, jen když klobouk nosí i podrobná', () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 6000; seed++) {
      const p = generatePerson(seed, { temp: 0, month: 12 });
      if (!p.outfit.winter || !BODIES[p.body].hat) continue;
      const brim = !cutParts(p.cut).noHat;
      expect(brim).toBe(p.wear!.head === 'hat');
      expect(ultraOutfit(p.arch, undefined, p.palette, false, p.wear).garments.includes('hat')).toBe(brim);
      seen.add(String(p.wear!.head));
    }
    for (const head of ['hat', 'flatcap', 'beanie', 'trapper', 'null']) expect(seen).toContain(head);
  });
});

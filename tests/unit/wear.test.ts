import { preparedTest } from '../lib/preparedTest';
import { describe, expect, it } from 'vitest';
import { BODIES, cutParts } from '../../src/people/archetypes';
import { COUNTRY_LOOKS, SLEEVE_TONES, bodyOf, distinguishNeighbours, generatePerson, type DressWeather, type PersonLook, type VisitorCountry } from '../../src/people/generator';
import { similarFaces } from '../../src/people/features';
import { VISITOR_ORIGINS } from '../../src/data/visitorOrigins';
import { PART } from '../../src/people/rig';
import { FABRIC_COLORS, KNIT, KNIT_VIVID, VIVID_KNIT_SHARE, occasionAt, type Occasion } from '../../src/people/wear';
import { personFeatures } from '../../src/people/ultra/UltraCrowd';
import { KITS, tradeGear } from '../../src/people/workwear';
import { pedOccasion, STAGES } from '../../src/city/occasions';
import { riderBodies, riderSeeds } from '../../src/transit/riderLooks';

const JAN: DressWeather = { temp: 0, month: 1 }, APR = { temp: 13, month: 4 }, JUL = { temp: 27, month: 7 }, OCT = { temp: 10, month: 10 };
const crowd = (w: DressWeather, n = 3000, why?: Occasion) => Array.from({ length: n }, (_, i) => generatePerson(i * 7919, w, undefined, 'local', why));
const share = <T>(a: readonly T[], f: (v: T) => boolean) => a.filter(f).length / a.length;
/** vše, co je na člověku z ulice vidět */
const seen = (l: PersonLook) => { const w = l.wear!; return JSON.stringify([l.arch, l.scale.toFixed(2), l.palette.slice(0, 10), w.fabric, w.pattern, w.under, w.trousers, w.head, w.headColor, w.scarf, w.bag, w.bagColor, w.sunglasses]); };

describe('osobní styl', () => {
  it('stejné semínko a počasí = stejný člověk; jiné počasí nemění tělo, tašku ani kalhoty', () => {
    for (let i = 0; i < 500; i++) {
      const a = generatePerson(i, JAN), b = generatePerson(i, JUL);
      expect(generatePerson(i, JAN)).toEqual(a);
      expect([b.body, b.scale, b.wear!.bag, b.wear!.bagColor]).toEqual([a.body, a.scale, a.wear!.bag, a.wear!.bagColor]);
      if (b.wear!.trousers !== 'linen') expect(b.wear!.trousers).toBe(a.wear!.trousers);
    }
  });
  it('v mrazu je svršek skoro vždy zapnutý, na jaře většinou ne', () => {
    const closed = (w: typeof JAN) => { const l = Array.from({ length: 3000 }, (_, i) => generatePerson(i, w)).filter((p) => p.outfit.top === 'jacket' || p.outfit.top === 'coat'); return share(l, (p) => p.wear!.closed); };
    expect(closed(JAN)).toBeGreaterThan(0.8);
    expect(closed({ temp: 14, month: 4 } as typeof JAN)).toBeLessThan(0.4);
    for (let i = 0; i < 500; i++) { const p = generatePerson(i, JUL); if (p.outfit.top === 'tshirt') expect(p.wear!.closed).toBe(false); }
  });
  it('boty a ponožky odpovídají počasí', () => {
    const jan = Array.from({ length: 3000 }, (_, i) => generatePerson(i, JAN)), jul = Array.from({ length: 3000 }, (_, i) => generatePerson(i, JUL)), rain = Array.from({ length: 3000 }, (_, i) => generatePerson(i, { temp: 9, month: 10, rain: 0.8 }));
    expect(jan.every((p) => p.wear!.shoes !== 'sandal' && p.wear!.shoes !== 'wellies' && !p.wear!.tank && p.wear!.trousers !== 'linen')).toBe(true);
    expect(share(jan, (p) => p.wear!.shoes === 'boot')).toBeGreaterThan(0.5);
    expect(jul.every((p) => p.wear!.shoes !== 'boot' && p.wear!.shoes !== 'wellies')).toBe(true);
    expect(jul.filter((p) => p.wear!.shoes === 'sandal').every((p) => p.palette[PART.SHIN] === p.palette[PART.SKIN])).toBe(true);
    // vysoké ponožky ke kraťasům a sukním jsou v létě menšina
    expect(share(jul.filter((p) => p.palette[PART.SHIN] === p.palette[PART.SKIN]), (p) => p.wear!.sock === 'crew')).toBeLessThan(0.2);
    const wellies = share(rain, (p) => p.wear!.shoes === 'wellies');
    expect(wellies).toBeGreaterThan(0.05); expect(wellies).toBeLessThan(0.25);
  });
  it('mezi 3 000 lidmi se v žádném období neopakuje stejný člověk', () => {
    for (const w of [JAN, APR, JUL, OCT, { temp: 0, month: 12, snow: 0.5 }]) expect(new Set(crowd(w).map(seen)).size).toBeGreaterThan(2995);
  });
  it('pod bundou není všude stejná proužkovaná košile', () => {
    for (const w of [JAN, OCT]) {
      const outer = crowd(w).filter((l) => l.outfit.top === 'jacket' || l.outfit.top === 'coat');
      expect(share(outer, (l) => l.wear!.under.kind === 'shirt' && l.wear!.under.pattern === 'stripe')).toBeLessThan(0.15);
      expect(share(outer, (l) => l.wear!.under.kind === 'turtleneck' && BODIES[l.body].kind === 'child')).toBe(0);
      for (const k of ['tshirt', 'shirt', 'sweater'] as const) expect(share(outer, (l) => l.wear!.under.kind === k)).toBeGreaterThan(0.08);
    }
  });
  it('čepice a šála jsou tlumené, výrazná jen občas a soupravu má menšina', () => {
    const knit = crowd({ temp: 0, month: 12 }).filter((l) => l.wear!.head === 'beanie' || l.wear!.head === 'pom');
    const vivid = share(knit, (l) => KNIT_VIVID.includes(l.wear!.headColor));
    expect(vivid).toBeGreaterThan(VIVID_KNIT_SHARE - 0.03); expect(vivid).toBeLessThan(VIVID_KNIT_SHARE + 0.03);
    expect(knit.every((l) => KNIT_VIVID.includes(l.wear!.headColor) || KNIT.includes(l.wear!.headColor))).toBe(true);
    expect(share(knit, (l) => l.wear!.scarf === l.wear!.headColor)).toBeLessThan(0.3);
    // místo chybějící šály je límec v barvě svršku
    expect(share(knit, (l) => l.palette[PART.SPARE] === (l.wear!.scarf ?? l.palette[PART.TOP]))).toBe(1);
  });
  it('v prosinci je část lidí bez čepice nebo bez šály a čepice mají různé tvary', () => {
    const c = crowd({ temp: 1, month: 12 }, 6000), kinds = new Set(c.map((l) => l.wear!.head));
    for (const k of ['beanie', 'pom', 'slouch', 'beret', 'flatcap', 'trapper', 'headband', 'cap', 'hat', 'hood', 'parka', null] as const) expect(kinds).toContain(k);
    const head = share(c, (l) => l.wear!.head !== null), neck = share(c, (l) => l.wear!.scarf !== null);
    expect(head).toBeGreaterThan(0.55); expect(head).toBeLessThan(0.85); expect(neck).toBeGreaterThan(0.5); expect(neck).toBeLessThan(0.8);
    expect(share(c, (l) => l.wear!.head !== null && l.wear!.scarf !== null)).toBeLessThan(0.62);
    expect(share(c, (l) => l.wear!.head === 'beanie')).toBeLessThan(0.45);
    // jednoduchá postava má bez čepice hlavu v barvě vlasů
    for (const l of c) if (l.outfit.winter && !l.wear!.head) expect(l.palette[PART.ACCENT]).toBe(l.palette[PART.HAIR]);
  });
  it('barva čepice a šály se s teplotou, sněhem ani ve voze nemění', () => {
    const days = [{ temp: -4 }, { temp: 1 }, { temp: 1, snow: 0.5 }, { temp: 5 }, { temp: 1, sheltered: true }].map((w) => ({ month: 1, ...w }));
    for (let seed = 0; seed < 1500; seed++) {
      const worn = days.map((d) => generatePerson(seed, d).wear!), own = worn.filter((w) => w.head && w.head !== 'hood' && w.head !== 'parka');
      expect(new Set(worn.flatMap((w) => w.scarf ?? [])).size).toBeLessThan(2);
      expect(new Set(own.filter((w) => w.head === own[0].head).map((w) => w.headColor)).size).toBeLessThan(2);
    }
  });
  it('odlišné rukávy bundy jsou jen tmavé neutrální', () => {
    const two = [JAN, OCT, { temp: 1, month: 12 }].flatMap((w) => crowd(w)).filter((l) => l.outfit.top === 'jacket' && l.wear!.fabric !== 'leather' && l.palette[PART.SLEEVE] !== l.palette[PART.TOP]);
    expect(two.length).toBeGreaterThan(200);
    for (const l of two) expect(SLEEVE_TONES).toContain(l.palette[PART.SLEEVE]);
  });
  it('ve voze si část lidí sundá čepici a šálu, bunda zůstane', () => {
    const w = { temp: 0, month: 12 }, out = crowd(w), inside = crowd({ ...w, sheltered: true });
    const caps = (a: PersonLook[]) => share(a, (l) => l.wear!.head !== null), scarves = (a: PersonLook[]) => share(a, (l) => l.wear!.scarf !== null);
    expect(caps(inside)).toBeLessThan(caps(out) * 0.62); expect(scarves(inside)).toBeLessThan(scarves(out) * 0.85); expect(caps(inside)).toBeGreaterThan(0.2);
    // pod střechou nikdo nic nepřidá a co si nechá, je stejné
    inside.forEach((l, i) => { const a = l.wear!, b = out[i].wear!; if (a.head) expect(b.head === 'hood' || b.head === 'parka' || b.head === a.head).toBe(true); if (a.scarf !== null) expect(a.scarf).toBe(b.scarf); });
    inside.forEach((l, i) => { expect(l.outfit.top).toBe(out[i].outfit.top); expect(l.palette[PART.TOP]).toBe(out[i].palette[PART.TOP]); expect(l.wear!.gloves).toBeNull(); });
  });
  describe('uvnitř se lidé oblékají podle ročního období venku: v zimě dlouhý rukáv a svetr, v létě beze změny', () => {
    const room = (month: number, more: Partial<DressWeather> = {}, why?: Occasion) => crowd({ temp: 21, indoors: true, month, ...more }, 3000, why);
    const top = (l: PersonLook) => l.outfit.top, outer = (l: PersonLook) => top(l) === 'jacket' || top(l) === 'coat';
    let december: PersonLook[];
    const winter = () => december ??= room(12);
    it.each([11, 12, 1, 2, 3])('zimní oblečení v měsíci %i', month => {
      const people = month === 12 ? winter() : room(month);
      for (const l of people) {
        expect(top(l)).not.toBe('tshirt'); expect(['shorts', 'dress']).not.toContain(l.outfit.bottom); expect(l.outfit.winter).toBe(false);
        expect(l.palette[PART.SLEEVE]).not.toBe(l.palette[PART.SKIN]); expect(l.palette[PART.SHIN]).not.toBe(l.palette[PART.SKIN]);
        expect(l.wear).toMatchObject({ head: null, gloves: null, closed: false, tank: false }); expect(['sandal', 'wellies']).not.toContain(l.wear!.shoes);
      }
      expect(share(people, (l) => top(l) === 'sweater')).toBeGreaterThan(0.35);
      expect(share(people, outer)).toBeGreaterThan(0.1); expect(share(people, outer)).toBeLessThan(0.25);
      expect(share(room(month, { staff: true }), outer)).toBe(0);
    });
    it('letní a podzimní oblečení, postava a úbor podle činnosti', () => {
      const july = room(7);
      expect(share(july, (l) => top(l) === 'tshirt')).toBeGreaterThan(0.4);
      expect(share(room(10), (l) => top(l) === 'tshirt')).toBeLessThan(0.2);
      // stejný člověk; v kanceláři ani v pracovním ho měsíc nesvlékne, běžec v hale zůstává v tričku
      winter().forEach((l, i) => expect([l.body, l.scale]).toEqual([july[i].body, july[i].scale]));
      for (const why of ['office', 'work'] as const) expect(share(room(12, {}, why), (l) => top(l) === 'tshirt')).toBe(0);
      expect(share(room(12, {}, 'run').filter((l) => l.wear!.occasion === 'run'), (l) => top(l) === 'tshirt')).toBe(1);
    });
  });
  it.each([
    { temp: 3, month: 12, rain: 0.6 }, { temp: 2, month: 1, rain: 0.5 },
    { temp: 10, month: 10, rain: 0.8 }, { temp: 17, month: 6, rain: 0.8 },
  ])('kdo za deště nemá deštník, má skoro vždy bundu s kapucí, i v zimě a jako jednoduchá postava (měsíc $month)', w => {
    const hooded = (l: PersonLook) => l.wear!.head === 'hood' || l.wear!.head === 'parka', formal = ['office', 'evening'];
    const wet = crowd({ ...w, umbrella: false }), dry = crowd(w), held = crowd({ ...w, umbrella: true });
    expect(share(wet, hooded)).toBeGreaterThan(0.85); expect(share(wet, hooded)).toBeLessThan(0.96);
    expect(held).toEqual(dry); // kdo deštník má, vypadá jako dosud
    for (const [i, l] of wet.entries()) {
      expect([l.body, l.scale, l.palette[PART.SKIN], l.wear!.bag]).toEqual([dry[i].body, dry[i].scale, dry[i].palette[PART.SKIN], dry[i].wear!.bag]);
      if (hooded(l)) { expect(l.palette[PART.ACCENT]).toBe(l.palette[PART.TOP]); expect(cutParts(l.cut).cap).toBe(true); }
    }
    for (const why of ['work', 'school'] as const) for (const l of crowd({ ...w, umbrella: false }, 600, why)) if (hooded(l)) expect(l.wear!.headColor).toBe(l.palette[PART.TOP]);
    for (const why of formal as Occasion[]) for (const l of crowd({ ...w, umbrella: false }, 600, why)) if (l.outfit.top === 'coat') expect(hooded(l)).toBe(false);
  });
  it('bez deštníku v suchu, pod střechou a v horkém dešti se nic nemění', () => {
    for (const w of [OCT, { ...OCT, rain: 0.8, sheltered: true }, { temp: 21, month: 12, rain: 0.8, indoors: true }]) expect(crowd({ ...w, umbrella: false }, 800)).toEqual(crowd(w, 800));
    expect(share(crowd({ temp: 29, month: 7, rain: 0.8, umbrella: false }), (l) => l.outfit.top === 'jacket')).toBeLessThan(0.1);
  });
  it('sluneční brýle a slamáky jen v létě za slunce, rukavice jen v zimě, na podzim bez deště kapuce výjimečně', () => {
    const glasses = (w: DressWeather) => share(crowd(w), (l) => l.wear!.sunglasses);
    expect(glasses(JUL)).toBeGreaterThan(0.12); expect(glasses(JUL)).toBeLessThan(0.35);
    for (const w of [JAN, { ...JUL, sun: false }, { ...JUL, rain: 0.6 }, { ...JUL, indoors: true }]) expect(glasses(w)).toBe(0);
    expect(share(crowd(JUL), (l) => l.wear!.gloves !== null)).toBe(0); expect(share(crowd(JAN), (l) => l.wear!.gloves !== null)).toBeGreaterThan(0.2);
    expect(share(crowd(OCT), (l) => l.wear!.head === 'hood')).toBeLessThan(0.01); expect(share(crowd({ ...OCT, rain: 0.8 }), (l) => l.wear!.head === 'hood')).toBeGreaterThan(0.15);
    expect(share(crowd(JAN), (l) => l.wear!.head === 'straw')).toBe(0);
  });
  describe('rukavice podle počasí', () => {
    const frost = { temp: -12, month: 1 };
    const hasGloves = (l: PersonLook) => l.wear!.gloves !== null;
    const january = new Map<number, number>();
    let frostShares: { all: number; children: number } | undefined;
    const inFrost = () => {
      if (!frostShares) {
        const people = crowd(frost, 6000);
        frostShares = {
          all: share(people, hasGloves),
          children: share(people.filter((l) => BODIES[l.body].kind === 'child'), hasGloves),
        };
      }
      return frostShares;
    };
    const januaryShare = (temp: number) => {
      if (temp === frost.temp) return inFrost().all;
      const known = january.get(temp);
      if (known !== undefined) return known;
      const result = share(crowd({ temp, month: 1 }, 6000), hasGloves);
      january.set(temp, result);
      return result;
    };

    it('v silném mrazu mají rukavice skoro všechny děti', () => {
      expect(inFrost().children).toBeGreaterThan(0.95);
    });
    it('v silném mrazu má rukavice velká většina lidí', () => {
      expect(januaryShare(frost.temp)).toBeGreaterThan(0.85);
    });
    it('v prosinci se sněhem mají v silném mrazu rukavice skoro všechny děti', () => {
      const children = crowd({ temp: -12, month: 12, snowCover: 1 }, 6000).filter((l) => BODIES[l.body].kind === 'child');
      expect(share(children, hasGloves)).toBeGreaterThan(0.95);
    });
    it('kolem nuly má rukavice většina lidí', () => {
      expect(januaryShare(0)).toBeGreaterThan(0.5);
      expect(januaryShare(0)).toBeLessThan(0.8);
    });
    it('při osmi stupních mají rukavice jen někteří', () => {
      expect(januaryShare(8)).toBeLessThan(0.15);
    });
    it.each([
      { label: 'v létě', weather: JUL },
      { label: 'uvnitř', weather: { ...frost, indoors: true } },
      { label: 'pod přístřeškem', weather: { ...frost, sheltered: true } },
    ])('$label nemá rukavice nikdo', ({ weather }) => {
      expect(share(crowd(weather, 6000), hasGloves)).toBe(0);
    });
    it.each(Array.from({ length: 21 }, (_, i) => frost.temp + i))('podíl rukavic při %i °C nevyskočí', (temp) => {
      const last = temp === frost.temp ? 1 : januaryShare(temp - 1);
      expect(januaryShare(temp)).toBeLessThan(last + 0.04);
    });
  });
  it('oblečení přibývá s chladem plynule, ne skokem', () => {
    let last = 1;
    for (let temp = -2; temp <= 28; temp++) {
      const outer = share(crowd({ temp, month: 5 }, 1500), (l) => l.outfit.top === 'jacket' || l.outfit.top === 'coat');
      expect(outer).toBeLessThan(last + 0.03); expect(last - outer).toBeLessThan(0.3);
      last = outer;
    }
    expect(last).toBeLessThan(0.02);
  });
  it('džínovina a kůže mají své barvy', () => {
    const l = crowd(OCT).filter((p) => p.wear!.fabric === 'denim' || p.wear!.fabric === 'leather');
    expect(l.length).toBeGreaterThan(100);
    for (const p of l) expect(FABRIC_COLORS[p.wear!.fabric]).toContain(p.palette[PART.TOP]);
  });
  it('příležitost mění oblečení: kancelář bez kraťasů, běžci bez kabátu, večer šaty, tělo zůstává', () => {
    const base = crowd(JUL);
    for (const why of ['office', 'evening', 'run', 'tourist'] as const) crowd(JUL, 3000, why).forEach((l, i) => expect(l.body).toBe(base[i].body));
    const adult = (l: PersonLook) => BODIES[l.body].kind === 'adult', grown = (l: PersonLook) => BODIES[l.body].kind !== 'child';
    expect(share(crowd(JUL, 3000, 'office').filter(grown), (l) => l.outfit.bottom === 'shorts')).toBe(0);
    expect(share(crowd(OCT, 3000, 'run').filter(adult), (l) => l.outfit.top === 'coat' || l.outfit.bottom === 'skirt' || l.wear!.bag !== null)).toBe(0);
    // v chladu běží v mikině na zip, bundu ani šálu nikdo z nich nemá
    const cold = crowd({ temp: 0, month: 1 }, 3000, 'run').filter((l) => l.wear!.occasion === 'run');
    expect(share(cold, (l) => l.outfit.top === 'sweater' && l.wear!.hoodie === 'zip' && l.wear!.scarf === null)).toBe(1);
    const dress = (why?: Occasion) => share(crowd(JUL, 3000, why).filter((l) => adult(l) && BODIES[l.body].female), (l) => l.outfit.bottom === 'dress' || l.outfit.bottom === 'skirt');
    expect(dress('evening')).toBeGreaterThan(dress() + 0.1);
    expect(share(crowd(JUL, 3000, 'tourist'), (l) => l.wear!.bag !== null)).toBeGreaterThan(share(base, (l) => l.wear!.bag !== null) + 0.2);
  });
  it('sousedé nemají stejný svršek ani čepici', () => {
    const placed: { x: number; z: number; look: PersonLook }[] = [];
    for (let i = 0; i < 8; i++) placed.push({ x: i * 0.8, z: 0, look: distinguishNeighbours(generatePerson(900 + i, { temp: 0, month: 12 }), i * 0.8, 0, placed) });
    expect(new Set(placed.map((p) => p.look.palette[PART.TOP])).size).toBe(8);
    const caps = placed.filter((p) => ['beanie', 'pom', 'slouch', 'beret'].includes(p.look.wear!.head ?? '')).map((p) => p.look.wear!.headColor).filter((c) => KNIT.includes(c));
    expect(new Set(caps).size).toBe(caps.length);
  });
});

describe('hosté podle země a podobné tváře', () => {
  const from = (country?: VisitorCountry) => Array.from({ length: 3000 }, (_, i) => generatePerson(i, JUL, undefined, 'centre', 'tourist', country));
  it('země mění jen pleť, vlasy a oči; bez záznamu nic', () => {
    const plain = from(), other = from('other'), korea = from('south-korea');
    expect(other).toEqual(plain);
    korea.forEach((l, i) => {
      expect([l.arch, l.scale, l.outfit, l.palette[PART.TOP], l.palette[PART.BOTTOM]]).toEqual([plain[i].arch, plain[i].scale, plain[i].outfit, plain[i].palette[PART.TOP], plain[i].palette[PART.BOTTOM]]);
    });
    const young = korea.filter((l) => BODIES[l.body].kind === 'adult'), dark = (l: PersonLook) => [0x1f1610, 0x2e2018].includes(l.palette[PART.HAIR]);
    expect(share(young, dark)).toBeGreaterThan(0.8); expect(share(from('poland').filter((l) => BODIES[l.body].kind === 'adult'), dark)).toBeLessThan(0.3);
  });
  it('každá země zůstane rozmanitá a váhy dávají 100 %', () => {
    for (const [id, w] of Object.entries(COUNTRY_LOOKS)) {
      for (const list of [w.skin, w.hair]) expect(Math.abs(list.reduce((a, b) => a + b, 0) - 100)).toBeLessThan(0.01);
      expect(VISITOR_ORIGINS.some((o) => o.id === id)).toBe(true);
      const l = from(id as VisitorCountry);
      expect(new Set(l.map((p) => p.palette[PART.SKIN])).size).toBeGreaterThan(3); expect(new Set(l.map((p) => p.palette[PART.HAIR])).size).toBeGreaterThan(4);
    }
  });
  preparedTest('podobné tváře: tentýž člověk vždy, náhodná dvojice málokdy, oblečení nerozhoduje', 4, function* () {
    const a = from().slice(0, 400);
    yield;
    a.forEach((l, i) => expect(similarFaces(l, generatePerson(i, JAN, undefined, 'centre'))).toBe(true));
    let same = 0, n = 0;
    for (let i = 0; i < a.length; i++) {
      // dvojic přibývá s druhou mocninou, tři díly jsou podobně velké
      if (i === 0 || i === 230 || i === 325) yield;
      for (let j = 0; j < i; j++) { n++; if (similarFaces(a[i], a[j])) same++; expect(similarFaces(a[j], a[i])).toBe(similarFaces(a[i], a[j])); }
    }
    expect(same).toBeGreaterThan(0); expect(same / n).toBeLessThan(0.02);
  });
});

describe('místo a důvod cesty', () => {
  const now = { park: false, royal: false, core: true, running: false, dayOff: false, hour: 20 };
  const mix = (x: number, z: number, p: typeof now, why: Occasion) => share(Array.from({ length: 3000 }, (_, i) => pedOccasion(i, x, z, p)), (o) => o === why);
  it('večer u divadla společensky, ráno a jinde ne', () => {
    const [x, z] = STAGES[0];
    expect(mix(x, z, now, 'evening')).toBeGreaterThan(0.5);
    expect(mix(x, z, { ...now, hour: 11 }, 'evening')).toBe(0); expect(mix(x + 900, z - 900, now, 'evening')).toBe(0);
  });
  it('kanceláře jen v pracovní dobu všedního dne, hosté na Královské cestě', () => {
    const day = { ...now, hour: 10 };
    expect(mix(3000, 3000, day, 'office')).toBeGreaterThan(0.25); expect(mix(3000, 3000, { ...day, dayOff: true }, 'office')).toBe(0);
    expect(mix(3000, 3000, { ...day, royal: true }, 'tourist')).toBeGreaterThan(0.5);
    expect(mix(3000, 3000, { ...day, park: true }, 'park')).toBeGreaterThan(0.8);
    expect(occasionAt({ running: true, hour: 7 }, 5)).toBe('run');
  });
});

describe('tatáž osoba po celý rok', () => {
  it('pleť, vlasy, oči, účes, tvář, vousy i dioptrické brýle nezávisí na počasí ani důvodu cesty', () => {
    const face = (l: PersonLook) => { const f = personFeatures(l.arch, l.scale, l.palette); return { body: l.body, scale: l.scale, self: [PART.SKIN, PART.HAIR, PART.FACE].map((k) => l.palette[k]), hair: f.hair, face: f.face }; };
    for (let i = 0; i < 400; i++) {
      const a = face(generatePerson(i * 7919, JAN));
      for (const w of [APR, JUL, OCT, { temp: 8, rain: 0.8, month: 4 }]) for (const why of ['everyday', 'evening', 'run', 'bathe'] as const) expect(face(generatePerson(i * 7919, w, undefined, 'local', why))).toEqual(a);
    }
  });
});

describe('vlasy při běhu', () => {
  it('dlouhé vlasy jsou v culíku, ostatní účesy a tvář zůstanou', () => {
    let tied = 0;
    for (let i = 0; i < 600; i++) for (const w of [JAN, JUL]) {
      const on = (why: 'run' | 'everyday') => { const l = generatePerson(i * 7919, w, 'adult', 'local', why); // klobouk mění účes také, základ je proto bez něj
        return personFeatures(l.arch, l.scale, l.palette, { ...l.wear!, head: why === 'run' ? l.wear!.head : null }); };
      const run = on('run'), usual = on('everyday');
      expect(run.hair).toBe(usual.hair === 'long' ? 'ponytail' : usual.hair);
      expect({ ...run.face, hairLength: 0, glasses: null }).toEqual({ ...usual.face, hairLength: 0, glasses: null });
      if (usual.hair === 'long') { tied++; expect(run.face.hairLength).toBe(0); }
    }
    expect(tied).toBeGreaterThan(100);
  });
});

describe('cestující v metru', () => {
  it('už prvních 24 lidí odpovídá složení obyvatel', () => {
    const total = BODIES.reduce((s, b) => s + b.weight, 0);
    for (let s = 0; s < 40; s++) {
      const got = riderBodies(24, s * 977);
      BODIES.forEach((b, k) => expect(Math.abs(got.filter((x) => x === k).length - (b.weight / total) * 24)).toBeLessThan(1.6));
      expect(riderSeeds(24, s * 977).map(bodyOf)).toEqual(got);
    }
  });
});

describe('pracovní oděvy', () => {
  const NOV = { temp: 7, month: 11 }, DEEP = { temp: -4, month: 1 };
  preparedTest('jen dospělí, montérky mají jednu barvu, stavba a úklid reflexní pruhy', 2, function* () {
    const seen = new Map<string, number>();
    for (let seed = 0; seed < 3000; seed++) {
      if (seed === 1000 || seed === 2000) yield;
      for (const w of [JUL, NOV, DEEP]) {
        const p = generatePerson(seed, w, undefined, 'local', 'work'), trade = p.wear!.trade;
        expect(trade !== undefined).toBe(BODIES[p.body].kind === 'adult');
        if (!trade) { expect(p).toEqual(generatePerson(seed, w)); continue; }
        seen.set(trade, (seen.get(trade) ?? 0) + 1);
        expect(p.outfit.bottom).toBe('trousers'); expect(p.palette[PART.SHIN]).toBe(p.palette[PART.BOTTOM]);
        expect(KITS[trade].top).toContain(p.palette[PART.TOP]);
        if (trade === 'craft') expect(p.palette[PART.BOTTOM]).toBe(p.palette[PART.TOP]);
        expect(tradeGear(p.wear)?.hivis).toBe(trade === 'builder' || trade === 'cleaner' ? 'vest' : undefined);
        expect(generatePerson(seed, NOV, undefined, 'local', 'work').wear!.trade).toBe(trade);
      }
    }
    expect([...seen.keys()].sort()).toEqual(['builder', 'cleaner', 'craft', 'kitchen']);
  });
  it('ve všední den asi tři ze sta, o víkendu, večer a při běhu nikdo', () => {
    const share = (o: Parameters<typeof occasionAt>[0]) => { let n = 0; for (let i = 0; i < 20000; i++) if (occasionAt(o, i) === 'work') n++; return n / 20000; };
    expect(share({ hour: 10 })).toBeCloseTo(0.03, 2); expect(share({ hour: 10, core: true, royal: true })).toBeCloseTo(0.018, 2);
    for (const o of [{ hour: 10, dayOff: true }, { hour: 20 }, { hour: 10, park: true }, { hour: 10, running: true }]) expect(share(o)).toBe(0);
  });
});

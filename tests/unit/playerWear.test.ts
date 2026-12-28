import { describe, expect, it } from 'vitest';
import { cutsFor, DEFAULT_LOOK, hairFor, lookArch, lookPalette, PLAYER_BODIES, randomLook, sameLook, sanitizeLook, TOP_COLORS, wornLook, type PlayerLook } from '../../src/player/playerLook';
import { BEARDS, bottomsFor, footwearFor, hasPieces, HEADS, headsFor, outfitOf, patternsFor, PIECE_KEYS, playerFace, playerWear, sharedPieces, topColorsFor, TOPS, withBottom,
  bareHead, changeTop, withPieces, withTop, type HiddenBottom, type Top } from '../../src/player/playerWear';
import { heightCm, readTraits, stature, TRAITS, withTrait, writeTraits } from '../../src/player/playerTraits';
import { LookHistory } from '../../src/player/lookHistory';
import { wearCareerUniform } from '../../src/player/careerUniforms';
import { avatarOpts } from '../../src/player/Player';
import { ARCHETYPES, BODIES, cutParts } from '../../src/people/archetypes';
import { PART } from '../../src/people/rig';
import { mulberry32 } from '../../src/core/util';
import { LOOK_SHOTS, shotDistance, shotSide, turnTo, ZOOM } from '../../src/ui/lookView';
import { MAX_CONTROL_BYTES, PROTOCOL_VERSION } from '../../src/multiplayer/protocol.mjs';
// @ts-expect-error server společné procházky je čisté JS bez typů
import { LOOK_KEYS } from '../../server/spolu/room.mjs';

const base = (o: object = {}): PlayerLook => sanitizeLook({ ...DEFAULT_LOOK, ...o });
const cloth = (l: PlayerLook) => cutParts(ARCHETYPES[lookArch(l)].cut);

describe('oblečení hráče: uložení', () => {
  it('odkrytá hlava pro náhled účesu nechá zbytek oblečení, i u staršího vzhledu s čepicí ve střihu', () => {
    const old = base({ cut: 'coat-winter' }), shown = bareHead(old), was = outfitOf(old), now = outfitOf(shown);
    expect(was.head).not.toBeNull();
    expect(now).toEqual({ ...was, head: null, headColor: now.headColor });
    expect(bareHead(shown)).toBe(shown);
    expect(outfitOf(old).head).toBe(was.head);
  });

  it('starý vzhled nedostane žádné nové pole a kreslí se podle střihu', () => {
    for (const body of PLAYER_BODIES) for (const cut of cutsFor(body)) {
      const old = base({ body, cut });
      expect(Object.keys(old).sort()).toEqual(Object.keys(DEFAULT_LOOK).sort());
      expect(hasPieces(old)).toBe(false);
      expect(playerWear(old)).toBeUndefined();
      expect(avatarOpts(old).detail?.wear).toBeUndefined();
    }
    expect(playerWear(wornLook(DEFAULT_LOOK, true))).toBeUndefined();
  });

  it('zimní kabát výchozího vzhledu zůstane i po změně výšky a tváře, vlastní oblečení ne', () => {
    const own = base({ traits: 'k', eyes: 0x4a78a8, beard: 'short', glasses: 'round' });
    expect(wornLook(own, true)).toEqual({ ...wornLook(DEFAULT_LOOK, true), traits: 'k', eyes: 0x4a78a8, beard: 'short', glasses: 'round' });
    expect(wornLook(own, false)).toBe(own);
    for (const l of [base({ top: 0x123456 }), base({ footwear: 'boot' }), base({ skin: 0x6e4a32 })]) expect(wornLook(l, true)).toBe(l);
  });

  it('neznámé a poškozené hodnoty zahodí, platné zůstanou', () => {
    const l = base({ fabric: 'latex', head: 'mitre', footwear: 'boot', scarf: -1, gloves: -2, bagColor: 1.5, eyes: 0x4a78a8, underColor: '#fff', bag: ['backpack'], sock: null, cizi: 1 });
    expect(l).toEqual({ ...DEFAULT_LOOK, footwear: 'boot', scarf: -1, eyes: 0x4a78a8 });
    expect(sanitizeLook(JSON.parse(JSON.stringify(l)))).toEqual(l);
  });

  it('server společné procházky zná stejná pole a nejdelší vzhled se vejde i do úvodní zprávy s klíčem a jménem', () => {
    expect([...LOOK_KEYS].sort()).toEqual([...Object.keys(DEFAULT_LOOK), 'uniform', ...PIECE_KEYS].sort());
    const r = mulberry32(3);
    let max = 0;
    for (let i = 0; i < 2000; i++) {
      const l = randomLook(r), sent = sharedPieces(l);
      max = Math.max(max, new TextEncoder().encode(JSON.stringify({ type: 'hello', v: PROTOCOL_VERSION, room: 'f'.repeat(32), key: 'f'.repeat(64), name: 'ř'.repeat(24), look: sent })).length);
      // příjemce vidí totéž co odesílatel
      expect(lookPalette(sanitizeLook(sent))).toEqual(lookPalette(l));
      expect(lookArch(sanitizeLook(sent))).toBe(lookArch(l));
    }
    expect(max).toBeLessThan(MAX_CONTROL_BYTES);
  });

  it('stejnokroj neposílá ostatním kusy, které má hráč pod ním', () => {
    const l = wearCareerUniform(withPieces(withTop(base({ glasses: 'round' }), 'puffer'), { scarf: 0x123456 }), 'tram-summer');
    expect(playerWear(l)).toBeUndefined();
    const sent = sharedPieces(l);
    expect(sent.scarf).toBeUndefined();
    expect(sent.fabric).toBeUndefined();
    expect(sent.glasses).toBe('round');
  });
});

describe('oblečení hráče: kombinace', () => {
  it('každý svršek jde obléknout a zůstane tím, co hráč vybral', () => {
    for (const body of PLAYER_BODIES) for (const top of TOPS) {
      const l = withTop(base({ body }), top);
      expect(sanitizeLook(l)).toEqual(l);
      expect(outfitOf(l).top).toBe(top);
      expect(topColorsFor(l, TOP_COLORS)).toContain(l.top);
      for (const bottom of bottomsFor(l)) {
        const b = withBottom(l, bottom);
        expect(sanitizeLook(b)).toEqual(b);
        expect(outfitOf(b)).toMatchObject({ top, bottom });
        expect(cloth(b).skirt).toBe(['pencil', 'aline', 'midi'].includes(bottom));
      }
    }
  });

  it('nesmyslná kombinace se nenabídne ani neoblékne', () => {
    const tee = withTop(base(), 'tee'), coat = withTop(base({ body: 'woman' }), 'coat');
    expect(bottomsFor(tee)).not.toContain('midi');
    expect(bottomsFor(coat)).toEqual(['jeans', 'chino', 'linen']);
    expect(withBottom(coat, 'midi')).toBe(coat);
    expect(headsFor(tee)).not.toContain('hood');
    expect(headsFor(withTop(tee, 'shell'))).toEqual([...HEADS]);
    expect(footwearFor(tee)).not.toContain('sandal');
    expect(footwearFor(withBottom(tee, 'shorts'))).toContain('sandal');
    expect(patternsFor(coat)).toEqual([]);
    // uložená kapuce, šála a sandály počkají na oblečení, ke kterému patří
    const odd = base({ ...tee, head: 'hood', scarf: 0xff0000, footwear: 'sandal' });
    expect(playerWear(odd)).toMatchObject({ head: null, scarf: null, shoes: 'sneaker' });
    expect(playerWear(withBottom(withTop(odd, 'shell'), 'shorts'))).toMatchObject({ head: 'hood', scarf: 0xff0000, shoes: 'sandal' });
  });

  it('kabát sundá sukni i kraťasy', () => {
    const skirt = withBottom(withTop(base({ body: 'woman', legs: 'bare' }), 'shirt'), 'midi');
    expect(skirt.legs).toBe('bare');
    expect(outfitOf(withTop(skirt, 'coat'))).toMatchObject({ bottom: 'jeans', bare: false });
    expect(outfitOf(withTop(withBottom(base(), 'shorts'), 'coat')).bottom).toBe('jeans');
    expect(outfitOf(withTop(withBottom(base(), 'shorts'), 'shell')).bottom).toBe('shorts');
  });

  it('zimní střih se úpravou rozdělí, čepice a šála zůstanou, dokud je hráč nesundá', () => {
    const old = base({ cut: 'coat-winter', accent: 0xb02a2a });
    const l = withPieces(old, { footwear: 'boot' });
    expect(outfitOf(l)).toMatchObject({ top: 'coat', head: 'beanie', headColor: 0xb02a2a, scarf: 0xb02a2a, shoes: 'boot' });
    expect(cloth(l)).toMatchObject({ coat: true, cap: true, scarf: true });
    const bare = withPieces(l, { head: 'none', scarf: -1 });
    expect(outfitOf(bare)).toMatchObject({ head: null, scarf: null });
    expect(cloth(bare)).toMatchObject({ coat: true, cap: false, scarf: false });
    // bez čepice, jen se šálou: jednoduchá postava má místo čepice vlasy
    const scarf = withPieces(l, { head: 'none' });
    expect(lookPalette(scarf)[PART.ACCENT]).toBe(scarf.hairColor);
    expect(lookPalette(scarf)[PART.SPARE]).toBe(0xb02a2a);
  });

  it('odebrané pole ve vzhledu nezůstane', () => {
    expect(withPieces(base({ bag: 'backpack' }), { bag: undefined })).not.toHaveProperty('bag');
  });
});

describe('obličej hráče', () => {
  it('barva vlasů nemění rysy, vousy jen u mužů', () => {
    const a = playerFace(base({ hairColor: 0x1f1610 })), b = playerFace(base({ hairColor: 0xe0c890 }));
    expect({ ...a, stubble: 0 }).toEqual({ ...b, stubble: 0 });
    for (const beard of BEARDS) {
      const f = playerFace(base({ beard }));
      expect(f.beard).toBeGreaterThan(0);
      // nulová čelist v shaderu vypne i vousy
      expect(f.jaw).not.toBe(0);
      expect(playerFace(base({ body: 'woman', beard })).beard).toBe(playerFace(base({ body: 'woman' })).beard);
    }
  });

  it('oholenou hlavu nabídne jen mužům a barvu vlasů si pamatuje', () => {
    expect(hairFor('woman')).not.toContain('shaved');
    expect(base({ body: 'woman', hair: 'shaved' }).hair).toBe('long');
    const l = base({ hair: 'shaved' });
    expect(lookPalette(l)[PART.HAIR]).toBe(l.skin);
    expect(l.hairColor).toBe(DEFAULT_LOOK.hairColor);
  });
});

describe('náhodná postava', () => {
  it('nemá nic, co by neměla na sobě', () => {
    const r = mulberry32(11), seen = new Set<string>();
    for (let i = 0; i < 1000; i++) {
      const l = randomLook(r), o = outfitOf(l);
      seen.add(o.top).add(o.bottom).add(o.shoes).add(String(o.head));
      expect(sameLook(l, sanitizeLook(l))).toBe(true);
      expect(o.head).toBe(l.head === 'none' ? null : l.head);
      if (o.scarf !== null || o.gloves !== null) expect(o.outer).toBe(true);
      expect(footwearFor(l)).toContain(o.shoes);
    }
    for (const x of [...TOPS, 'midi', 'shorts', 'sandal', 'boot', 'hood', 'null']) expect(seen).toContain(x);
  });
});

describe('výška a rysy', () => {
  it('zápis je krátký, jednoznačný a poškozený se zahodí', () => {
    expect(writeTraits(readTraits(undefined))).toBeUndefined();
    const l = withTrait(withTrait(undefined, 'jaw', -10), 'volume', 7)!;
    expect(l).toHaveLength(TRAITS.indexOf('volume') + 1);
    expect(readTraits(l)).toMatchObject({ jaw: -10, volume: 7, age: 0, stature: 0 });
    expect(withTrait(withTrait(l, 'jaw', 0), 'volume', 0)).toBeUndefined();
    for (const bad of ['', 'zz', 'A', 5, null, 'a'.repeat(25)]) expect(base({ traits: bad })).not.toHaveProperty('traits');
    expect(base({ traits: 'aaaaa' })).not.toHaveProperty('traits');
    expect(readTraits('kkkkkkkkkkkkkkk').age).toBe(10);
    expect(base({ traits: l + 'a'.repeat(TRAITS.length - l!.length) + 'kkk' }).traits).toBe(l);
  });

  it('meze modelu platí i pro krajní hodnoty', () => {
    for (const body of PLAYER_BODIES) for (const hair of hairFor(body)) for (const traits of ['000000000000000', 'kkkkkkkkkkkkkkk', 'aaaaaaaaaaaaa1', 'aaaaaaaaaaaaa6']) {
      const l = base({ body, hair, traits }), f = playerFace(l), b = BODIES.find((q) => q.id === body)!;
      const m = b.female ? 0.75 : 1;
      expect(Math.abs(f.jaw)).toBeLessThanOrEqual(m);
      expect(f.jaw).not.toBe(0);
      expect(Math.abs(f.cheeks)).toBeLessThanOrEqual(b.female ? 0.7 : 1);
      expect(f.lids).toBeLessThanOrEqual(0.11);
      // plný rozsah nosu a rtů je z profilu karikatura
      expect(Math.abs(f.nose)).toBeLessThanOrEqual(0.6);
      expect(f.lips).toBeLessThanOrEqual(0.65);
      if (b.kind === 'senior') expect(f.age).toBe(0);
      if (b.female || hair !== 'short' && hair !== 'crop') expect([f.recede, f.crown]).toEqual([0, 0]);
      if (f.recede > 0.36) expect(f.crown).toBeGreaterThanOrEqual(0.85);
      expect(f.recede).toBeLessThanOrEqual(0.8501);
      expect(f.crown).toBeLessThanOrEqual(0.9);
      if (f.crown > 0) expect(f.volume).toBeLessThanOrEqual(0.6);
      expect(f.volume).toBeGreaterThanOrEqual(0.4499);
      expect(f.volume).toBeLessThanOrEqual(1.8001);
      expect(stature(l)).toBeGreaterThanOrEqual(b.scale[0]);
      expect(stature(l)).toBeLessThanOrEqual(b.scale[1]);
    }
    expect(stature(DEFAULT_LOOK)).toBe(1);
    expect(heightCm(DEFAULT_LOOK)).toBe(179);
  });
});

describe('náhodná postava', () => {
  it('rysy zůstávají do poloviny rozsahu a většinou blízko průměru', () => {
    const r = mulberry32(5), jaws: number[] = [];
    for (let i = 0; i < 1000; i++) {
      const t = readTraits(randomLook(r).traits);
      for (const k of TRAITS) expect(Math.abs(t[k]), k).toBeLessThanOrEqual(5);
      jaws.push(Math.abs(t.jaw));
    }
    expect(jaws.filter((v) => v <= 2).length).toBeGreaterThan(650);
    expect(jaws.filter((v) => v >= 4).length).toBeGreaterThan(5);
  });
});

describe('kroky zpět a záběry', () => {
  it('zpět, znovu a nová volba po návratu', () => {
    const a = base(), b = base({ hair: 'bob' }), c = base({ hair: 'bun' }), h = new LookHistory(a);
    expect(h.undo(a)).toBeNull();
    h.push(a, { ...a });
    expect(h.canUndo).toBe(false);
    h.push(a, b); h.push(b, c);
    expect(h.undo(c)).toEqual(b);
    expect(h.undo(b)).toEqual(a);
    expect(h.redo(a)).toEqual(b);
    h.push(b, a);
    expect(h.canRedo).toBe(false);
    expect(h.saved).toBe(a);
  });

  it('tažení posuvníkem je jeden krok zpět', () => {
    const a = base(), h = new LookHistory(a), at = (n: number) => base({ traits: withTrait(undefined, 'nose', n) });
    h.push(a, at(1), 'nose', 100); h.push(at(1), at(2), 'nose', 300); h.push(at(2), at(3), 'nose', 2000);
    expect(h.undo(at(3))).toEqual(at(2));
    expect(h.undo(at(2))).toEqual(a);
    expect(h.canUndo).toBe(false);
  });

  it('záběr se vejde na výšku i do úzkého plátna a přiblížení má meze', () => {
    const fov = 24 * Math.PI / 180, half = Math.tan(fov / 2);
    // hlava je před osou otáčení, kamera jde z profilu za ní, postavu jako celek neposouvá
    expect(shotSide(LOOK_SHOTS.face, 1.8, Math.PI / 2)).toBeCloseTo(0.0576);
    expect(shotSide(LOOK_SHOTS.face, 1.8, 0)).toBe(0);
    expect(shotSide(LOOK_SHOTS.body, 1.8, 1)).toBe(0);
    for (const s of Object.values(LOOK_SHOTS)) for (const aspect of [0.4, 0.75, 1.6]) {
      const d = shotDistance(s, 1.8, fov, aspect, 1);
      expect(2 * d * half).toBeGreaterThanOrEqual(s.span * 1.8 - 1e-9);
      expect(2 * d * half * aspect).toBeGreaterThanOrEqual(s.width * 1.8 - 1e-9);
      expect(shotDistance(s, 1.8, fov, aspect, 0)).toBeCloseTo(d * ZOOM.min);
    }
    expect(turnTo(0.1, 2 * Math.PI)).toBeCloseTo(0);
  });

  it('mikina s kapucí: látka, střih bez vzoru a návrat ke košili', () => {
    const l = withPieces(withTop(base({}), 'hoodie'), { pattern: 'check' }), w = playerWear(l)!;
    expect(outfitOf(l).top).toBe('hoodie'); expect([w.fabric, w.hoodie, w.pattern]).toEqual(['sweat', 'pullover', 'plain']);
    expect(patternsFor(l)).toEqual([]); expect(sharedPieces(l).pattern).toBeUndefined(); expect(sharedPieces(l).fabric).toBe('sweat');
    const back = playerWear(withTop(l, 'shirt'))!;
    expect(back.fabric).toBe('cotton'); expect(back.hoodie).toBeUndefined();
  });
});

describe('vyzkoušení bundy nebo kabátu v editoru', () => {
  const woman = PLAYER_BODIES.find((id) => bottomsFor(withTop(base({ body: id }), 'tee')).includes('midi'))!;
  const tee = withTop(base({ body: woman }), 'tee');
  const tries = (start: PlayerLook, ...tops: Top[]) => tops.reduce<{ look: PlayerLook; hidden?: HiddenBottom }>((s, top) => changeTop(s.look, top, s.hidden), { look: start });

  it('vrátí sukni i s holýma nohama a kraťasy po kabátu', () => {
    for (const legs of ['bare', 'covered'] as const) {
      const skirt = { ...withBottom(tee, 'midi'), legs };
      const back = tries(skirt, 'denim', 'coat', 'tee');
      expect(outfitOf(back.look)).toMatchObject({ bottom: 'midi', bare: legs === 'bare' });
      expect(back.hidden).toBeUndefined();
    }
    const shorts = withBottom(tee, 'shorts');
    expect(outfitOf(tries(shorts, 'coat', 'tee').look).bottom).toBe('shorts');
    // bunda ke kraťasům jde, takže se vrátí už po kabátu
    expect(outfitOf(tries(shorts, 'coat', 'denim').look).bottom).toBe('shorts');
  });

  it('vlastní volbu spodku pod bundou nepřepíše', () => {
    const jacket = tries(withBottom(tee, 'midi'), 'denim');
    const own = withBottom(jacket.look, 'chino');
    expect(outfitOf(changeTop(own, 'tee', jacket.hidden).look).bottom).toBe('chino');
    // bez schovaného spodku se svršek mění jako dřív
    expect(changeTop(jacket.look, 'tee').look).toEqual(withTop(jacket.look, 'tee'));
  });
});

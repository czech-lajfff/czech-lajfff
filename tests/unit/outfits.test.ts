import { describe, expect, it } from 'vitest';
import { changedClothes, clothesOf, OUTFITS, sanitizeOutfits, saveOutfit, wearClothes, wearOutfit } from '../../src/player/outfits';
import { DEFAULT_LOOK, PLAYER_BODIES, randomLook, sanitizeLook } from '../../src/player/playerLook';
import { outfitOf, withBottom, withTop } from '../../src/player/playerWear';
import { wearCareerUniform } from '../../src/player/careerUniforms';
import { defaultSettings, migrateSettings, resetSettings } from '../../src/settings/Settings';
import { mulberry32 } from '../../src/core/util';

const PERSON = ['body', 'hair', 'skin', 'hairColor', 'eyes', 'beard', 'glasses', 'traits'] as const;

describe('šatník hráče', () => {
  it('přestrojením je změna oděvu nebo stejnokroje, nikoli výšky, tváře ani účesu', () => {
    const own = sanitizeLook(DEFAULT_LOOK), police = wearCareerUniform(own, 'police-duty');
    expect(changedClothes(own, { ...own })).toBe(false);
    expect(changedClothes(own, { ...own, traits: '0' })).toBe(false);
    expect(changedClothes(own, { ...own, traits: 'aaak', hair: 'bun', eyes: 0x333333 })).toBe(false);
    expect(changedClothes(own, { ...own, top: own.top ^ 0xffffff })).toBe(true);
    expect(changedClothes(own, wearOutfit(own, 'winter', undefined))).toBe(true);
    expect(changedClothes(own, police)).toBe(true);
    expect(changedClothes(police, { ...police, traits: 'k' })).toBe(false);
    expect(changedClothes(police, wearCareerUniform(own, 'ems-duty'))).toBe(true);
    expect(changedClothes(police, own)).toBe(true);
  });

  it('převlečení nechá člověka a vrátí přesně uložené oblečení', () => {
    const r = mulberry32(5);
    for (let i = 0; i < 300; i++) {
      const a = randomLook(r), b = randomLook(r), saved = saveOutfit(undefined, 'work', a);
      const back = wearOutfit(a, 'work', saved);
      expect(back).toEqual(a);
      const other = wearOutfit(b, 'work', saved);
      for (const k of PERSON) expect(other[k]).toEqual(b[k]);
      expect(sanitizeLook(other)).toEqual(other);
      if (outfitOf(a).bottom !== 'midi' && outfitOf(a).bottom !== 'aline' && outfitOf(a).bottom !== 'pencil') expect(clothesOf(other)).toEqual(clothesOf(a));
    }
  });

  it('neuložená sada nabídne hotové oblečení pro každé tělo', () => {
    for (const body of PLAYER_BODIES) {
      const l = sanitizeLook({ ...DEFAULT_LOOK, body }), worn = OUTFITS.map((id) => wearOutfit(l, id, undefined));
      expect(new Set(worn.map((w) => JSON.stringify(clothesOf(w)))).size).toBe(OUTFITS.length);
      // opakované převlečení už nic nemění, označená sada proto zůstane označená
      worn.forEach((w, i) => expect(wearOutfit(w, OUTFITS[i], undefined)).toEqual(w));
      expect(outfitOf(worn[2])).toMatchObject({ bottom: 'shorts', bare: true });
      expect(outfitOf(worn[3])).toMatchObject({ top: 'puffer', head: 'beanie', shoes: 'boot', closed: true });
    }
  });

  it('stejnokroj do sady uložit nejde a převlečení ho svlékne', () => {
    const duty = wearCareerUniform(sanitizeLook(DEFAULT_LOOK), 'police-duty');
    expect(saveOutfit(undefined, 'work', duty)).toEqual({});
    expect(wearOutfit(duty, 'work', undefined)).not.toHaveProperty('uniform');
  });

  it('výchozí hodnoty nastavení nesmažou vzhled, sady ani jazyk', () => {
    const look = sanitizeLook({ ...DEFAULT_LOOK, hair: 'bun' }), outfits = saveOutfit(undefined, 'sport', look);
    const cur = { ...defaultSettings('low', 'en'), fov: 88, muted: true, look, outfits };
    expect(resetSettings(cur, 'medium')).toEqual({ ...defaultSettings('medium', 'en'), look, outfits });
    expect(resetSettings(defaultSettings('low'), 'medium')).toEqual(defaultSettings('medium'));
    expect(resetSettings({ ...cur, look: undefined, outfits: undefined }, 'medium')).not.toHaveProperty('outfits');
  });

  it('nastavení sady uchová, poškozené zahodí a staré nastavení je nemá', () => {
    const woman = sanitizeLook({ ...DEFAULT_LOOK, body: 'woman' }), skirt = withBottom(withTop(woman, 'shirt'), 'midi');
    const outfits = saveOutfit(undefined, 'formal', skirt), s = { ...defaultSettings(), outfits };
    expect(migrateSettings(JSON.parse(JSON.stringify(s)))!.outfits).toEqual(outfits);
    expect(migrateSettings(JSON.parse(JSON.stringify(defaultSettings())))).not.toHaveProperty('outfits');
    expect(sanitizeOutfits({ work: 5, sport: [1], cizi: {}, winter: null })).toBeUndefined();
    expect(sanitizeOutfits({ work: { top: 'red', fabric: 'latex', uniform: 'police-duty', body: 'boy' } })!.work).toEqual(clothesOf(sanitizeLook(DEFAULT_LOOK)));
    // sukně se na mužské postavě neobleče, ale v sadě zůstane
    expect(wearClothes(sanitizeLook(DEFAULT_LOOK), outfits.formal!).cut).toBe('casual');
  });
});

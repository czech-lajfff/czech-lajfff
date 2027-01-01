import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  DEFAULT_LOOK, PLAYER_BODIES, HAIR_STYLES, cutsFor, lookArch, lookHasAccent, lookPalette, randomLook, resolveLook, sameLook, sanitizeLook,
  SENIOR_HAIR, withBody, type PlayerLook,
} from '../../src/player/playerLook';
import { careerUniformUnlocked, personalClothes, reconcileCareerUniform, wearCareerUniform } from '../../src/player/careerUniforms';
import { ARCHETYPES, BODIES, CUT_NAMES } from '../../src/people/archetypes';
import { PART } from '../../src/people/rig';
import { loadSave, writeSave, SAVE_VERSION } from '../../src/save/Save';
import { saveOutfit, wearOutfit } from '../../src/player/outfits';
import { migrateSettings, defaultSettings, loadSettings, saveSettings, SETTINGS_KEY, SETTINGS_VERSION } from '../../src/settings/Settings';
import { Avatar } from '../../src/player/Avatar';
import { Player, avatarOpts } from '../../src/player/Player';
import { avatarGeometryCount } from '../../src/player/avatarRig';
import { mulberry32 } from '../../src/core/util';
import { buildFigure, triangles, TRI_CAP } from '../../src/people/figure';

/** localStorage v Node (Save.ts ho čte přímo) */
function stubStorage(): Map<string, string> {
  const m = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, v); },
    removeItem: (k: string) => { m.delete(k); },
  });
  return m;
}

/** save verze 1 z doby před C3b (bez pole look) */
const OLD_SAVE = {
  v: 1, pos: [120.5, -40.25], heading: 1.2, money: 1500, ticket: null, photos: ['orloj'],
  time: { day: 3, seconds: 43200 }, savedAt: '2026-11-20T10:00:00.000Z',
};

describe('vzhled hráče: validace', () => {
  it('chybějící nebo poškozený vzhled = výchozí', () => {
    expect(sanitizeLook(undefined)).toEqual(DEFAULT_LOOK);
    expect(sanitizeLook(null)).toEqual(DEFAULT_LOOK);
    expect(sanitizeLook('muž')).toEqual(DEFAULT_LOOK);
    expect(sanitizeLook([1, 2])).toEqual(DEFAULT_LOOK);
  });

  it('neplatné položky se nahradí výchozími, platné zůstanou', () => {
    const l = sanitizeLook({ body: 'woman', hair: 'mohawk', top: 0x123456, bottom: -1, shoes: 1.5, skin: '#fff', sleeves: 'kimono', legs: 'bare', cut: 'skirt' });
    expect(l.body).toBe('woman');
    expect(l.cut).toBe('skirt');
    expect(l.hair).toBe('long'); // účes těla
    expect(l.top).toBe(0x123456);
    expect(l.bottom).toBe(DEFAULT_LOOK.bottom);
    expect(l.shoes).toBe(DEFAULT_LOOK.shoes);
    expect(l.skin).toBe(DEFAULT_LOOK.skin);
    expect(l.sleeves).toBe('long');
    expect(l.legs).toBe('bare');
  });

  it('dítě nejde vybrat, střih mimo tělo → běžné oblečení', () => {
    expect(sanitizeLook({ body: 'girl' }).body).toBe('man');
    expect(sanitizeLook({ body: 'man', cut: 'skirt' }).cut).toBe('casual');
    expect(withBody({ ...DEFAULT_LOOK, body: 'woman', cut: 'skirt' }, 'man').cut).toBe('casual');
    // starší těla začínají šedá, ruční volba barvy vlasů ale zůstává
    const senior = withBody({ ...DEFAULT_LOOK }, 'senior-man', false);
    expect(senior.hairColor).toBe(SENIOR_HAIR);
    expect(withBody(senior, 'man', false).hairColor).toBe(DEFAULT_LOOK.hairColor);
    expect(withBody({ ...DEFAULT_LOOK, hairColor: 0x7a3a22 }, 'senior-man').hairColor).toBe(0x7a3a22);
    expect(withBody({ ...DEFAULT_LOOK, cut: 'coat-winter', hair: 'bun' }, 'woman')).toMatchObject({ cut: 'coat-winter', hair: 'bun' });
  });

  it('každé tělo × střih × účes má archetyp a paletu 12 barev', () => {
    for (const body of PLAYER_BODIES) {
      expect(BODIES.find((b) => b.id === body)?.kind).not.toBe('child');
      for (const cut of cutsFor(body)) for (const hair of HAIR_STYLES) {
        const l = sanitizeLook({ body, cut, hair });
        expect(l).toMatchObject({ body, cut, hair });
        const a = ARCHETYPES[lookArch(l)];
        expect(BODIES[a.body].id).toBe(body);
        expect(CUT_NAMES[a.cut]).toBe(cut);
        expect(lookPalette(l)).toHaveLength(12);
      }
    }
  });

  it('každý účes na každém těle a střihu ve stropu LOD0', () => {
    let max = 0;
    for (const body of PLAYER_BODIES) for (const cut of cutsFor(body)) for (const hair of HAIR_STYLES) {
      const g = buildFigure(lookArch(sanitizeLook({ body, cut, hair })), 0, hair);
      max = Math.max(max, triangles(g));
      g.dispose();
    }
    expect(max).toBeLessThanOrEqual(TRI_CAP[0]);
  });

  it('náhodný vzhled je vždy platný', () => {
    const r = mulberry32(7);
    for (let i = 0; i < 200; i++) {
      const l = randomLook(r);
      expect(sameLook(l, sanitizeLook(l))).toBe(true);
    }
  });
});

describe('vzhled hráče: paleta', () => {
  it('výchozí paleta = paleta hráče před C3b', () => {
    expect(lookPalette(DEFAULT_LOOK)).toEqual([0xe0b896, 0x2b1d14, 0xc0392b, 0x27313d, 0x1a1a1a, 0x3a3a3e, 0xc0392b, 0x27313d,
      0x30231d, 0x6d655b, 0x3a3a3e, 0x0c0c0c]);
  });

  it('krátké rukávy a kraťasy = holé paže a nohy, sukně s punčocháči', () => {
    const short = lookPalette({ ...DEFAULT_LOOK, sleeves: 'short', legs: 'bare' });
    expect(short[PART.SLEEVE]).toBe(DEFAULT_LOOK.skin);
    expect(short[PART.SHIN]).toBe(DEFAULT_LOOK.skin);
    const skirt = sanitizeLook({ ...DEFAULT_LOOK, body: 'woman', cut: 'skirt' });
    expect(lookPalette(skirt)[PART.SHIN]).not.toBe(skirt.bottom);
    expect(lookPalette({ ...skirt, legs: 'bare' })[PART.SHIN]).toBe(skirt.skin);
  });

  it('doplňky jen u zimních střihů', () => {
    expect(lookHasAccent(DEFAULT_LOOK)).toBe(false);
    expect(lookHasAccent({ ...DEFAULT_LOOK, cut: 'jacket-winter' })).toBe(true);
  });

  it('tramvajové stejnokroje se odemykají na II. a III. hodnosti a nastaví souvislou barevnou sadu', () => {
    expect(careerUniformUnlocked('tram-summer', 1)).toBe(false);
    expect(careerUniformUnlocked('tram-summer', 2)).toBe(true);
    expect(careerUniformUnlocked('tram-winter', 2)).toBe(false);
    expect(careerUniformUnlocked('tram-winter', 3)).toBe(true);
    expect(careerUniformUnlocked('tram-winter', Number.NaN)).toBe(false);

    const summer = wearCareerUniform(sanitizeLook({ body: 'woman', hair: 'ponytail' }), 'tram-summer');
    expect(summer).toMatchObject({ body: 'woman', hair: 'ponytail', uniform: 'tram-summer', cut: 'casual',
      top: 0xc4c7c5, bottom: 0x33363a, shoes: 0x17191d, sleeves: 'short', legs: 'covered' });
    const winter = wearCareerUniform(summer, 'tram-winter');
    expect(winter).toMatchObject({ uniform: 'tram-winter', cut: 'jacket', top: 0x24463a, bottom: 0x33363a, accent: summer.accent });
    expect(lookHasAccent(winter)).toBe(false);
    expect(personalClothes(winter)).not.toHaveProperty('uniform');
    expect(sameLook(winter, personalClothes(winter))).toBe(false);
    expect(reconcileCareerUniform(winter, 2)).not.toHaveProperty('uniform');
    expect(reconcileCareerUniform(winter, 3)).toBe(winter);
    expect(sanitizeLook({ ...winter, uniform: 'unknown' })).not.toHaveProperty('uniform');
  });

  it('stejnokroje ZZS a policie zobrazují aktuální počet hodnostních pruhů', () => {
    const ranks = { tram: 1, ambulance: 1, police: 1 };
    expect(careerUniformUnlocked('ems-duty', ranks)).toBe(true);
    expect(careerUniformUnlocked('police-duty', ranks)).toBe(true);
    const ems = wearCareerUniform(sanitizeLook(DEFAULT_LOOK), 'ems-duty');
    expect(ems).toMatchObject({ uniform: 'ems-duty', top: 0xd7df37, bottom: 0x273b4b, sleeves: 'long' });
    const a = new Avatar(avatarOpts(ems, ranks));
    const first = a.root.getObjectByName('career-rank-insignia') as THREE.Mesh;
    expect(first.geometry.attributes.position.count).toBe(24);
    a.setLook(avatarOpts(ems, { ...ranks, ambulance: 2 }));
    expect((a.root.getObjectByName('career-rank-insignia') as THREE.Mesh).geometry.attributes.position.count).toBe(48);
    a.setLook(avatarOpts(ems, { ...ranks, ambulance: 3 }));
    expect((a.root.getObjectByName('career-rank-insignia') as THREE.Mesh).geometry.attributes.position.count).toBe(72);
    a.setLook(avatarOpts(wearCareerUniform(ems, 'police-duty'), { ...ranks, police: 2 }));
    expect(a.root.getObjectByName('career-rank-insignia')).not.toBeNull();
    expect((a.root.getObjectByName('career-rank-insignia') as THREE.Mesh).geometry.attributes.position.count).toBe(48);
    expect(reconcileCareerUniform(ems, { ...ranks, ambulance: 0 })).not.toHaveProperty('uniform');
    a.dispose();
  });
});

describe('vzhled hráče: save a nastavení', () => {
  let store: Map<string, string>;
  beforeEach(() => { store = stubStorage(); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('starý save bez vzhledu se načte a dá výchozí vzhled', () => {
    store.set('prague-life-save', JSON.stringify(OLD_SAVE));
    const s = loadSave({ pos: [0, 0], heading: 0, money: 1500 });
    expect(s).not.toBeNull();
    expect(s!.v).toBe(SAVE_VERSION);
    expect(s!.money).toBe(1500);
    expect(s!.look).toBeUndefined();
    expect(resolveLook(undefined, s!.look)).toEqual(DEFAULT_LOOK);
  });

  // Skutečný tvar před zavedením sad v šatníku, bez doplnění z dnešních výchozích hodnot.
  const civil = {
    body: 'woman', hair: 'ponytail', skin: 0xbb8866, hairColor: 0x613a24, cut: 'casual',
    top: 0x7d3051, bottom: 0x185642, shoes: 0x432211, accent: 0x983311, sleeves: 'short', legs: 'covered',
  };

  it('staré osobní oblečení z nastavení lze uložit do šatníku a znovu obléknout', () => {
    store.set(SETTINGS_KEY, JSON.stringify({ v: 1, look: civil }));
    const settings = loadSettings(localStorage, 'medium');
    expect(settings.look).toEqual(civil);
    expect(settings.outfits).toBeUndefined();
    settings.outfits = saveOutfit(settings.outfits, 'everyday', settings.look!);
    saveSettings(localStorage, settings);
    expect(JSON.parse(store.get(SETTINGS_KEY)!).v).toBe(SETTINGS_VERSION);
    const restored = loadSettings(localStorage, 'medium');
    expect(restored.look).toEqual(civil);
    expect(restored.outfits?.everyday).not.toHaveProperty('hair');
    const changed = wearOutfit(restored.look!, 'winter', restored.outfits);
    expect(changed.top).not.toBe(civil.top);
    expect(wearOutfit(changed, 'everyday', restored.outfits)).toEqual(civil);
  });

  it('starý stejnokroj po novém uložení dál vyžaduje odpovídající hodnost', () => {
    const look = { ...civil, uniform: 'tram-winter', cut: 'coat', top: 0x202e45, bottom: 0x182b48, shoes: 0x17191d, sleeves: 'long' };
    store.set('prague-life-save', JSON.stringify({ ...OLD_SAVE, look }));
    const defaults = { pos: [0, 0] as [number, number], heading: 0, money: 1500 };
    const migrated = loadSave(defaults)!;
    expect(resolveLook(undefined, migrated.look)).toEqual(look);
    expect(writeSave(migrated)).toBe(true);
    expect(JSON.parse(store.get('prague-life-save')!).v).toBe(SAVE_VERSION);
    const restored = resolveLook(undefined, loadSave(defaults)!.look);
    // uložené staré barvy se načtou a dostanou současný stejnokroj
    const current = wearCareerUniform(restored, 'tram-winter');
    expect(current.top).not.toBe(look.top);
    expect(reconcileCareerUniform(restored, 3)).toEqual(current);
    const { uniform, ...withoutUniform } = current;
    expect(reconcileCareerUniform(restored, 2)).toEqual(withoutUniform);
    expect(saveOutfit(undefined, 'work', restored)).toEqual({});
  });

  it('vzhled projde uložením a načtením savu', () => {
    const look: PlayerLook = wearCareerUniform(sanitizeLook({ body: 'woman-bob', hair: 'ponytail' }), 'tram-winter');
    const { v: _v, savedAt: _s, ...rest } = OLD_SAVE;
    writeSave({ ...(rest as unknown as Parameters<typeof writeSave>[0]), look });
    const s = loadSave({ pos: [0, 0], heading: 0, money: 1500 });
    expect(JSON.parse(store.get('prague-life-save')!).v).toBe(SAVE_VERSION);
    expect(resolveLook(undefined, s!.look)).toEqual(look);
  });

  it('volba v nastavení má přednost před savem', () => {
    const a = sanitizeLook({ body: 'woman' }), b = sanitizeLook({ body: 'senior-man' });
    expect(resolveLook(a, b)).toEqual(a);
    expect(resolveLook(undefined, b)).toEqual(b);
  });

  it('nastavení: vzhled je volitelný a validuje se', () => {
    expect(migrateSettings(defaultSettings()).look).toBeUndefined();
    const s = migrateSettings({ ...defaultSettings(), look: { body: 'senior-woman', top: 'x' } });
    expect(s.look).toEqual(sanitizeLook({ body: 'senior-woman' }));
  });
});

describe('vzhled hráče: postava a obchod', () => {
  it('Avatar.setLook: barvy beze změny sítě, jiné tělo nebo účes = nová síť; dispose uvolní geometrii', () => {
    const before = avatarGeometryCount();
    const a = new Avatar(avatarOpts(DEFAULT_LOOK));
    const mesh0 = a.mesh;
    a.setLook(avatarOpts({ ...DEFAULT_LOOK, top: 0x3a8a4a }));
    expect(a.mesh).toBe(mesh0);
    expect(a.shirtColor.getHex()).toBe(0x3a8a4a);
    a.setLook(avatarOpts({ ...DEFAULT_LOOK, hair: 'long' }));
    expect(a.mesh).not.toBe(mesh0);
    expect(mesh0.parent).toBeNull();
    const h0 = a.height;
    a.setLook(avatarOpts(sanitizeLook({ body: 'woman', cut: 'skirt' })));
    expect(a.arch).toBe(lookArch(sanitizeLook({ body: 'woman', cut: 'skirt' })));
    expect(a.height).toBeLessThan(h0);
    expect(a.root.children).toEqual([a.mesh]);
    a.dispose();
    expect(avatarGeometryCount()).toBe(before);
  });

  it('tričko z obchodu změní vzhled a ohlásí ho k uložení', () => {
    const p = new Player({} as never, {} as never);
    const seen: PlayerLook[] = [];
    p.onLookChange = (l) => seen.push(l);
    const top0 = p.look.top;
    p.recolor();
    expect(p.look.top).not.toBe(top0);
    expect(seen).toHaveLength(1);
    expect(seen[0].top).toBe(p.look.top);
    expect(p.avatar.shirtColor.getHex()).toBe(p.look.top);
    // stejný vzhled podruhé nic neukládá
    p.setLook(p.look);
    expect(seen).toHaveLength(1);
    p.avatar.dispose();
  });
});

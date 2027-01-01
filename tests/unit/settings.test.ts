import { saveOutfit } from '../../src/player/outfits';
import { sanitizeLook } from '../../src/player/playerLook';
import { logical } from '../../src/settings/bindings';
import { describe, it, expect } from 'vitest';
import {
  defaultSettings, migrateSettings, loadSettings, saveSettings, applyPreset, matchPreset, detectQuality, initialQuality, graphicsOf,
  parseQualityParam, effectiveVolume, SETTINGS_KEY, SETTINGS_VERSION, QUALITY_PRESETS, type KeyValueStore,
} from '../../src/settings/Settings';

const memStore = (init: Record<string, string> = {}): KeyValueStore & { data: Record<string, string> } => ({
  data: { ...init },
  getItem(k) { return this.data[k] ?? null; },
  setItem(k, v) { this.data[k] = v; },
});

describe('nastavení: migrace a validace', () => {
  it('neplatný vstup vrátí výchozí hodnoty podle detekované kvality', () => {
    for (const raw of [null, undefined, 42, 'x', [], { v: 'a' }]) expect(migrateSettings(raw, 'medium')).toEqual(defaultSettings('medium'));
  });
  it('nastavení v4 zachová volby a starší verze dostanou vypnuté pouliční potyčky', () => {
    const settings = { ...defaultSettings(), soundCaptions: true, bindings: { KeyE: 'KeyT', KeyT: 'KeyE' }, reducedMotion: true };
    expect(migrateSettings(settings)).toEqual(settings);
    expect(migrateSettings({ v: 1, muted: true })).toMatchObject({ v: 4, muted: true, soundCaptions: false, bindings: {}, trafficRules: 'fines', streetFights: false });
    expect(migrateSettings({ v: 3, trafficRules: 'free' })).toMatchObject({ v: 4, trafficRules: 'free', streetFights: false });
    expect(migrateSettings({ v: 3, streetFights: true })).toMatchObject({ v: 4, streetFights: true });
    expect(defaultSettings().streetFights).toBe(false);
  });
  it('nová zkratka božského panelu zachová výchozí i přemapovanou interakci', () => {
    const defaults = migrateSettings({ v: 4, bindings: {} }).bindings;
    expect(logical(defaults, 'KeyE')).toBe('KeyE');
    expect(logical(defaults, 'KeyT')).toBe('KeyT');
    const old = migrateSettings({ v: 4, bindings: { KeyE: 'KeyT' } }).bindings;
    expect(old).toEqual({ KeyE: 'KeyT', KeyT: 'KeyE' });
    expect(logical(old, 'KeyT')).toBe('KeyE');
    expect(logical(old, 'KeyE')).toBe('KeyT');
    const custom = migrateSettings({ v: 4, bindings: { KeyE: 'KeyY', KeyF: 'KeyT' } }).bindings;
    expect(logical(custom, 'KeyY')).toBe('KeyE');
    expect(logical(custom, 'KeyT')).toBe('KeyF');
    expect(logical(custom, 'KeyE')).toBe('KeyT');
  });
  it('starší nastavení dostane kameru za ramenem, omezený pohyb uloženou volbu nepřepíše', () => {
    const { cameraSide: _, ...old } = defaultSettings();
    expect(migrateSettings(old).cameraSide).toBe('shoulder');
    expect(migrateSettings({ ...old, cameraShots: undefined }).cameraShots).toBe(true);
    expect(migrateSettings({ ...old, cameraShots: false }).cameraShots).toBe(false);
    expect(migrateSettings({ ...old, cameraSide: 'left' }).cameraSide).toBe('shoulder');
    expect(migrateSettings({ ...old, cameraSide: 'center', reducedMotion: true }).cameraSide).toBe('center');
    expect(migrateSettings({ ...old, cameraSide: 'shoulder', reducedMotion: true }).cameraSide).toBe('shoulder');
  });
  it('novější verze z budoucího klienta se ignoruje', () => {
    expect(migrateSettings({ v: SETTINGS_VERSION + 1, fov: 80 }, 'low')).toEqual(defaultSettings('low'));
  });
  it("volby přístupnosti přežijí načtení, neplatné hodnoty se nezapnou", () => {
    const store = memStore();
    saveSettings(store, { ...defaultSettings(), largeText: true, muted: true, reducedMotion: true });
    expect(loadSettings(store, "low")).toMatchObject({ largeText: true, muted: true, reducedMotion: true });
    expect(migrateSettings({ v: 1, muted: "false" })).toMatchObject({ largeText: false, muted: false });
  });
  it('platný záznam projde beze změny', () => {
    const s = { ...defaultSettings('high'), fov: 75, invertY: true, language: 'en' as const };
    expect(migrateSettings(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });
  it('čísla mimo rozsah se oříznou, chybné typy nahradí výchozími', () => {
    const s = migrateSettings({ v: 1, quality: 'high', fov: 500, mouseSensitivity: -3, invertY: 'ano', volume: { master: 2, effects: 'x', voice: NaN }, language: 'de' });
    expect(s.fov).toBe(90);
    expect(s.mouseSensitivity).toBe(0.2);
    expect(s.invertY).toBe(false);
    expect(s.volume).toEqual({ master: 1, effects: 1, ambient: 1, voice: 1 });
    expect(s.language).toBe('cs');
  });
  it('počasí: výchozí skutečné (i ve starším záznamu bez volby), volba podle klimatu zůstane', () => {
    expect(defaultSettings('low').weather).toBe('real');
    expect(migrateSettings({ v: 1, quality: 'low' }).weather).toBe('real');
    expect(migrateSettings({ v: 1, weather: 'x' }).weather).toBe('real');
    expect(migrateSettings({ v: 1, weather: 'climate' }).weather).toBe('climate');
  });
  it('volba dopravních pravidel se bezpečně migruje a ukládá', () => {
    expect(defaultSettings().trafficRules).toBe('fines');
    expect(migrateSettings({ v: 2, trafficRules: 'free' }).trafficRules).toBe('free');
    expect(migrateSettings({ v: 2, trafficRules: 'unexpected' }).trafficRules).toBe('fines');
    const store = memStore();
    saveSettings(store, { ...defaultSettings(), trafficRules: 'free' });
    expect(loadSettings(store, 'high').trafficRules).toBe('free');
  });
  it('verze 0 (neverzovaný prototyp) se převede', () => {
    const s = migrateSettings({ quality: 'low', mouse: 1.5, volume: 0.4 });
    expect(s.v).toBe(SETTINGS_VERSION);
    expect(s.mouseSensitivity).toBe(1.5);
    expect(s.volume.master).toBe(0.4);
    expect(s.volume.effects).toBe(1);
    expect(s.shadows).toBe(false);
  });
  it('ruční změna grafiky mimo předvolbu → vlastní kvalita', () => {
    const s = migrateSettings({ ...defaultSettings('medium'), drawDistance: 2500 });
    expect(s.quality).toBe('custom');
    expect(s.drawDistance).toBe(2500);
    expect(migrateSettings({ ...defaultSettings('medium') }).quality).toBe('medium');
  });
  it('neplatná velikost shadow mapy se vrátí k předvolbě', () => {
    expect(migrateSettings({ ...defaultSettings('high'), shadowMapSize: 3000 }).shadowMapSize).toBe(2048);
  });
});

describe('nastavení: předvolby a detekce', () => {
  it('applyPreset a matchPreset', () => {
    const s = applyPreset(defaultSettings('high'), 'low');
    expect(s.quality).toBe('low');
    expect(s.shadows).toBe(false);
    expect(matchPreset(s)).toBe('low');
    expect(matchPreset({ ...QUALITY_PRESETS.high, treeDensity: 0.5 })).toBe('custom');
  });
  it('detekce: softwarový WebGL a mobil nízká, Intel střední, jinak vysoká', () => {
    expect(detectQuality({ gpu: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)' })).toBe('low');
    expect(detectQuality({ gpu: 'llvmpipe (LLVM 17.0.6, 256 bits)' })).toBe('low');
    expect(detectQuality({ gpu: 'Adreno (TM) 740', touch: true })).toBe('low');
    expect(detectQuality({ gpu: 'ANGLE (Intel, Mesa Intel(R) UHD Graphics 630 (CFL GT2), OpenGL 4.6)', cores: 12, memory: 8 })).toBe('medium');
    expect(detectQuality({ gpu: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070)', cores: 16, memory: 8 })).toBe('ultra');
    expect(detectQuality({})).toBe('high');
    expect(detectQuality({ cores: 2 })).toBe('low');
  });
  it('Ultra se sama zvolí jen na jasně rozpoznané samostatné kartě', () => {
    const pc = { cores: 12, memory: 8 };
    for (const gpu of [
      'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Laptop GPU (0x00002560) Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'NVIDIA GeForce GTX 1080/PCIe/SSE2',
      'ANGLE (AMD, AMD Radeon RX 6800 XT (0x000073BF) Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'AMD Radeon RX 9070 (radeonsi, navi48, LLVM 19.1.0, DRM 3.60, 6.12.0)',
      'ANGLE (Intel, Intel(R) Arc(TM) A770 Graphics (0x000056A0) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    ]) expect(detectQuality({ gpu, ...pc }), gpu).toBe('ultra');
    for (const [gpu, quality] of [
      ['ANGLE (NVIDIA, NVIDIA GeForce GTX 1050 Ti Direct3D11 vs_5_0 ps_5_0, D3D11)', 'high'],
      ['NVIDIA GeForce GTX 980, or similar', 'high'],
      ['ANGLE (AMD, AMD Radeon RX 580 Series Direct3D11 vs_5_0 ps_5_0, D3D11)', 'high'],
      ['ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)', 'medium'],
      ['ANGLE (AMD, AMD Radeon 780M Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)', 'high'],
      ['ANGLE (Intel, Intel(R) Arc(TM) 140V GPU (16GB) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'medium'],
      ['ANGLE (Apple, ANGLE Metal Renderer: Apple M3, Unspecified Version)', 'high'],
      ['Apple GPU', 'medium'],
      ['', 'high'],
    ] as const) expect(detectQuality({ gpu, ...pc }), gpu).toBe(quality);
    expect(detectQuality({ gpu: 'NVIDIA GeForce RTX 4070', cores: 4, memory: 8 })).toBe('high');
    expect(detectQuality({ gpu: 'NVIDIA GeForce RTX 4070', cores: 16, memory: 8, touch: true })).toBe('low');
  });
  it('nový návštěvník začíná v Ultra i na mobilu, bez grafické karty na nízké a automat podle zařízení', () => {
    const uhd = { gpu: 'ANGLE (Intel, Mesa Intel(R) UHD Graphics 630 (CFL GT2), OpenGL 4.6)', cores: 12, memory: 8 };
    expect(initialQuality(uhd, false)).toBe('ultra');
    expect(initialQuality({ gpu: 'Adreno (TM) 740', touch: true }, false)).toBe('ultra');
    expect(initialQuality({}, false)).toBe('ultra');
    expect(initialQuality({ gpu: 'llvmpipe (LLVM 17.0.6, 256 bits)' }, false)).toBe('low');
    expect(initialQuality(uhd, true)).toBe('medium');
  });
  it('výchozí Ultra nemění uložené úrovně a pozná, co si člověk vybral', () => {
    const { qualityChosen: _, showFps: __, ...old } = defaultSettings('medium');
    expect(migrateSettings(old, 'ultra')).toEqual({ ...defaultSettings('medium'), qualityChosen: true });
    expect(defaultSettings('ultra').qualityChosen).toBe(false);
    expect(migrateSettings({ ...defaultSettings('ultra'), showFps: false })).toMatchObject({ qualityChosen: false, showFps: false });
  });
  it('vypnutý prvek Ultra: vlastní úroveň, uloží se jen známé prvky a předvolba ho zase zapne', () => {
    const ultra = defaultSettings('ultra');
    const off = migrateSettings({ ...ultra, ultraOff: ['bloom', 'neznamy', 'ao', 'bloom'] });
    expect(off).toMatchObject({ quality: 'custom', ultraEffects: true, ultraOff: ['ao', 'bloom'] });
    expect(matchPreset({ ...off, ultraOff: [] })).toBe('ultra');
    expect(applyPreset(off, 'ultra').ultraOff).toEqual([]);
    const { ultraOff: _, ...older } = ultra;
    expect(migrateSettings(older)).toMatchObject({ quality: 'ultra', ultraOff: [] });
  });
  it('vrácení grafiky nesahá na ostatní volby', () => {
    const before = { ...defaultSettings('high'), treeDensity: 0.3, quality: 'custom' as const };
    const after = { ...applyPreset(before, 'low'), fov: 80, muted: true };
    expect({ ...after, ...graphicsOf(before) }).toEqual({ ...before, fov: 80, muted: true });
    expect(Object.keys(graphicsOf(before))).toEqual(expect.arrayContaining(Object.keys(QUALITY_PRESETS.ultra)));
  });
  it('starší uložené nastavení zůstane, jak bylo, i na herní kartě', () => {
    const { ultraEffects: _, ...high } = defaultSettings('high');
    expect(migrateSettings(high, 'ultra')).toEqual(defaultSettings('high'));
    const custom = migrateSettings({ ...high, quality: 'custom', treeDensity: 0.5 }, 'ultra');
    expect(custom).toMatchObject({ quality: 'custom', treeDensity: 0.5, ultraEffects: false });
    // vlastní úprava Ultra si efekty ponechá
    expect(migrateSettings({ ...defaultSettings('ultra'), shadows: false })).toMatchObject({ quality: 'custom', ultraEffects: true });
    expect(migrateSettings(defaultSettings('ultra'))).toEqual(defaultSettings('ultra'));
  });
  it('parametr ?quality v URL', () => {
    expect(parseQualityParam('?quality=low')).toBe('low');
    expect(parseQualityParam('?x=1&quality=high')).toBe('high');
    expect(parseQualityParam('?quality=ultra')).toBe('ultra');
    expect(parseQualityParam('?quality=max')).toBeNull();
    expect(parseQualityParam('')).toBeNull();
  });
  it('efektivní hlasitost = master × kategorie', () => {
    expect(effectiveVolume({ master: 0.5, effects: 0.5, ambient: 1, voice: 0 }, 'effects')).toBe(0.25);
    expect(effectiveVolume({ master: 0.5, effects: 0.5, ambient: 1, voice: 0 }, 'voice')).toBe(0);
  });
});

describe('nastavení: úložiště', () => {
  it('bez záznamu použije detekovanou kvalitu, uložení a načtení je shodné', () => {
    const st = memStore();
    expect(loadSettings(st, 'medium')).toEqual(defaultSettings('medium'));
    const s = { ...defaultSettings('low'), fov: 70 };
    saveSettings(st, s);
    expect(JSON.parse(st.data[SETTINGS_KEY]).v).toBe(SETTINGS_VERSION);
    expect(loadSettings(st, 'high')).toEqual(s);
  });
  it('poškozený JSON → výchozí, override z URL se neukládá', () => {
    const st = memStore({ [SETTINGS_KEY]: '{nope' });
    expect(loadSettings(st, 'high')).toEqual(defaultSettings('high'));
    const o = loadSettings(st, 'high', 'low');
    expect(o.quality).toBe('low');
    expect(st.data[SETTINGS_KEY]).toBe('{nope');
  });
  it('plné úložiště: zápis to ohlásí a starý vzhled i šatník zůstanou', () => {
    const st = memStore(), look = sanitizeLook({ top: 0x123456 });
    expect(saveSettings(st, { ...defaultSettings(), look, outfits: saveOutfit(undefined, 'work', look) })).toBe(true);
    const full: KeyValueStore = { getItem: (k) => st.getItem(k), setItem() { throw new DOMException('full', 'QuotaExceededError'); } };
    expect(saveSettings(full, { ...defaultSettings(), look: sanitizeLook({ top: 0x654321 }) })).toBe(false);
    const kept = loadSettings(full, 'medium');
    expect(kept.look?.top).toBe(0x123456);
    expect(kept.outfits?.work?.top).toBe(0x123456);
  });
  it('úložiště, které hází výjimky (soukromé okno)', () => {
    const bad: KeyValueStore = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
    expect(loadSettings(bad, 'low')).toEqual(defaultSettings('low'));
    expect(saveSettings(bad, defaultSettings())).toBe(false);
    expect(saveSettings(null, defaultSettings())).toBe(false);
    expect(loadSettings(null, 'medium').quality).toBe('medium');
  });
});

describe('přehledové textury', () => {
  it('Nízká 2048, ostatní úrovně 4096; uložit jde jen 2048 nebo 4096', () => {
    for (const [q, p] of Object.entries(QUALITY_PRESETS)) expect(p.farTexturePx).toBe(q === 'low' ? 2048 : 4096);
    // starší uložená Nízká položku nemá a dostane ji z předvolby
    expect(migrateSettings({ v: SETTINGS_VERSION, quality: 'low' }).farTexturePx).toBe(2048);
    expect(migrateSettings({ farTexturePx: 2048 }).farTexturePx).toBe(2048);
    expect(migrateSettings({ farTexturePx: 1234 }).farTexturePx).toBe(4096);
  });
});

it('výchozí minimapa, trvalá ulice a uložená volba', () => {
  expect(migrateSettings({ v: 4, miniZoom: 99 })).toMatchObject({ miniZoom: 0, streetAlways: true });
  const store = memStore();
  saveSettings(store, { ...defaultSettings(), miniZoom: -1, streetAlways: false });
  expect(loadSettings(store, 'low')).toMatchObject({ miniZoom: -1, streetAlways: false });
});

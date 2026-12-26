import { describe, expect, it } from 'vitest';
import { initialQuality } from '../../src/settings/Settings';
import { mobileProfile, loadMobileSettings, mobileDefaults } from '../../src/core/mobileProfile';

const tablet = { gpu: 'ANGLE (Qualcomm, Adreno (TM) 750)', memory: 8, cores: 8, touch: true };
const android = 'Mozilla/5.0 (Linux; Android 14) Chrome/142 Safari/537.36';
const phone = { quality: 'medium', fpsLimit: 30 } as const;
const high = { quality: 'high', fpsLimit: 60 };
const low = { quality: 'low', fpsLimit: 30 };

describe('První start na dotyku', () => {
  it('telefon podle kratší strany, stejně v obou orientacích', () => {
    const pixel = { ...tablet, gpu: 'Mali-G715' };
    expect(mobileProfile(pixel, android, 412, 923)).toEqual(phone);
    expect(mobileProfile(pixel, android, 923, 412)).toEqual(phone);
    expect(mobileProfile(tablet, android, 599, 1280)).toEqual(phone);
  });
  it('tablet potřebuje i paměť, jádra a známou grafiku', () => {
    expect(mobileProfile(tablet, android, 1280, 800)).toEqual(high);
    expect(mobileProfile({ ...tablet, cores: 6 }, android, 600, 1280)).toEqual(high);
    for (const patch of [{ memory: undefined }, { memory: 6 }, { cores: 5 }, { gpu: 'WebKit WebGL' }]) {
      expect(mobileProfile({ ...tablet, ...patch }, android, 800, 1280)).toEqual(phone);
    }
    for (const patch of [{ memory: 4 }, { cores: 2 }, { gpu: 'ANGLE SwiftShader' }]) {
      expect(mobileProfile({ ...tablet, ...patch }, android, 800, 1280)).toEqual(low);
    }
  });
  it('Safari s desktopovým označením na iPadu nepoužije výchozí Ultra pro Mac', () => {
    const safari = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15';
    const ipad = { touch: true, gpu: 'Apple GPU', cores: 8 };
    const profile = mobileProfile(ipad, safari, 1024, 1366, 5);
    expect(profile?.quality ?? initialQuality(ipad, false)).toBe('medium');
    expect(profile).toEqual(phone);
    expect(mobileProfile(ipad, safari, 1366, 1024, 2)).toEqual(phone);
    expect(mobileProfile(ipad, safari, 1024, 1366, 1)).toBeNull();
    expect(mobileProfile(tablet, safari, 1024, 1366, 5)).toBeNull();
    const mac = { ...ipad, touch: false };
    expect(mobileProfile(mac, safari, 1440, 900, 0)).toBeNull();
    expect(initialQuality(mac, false)).toBe('ultra');
  });
  it('dotykový notebook ani samotný mobilní prohlížeč profil nezapnou', () => {
    expect(mobileProfile(tablet, 'Mozilla/5.0 (Windows NT 10.0; ARM64)', 1280, 800)).toBeNull();
    expect(mobileProfile({ ...tablet, touch: false }, android, 412, 923)).toBeNull();
  });
});

describe('Volby na mobilu', () => {
  const read = (value: unknown) => loadMobileSettings({ getItem: () => JSON.stringify(value), setItem: () => {} }, phone, null, 'en');
  it('zapne přizpůsobení rozlišení i bez úložiště', () => {
    const fresh = loadMobileSettings(null, phone, null, 'en');
    expect(fresh).toMatchObject({ ...phone, language: 'en', pixelRatio: 1, autoResolution: true, ultraEffects: false });
    expect(read(fresh)).toEqual(fresh);
    expect(loadMobileSettings(null, { quality: 'high', fpsLimit: 60 }, null, 'cs')).toMatchObject({ pixelRatio: 1.5, autoResolution: true, fpsLimit: 60 });
  });
  it('přepne jen automatickou Ultra a ponechá snížení po pádu', () => {
    expect(read({ quality: 'ultra', qualityChosen: false, language: 'cs' })).toMatchObject({ ...phone, ultraEffects: false, language: 'cs' });
    expect(read({ quality: 'low', qualityChosen: false })).toMatchObject({ quality: 'low', autoResolution: true });
  });
  it('ponechá ruční grafiku i samostatnou volbu tempa včetně neomezené', () => {
    expect(read({ quality: 'ultra', qualityChosen: true, fpsLimit: 90 })).toMatchObject({ quality: 'ultra', fpsLimit: 90, ultraEffects: true });
    expect(read({ quality: 'medium', qualityChosen: true, autoResolution: false })).toMatchObject({ autoResolution: false });
    const manual = { ...mobileDefaults(phone, 'cs'), fpsLimit: 0 };
    expect(read(manual)).toEqual(manual);
    expect(mobileDefaults(phone, 'cs', read(manual))).toMatchObject({ ...phone, autoResolution: true });
    expect(loadMobileSettings(null, phone, 'low', 'cs')).toMatchObject({ quality: 'low', autoResolution: false });
  });
});

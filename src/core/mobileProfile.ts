import { identifyBrowser, isSoftwareRenderer } from '../settings/browserSupport';
import { applyPreset, matchPreset, migrateSettings, resetSettings, defaultSettings, SETTINGS_KEY, FPS_LIMITS,
  type DeviceInfo, type KeyValueStore, type Language, type Quality, type Settings } from '../settings/Settings';

export interface MobileProfile {
  quality: 'low' | 'medium' | 'high';
  fpsLimit: 30 | 60;
}

/** Rozměry obrazovky jsou v CSS pixelech. Otočení ani lišta prohlížeče nemění třídu zařízení.
 * Hrubý ukazatel nestačí, dotykový notebook má dál výchozí nastavení počítače. */
export function mobileProfile(device: DeviceInfo, userAgent: string, width: number, height: number, maxTouchPoints = 0): MobileProfile | null {
  if (!device.touch) return null;
  const { gpu, memory, cores } = device;
  // Safari na iPadu může mít totožný user agent s Macem (WWDC19, přednáška 203).
  const desktopIPad = maxTouchPoints > 1 && /\bMacintosh\b/i.test(userAgent) && /\bApple GPU\b/i.test(gpu ?? '');
  if (!desktopIPad && !identifyBrowser(userAgent).mobile) return null;
  if (isSoftwareRenderer(gpu) || (memory ?? Infinity) <= 4 || (cores ?? Infinity) <= 2) {
    return { quality: 'low', fpsLimit: 30 };
  }
  // Chrome může paměť zaokrouhlit na 8 GB. Bez údaje o paměti nebo grafice volíme opatrnější start.
  const tablet = Math.min(width, height) >= 600;
  if (tablet && (memory ?? 0) >= 8 && (cores ?? 0) >= 6 && gpu && /adreno|mali|immortalis|apple gpu/i.test(gpu)) {
    return { quality: 'high', fpsLimit: 60 };
  }
  return { quality: 'medium', fpsLimit: 30 };
}

export function mobileDefaults(profile: MobileProfile, language: Language, current?: Settings): Settings {
  const base = current ? resetSettings(current, profile.quality) : defaultSettings(profile.quality, language);
  return { ...base, fpsLimit: profile.fpsLimit, autoResolution: true };
}

/** Starší automatická Ultra není volba uživatele. Nižší stupeň po pádu ale nesmíme zase zvýšit. */
export function loadMobileSettings(store: KeyValueStore | null, profile: MobileProfile, override: Quality | null, language: Language): Settings {
  let s = mobileDefaults(profile, language);
  try {
    const raw = JSON.parse(store?.getItem(SETTINGS_KEY) ?? 'null');
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      s = migrateSettings(raw, profile.quality);
      if (!FPS_LIMITS.includes(raw.fpsLimit)) s.fpsLimit = profile.fpsLimit;
      if (!s.qualityChosen) {
        if (s.quality === 'ultra') s = applyPreset(s, profile.quality);
        // Automatické rozlišení u mobilní předvolby není ruční úprava.
        if (s.quality === 'custom' && s.autoResolution) s.quality = matchPreset({ ...s, autoResolution: false });
        if (s.quality !== 'custom') s.autoResolution = true;
      }
    }
  } catch { /* nedostupné nebo poškozené úložiště */ }
  return override ? applyPreset(s, override) : s;
}

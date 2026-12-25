// Vzduch a barevné ladění Ultra podle denní doby a počasí (docs/ULTRA.md). Čistá logika, kreslí UltraPipeline.
import { MathUtils } from 'three';
import { blueLate } from './ultraLight';

type V3 = readonly [number, number, number];

export interface AirLook {
  /** úbytek světla na metr u země a výška, ve které klesne na třetinu (m) */
  density: number; height: number;
  /** síla paprsků Slunce rozptýlených v oparu */
  shafts: number;
  /** jas a vyvážení bílé před tone mappingem */
  exposure: number; balance: V3;
  /** obvyklý jas obrazu (průměr logaritmů), při kterém se expozice nemění */
  meter: number;
  /** S-křivka, sytost, posun stínů a světel na obrazovce */
  contrast: number; saturation: number;
  /** o kolik se zjasní tmavé plochy (stín ulice, asfalt), světlé zůstanou */
  fill: number; shadows: V3; lights: V3;
}

interface Key extends AirLook { /** výška Slunce ve stupních */ e: number }

const KEYS: readonly Key[] = [
  { e: -12, density: 0.0011, height: 45, shafts: 0, exposure: 1.06, meter: 0.07, balance: [0.95, 0.98, 1.1], contrast: 0.22, fill: 0, saturation: 1.06, shadows: [-0.004, 0.0, 0.016], lights: [0.016, 0.004, -0.012] },
  { e: -4, density: 0.0014, height: 50, shafts: 0.2, exposure: 1.06, meter: 0.1, balance: [0.97, 0.99, 1.04], contrast: 0.24, fill: 0.05, saturation: 1.06, shadows: [-0.004, 0.001, 0.01], lights: [0.018, 0.004, -0.012] },
  { e: 2, density: 0.0015, height: 55, shafts: 0.4, exposure: 1.02, meter: 0.2, balance: [1.045, 1.0, 0.955], contrast: 0.2, fill: 0.1, saturation: 1.13, shadows: [-0.008, 0.001, 0.016], lights: [0.03, 0.01, -0.024] },
  { e: 12, density: 0.0005, height: 60, shafts: 0.36, exposure: 1.02, meter: 0.24, balance: [1.05, 1.0, 0.94], contrast: 0.18, fill: 0.2, saturation: 1.12, shadows: [-0.005, 0.0, 0.009], lights: [0.018, 0.008, -0.016] },
  { e: 30, density: 0.00022, height: 80, shafts: 0.36, exposure: 1, meter: 0.26, balance: [1.02, 1.0, 0.97], contrast: 0.17, fill: 0.28, saturation: 1.08, shadows: [-0.003, 0.0, 0.003], lights: [0.008, 0.004, -0.006] },
];
/** zataženo a déšť: studené tlumené barvy, vlhký vzduch */
const RAIN: AirLook = { density: 0.0026, height: 90, shafts: 0, exposure: 1.02, meter: 0.26, balance: [0.94, 0.99, 1.07], contrast: 0.22, fill: 0.2, saturation: 0.9, shadows: [-0.006, 0.0, 0.01], lights: [0.0, 0.002, 0.004] };

/** sněžení: měkké světlo bez ostrých stínů, světlý vzduch a bílá, která zůstane bílá */
const SNOW: AirLook = { density: 0.0032, height: 120, shafts: 0, exposure: 1.04, meter: 0.34, balance: [0.975, 1.0, 1.035], contrast: 0.12, fill: 0.16, saturation: 0.98, shadows: [-0.003, 0.0, 0.008], lights: [0.002, 0.002, 0.002] };

const mix = MathUtils.lerp;
const mix3 = (a: V3, b: V3, t: number): V3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
function blend(a: AirLook, b: AirLook, t: number): AirLook {
  return {
    density: mix(a.density, b.density, t), height: mix(a.height, b.height, t), shafts: mix(a.shafts, b.shafts, t),
    exposure: mix(a.exposure, b.exposure, t), meter: mix(a.meter, b.meter, t), balance: mix3(a.balance, b.balance, t), contrast: mix(a.contrast, b.contrast, t), fill: mix(a.fill, b.fill, t),
    saturation: mix(a.saturation, b.saturation, t), shadows: mix3(a.shadows, b.shadows, t), lights: mix3(a.lights, b.lights, t),
  };
}

/**
 * Kde začíná mlha dohledu v Ultra (m). Za jasného dne je Hrad z Karlova mostu
 * i z Letné ostrý (srovnání s fotografií v docs/VISUALS.md) a mlha jen kryje konec kreslené oblasti v poslední polovině dohledu. Za mlhy, srážek,
 * v noci a při nízkém Slunci zůstává začátek, jaký určilo počasí (`near`).
 */
export function clearFogNear(near: number, far: number, elevation: number, gloom: number): number {
  const clear = (1 - MathUtils.clamp(gloom, 0, 1)) ** 2 * MathUtils.smoothstep(elevation, 2, 12);
  return mix(near, Math.max(near, far * 0.5), clear);
}

/** elevation = výška Slunce ve stupních, gloom = 0–1 zatažená obloha a srážky, snowfall = sněžení, cover = sníh na zemi */
export function airLook(elevation: number, gloom: number, snowfall = 0, cover = 0): AirLook {
  let i = 0;
  while (i < KEYS.length - 2 && elevation > KEYS[i + 1].e) i++;
  const a = KEYS[i], b = KEYS[i + 1];
  const look = blend(a, b, MathUtils.clamp((elevation - a.e) / (b.e - a.e), 0, 1));
  // v noci nechá déšť teplé světlo lamp být, jen zhoustne vzduch
  const day = MathUtils.smoothstep(elevation, -8, 4), g = MathUtils.clamp(gloom, 0, 1);
  const wet = snowfall > 0 ? blend(RAIN, SNOW, MathUtils.clamp(snowfall * 1.5, 0, 1)) : RAIN;
  const out = { ...blend(look, wet, g * day), density: mix(look.density, wet.density, g) };
  if (cover <= 0) return out;
  // Sníh je třikrát světlejší než dlažba: ve dne se clona trochu přivře, aby na slunci zůstala kresba.
  // Po západu Slunce drží modrou oblohu, vůči které svítí okna a lampy.
  const blue = cover * MathUtils.smoothstep(elevation, -11, -4) * (1 - MathUtils.smoothstep(elevation, -3, 3));
  const late = blueLate(elevation);
  return {
    ...out, exposure: out.exposure * (1 - 0.12 * cover * day * (1 - g)), meter: out.meter * (1 + 0.35 * cover * day),
    balance: mix3(out.balance, mix3([0.9, 0.98, 1.13], [0.95, 0.99, 1.07], late), blue * 0.8), shadows: mix3(out.shadows, mix3([-0.012, 0.0, 0.026], [-0.007, 0.0, 0.015], late), blue),
  };
}

/**
 * Přizpůsobení oka: kolikrát zjasnit obraz s průměrným jasem `measured` proti obvyklému jasu `meter`. Jen část rozdílu
 * a v úzkých mezích, v noci užších: tmavá ulice má zůstat tmavá a pod lampou se nesmí obraz viditelně nadechovat.
 * Totéž počítá METER_FRAGMENT v UltraPipeline.
 */
export function eyeGain(measured: number, meter: number, night: number): number {
  const range = EYE_RANGE.day + (EYE_RANGE.night - EYE_RANGE.day) * MathUtils.clamp(night, 0, 1);
  return MathUtils.clamp((meter / Math.max(measured, 1e-4)) ** EYE_POWER, 1 / range, range);
}
export const EYE_POWER = 0.35;
export const EYE_RANGE = { day: 1.1, night: 1.12 };
/** rychlost přizpůsobení (1/s) */
export const EYE_SPEED = 0.9;

// Která nahrávka ruchu města má na daném místě, v danou hodinu a za daného počasí hrát a jak hlasitě. Čistá logika.
import { clamp01, smoothstep } from '../core/util';
import { doy, leafState } from '../world/seasons';
import type { AmbientCtx, AmbientEnv, AmbientLevels } from './ambienceMix';

type NatureLoop = 'chat' | 'leaves' | 'windBare' | 'crickets' | 'rainMetal' | 'rainWood';
export type CityLoop = 'cityDay' | 'cityNight' | 'crowd' | 'quay' | 'rainLight' | 'rainHeavy' | 'gutter' | NatureLoop;
export const CITY_LOOPS: readonly CityLoop[] = ['cityDay', 'cityNight', 'crowd', 'quay', 'rainLight', 'rainHeavy', 'gutter', 'chat', 'leaves', 'windBare', 'crickets', 'rainMetal', 'rainWood'];
export const silentLoops = (): Record<CityLoop, number> => Object.fromEntries(CITY_LOOPS.map((id) => [id, 0])) as Record<CityLoop, number>;

export interface SoundPlace {
  /** podíl směrů s blízkou stěnou 0–1 (okapy, odraz deště) */
  enclosure: number;
  /** pod klenbou podloubí: déšť je slyšet jen z ulice */
  covered: boolean;
  /** hlasitost trhu 0–1; jeho vlastní nahrávka zastupuje obecný ruch */
  market: number;
  /** v autě nebo ve voze MHD: déšť bubnuje do plechové střechy */
  vehicle?: boolean;
}

/** Olistění korun 0–1 podle nejběžnějšího pražského stromu. */
export const foliage = (month: number, day: number): number => leafState('lipa', doy(month + 1, day)).leaf;

/**
 * Hlasitosti smyček. Soubory mají zhruba −24 LUFS, násobek 0,4 tedy znamená asi −32 LUFS: rušná ulice ve dne.
 * Noc má být o více než 10 dB tišší než den, trh a prudký déšť naopak nejhlasitější.
 */
export function soundscape(env: AmbientEnv, c: AmbientCtx, levels: AmbientLevels, place: SoundPlace, out: Record<CityLoop, number>): Record<CityLoop, number> {
  const high = clamp01(env.height / 120);
  const muffle = 1 - 0.4 * c.snow;
  // Teplé večery od května do září: zahrádky a náplavka žijí déle než běžná pěší zóna.
  const season = c.month >= 4 && c.month <= 8 ? smoothstep(13, 20, c.temp) : 0;
  const evening = smoothstep(17, 19.5, c.hour) * (1 - smoothstep(22.5, 24, c.hour)) * season * (1 - c.rain);
  const crowd = clamp01(levels.crowd + 0.4 * env.crowd * evening);
  const night = 1 - smoothstep(0.12, 0.5, levels.traffic);
  const heavy = smoothstep(0.35, 0.85, c.rain), wet = smoothstep(0.02, 0.25, c.rain);
  const roof = place.covered ? 0.45 : 1;
  out.cityDay = 0.55 * Math.pow(levels.traffic, 0.9) * (1 - 0.35 * high);
  out.cityNight = 0.085 * night * muffle * (1 - 0.7 * wet);
  // Nahrávka trhu obsahuje i dav: mezi stánky ho nahradí celý a jeho smyčka se uvolní z paměti.
  out.crowd = 0.5 * crowd * (1 - place.market) * (1 - high);
  out.quay = 0.75 * levels.river * (1 - 0.8 * high);
  // Přechod mezi drobným a prudkým deštěm drží stálý výkon.
  out.rainLight = 0.32 * wet * Math.sqrt(1 - heavy) * roof;
  out.rainHeavy = 0.75 * Math.sqrt(heavy) * (0.7 + 0.3 * c.rain) * roof;
  out.gutter = 0.3 * smoothstep(0.12, 0.5, c.rain) * smoothstep(0.1, 0.5, place.enclosure) * (1 - high) * (place.vehicle ? 0.3 : 1);
  // V kabině je déšť slyšet hlavně o střechu, venku mezi stánky o prkna.
  if (place.vehicle) { out.rainLight *= 0.3; out.rainHeavy *= 0.4; }
  out.rainMetal = place.vehicle && !place.covered ? 0.6 * smoothstep(0.03, 0.7, c.rain) : 0;
  out.rainWood = place.vehicle ? 0 : 0.35 * smoothstep(0.03, 0.5, c.rain) * smoothstep(0.35, 0.9, place.market);
  // Několik lidí poblíž je šum pár hlasů, teprve plné náměstí zní jako dav.
  const few = smoothstep(0.03, 0.16, crowd) * (1 - smoothstep(0.3, 0.6, crowd));
  // V zeleni je po setmění lidí málo.
  const month = c.month + (c.day - 1) / 31, dark = 1 - smoothstep(-5, 2, c.elevation);
  out.chat = 0.13 * few * (1 - 0.5 * dark * env.park) * (1 - place.market) * (1 - high) * (place.vehicle ? 0.3 : 1);
  const leaf = foliage(c.month, c.day), blow = clamp01(c.wind / 11), cabin = place.vehicle ? 0.35 : 1;
  out.leaves = 0.55 * Math.pow(blow, 1.4) * leaf * (0.12 + 0.88 * env.park) * (1 - high) * cabin;
  // Holé větve, nároží a vyhlídky: hluboké hučení, které listí nepřekryje.
  out.windBare = 0.5 * clamp01(levels.wind) * (1 - 0.5 * leaf * env.park) * cabin;
  // Cvrčci a kobylky: teplé noci od července do září, nejvíc v zeleni; tvoří jen pozadí.
  out.crickets = 0.15 * smoothstep(5.6, 6.4, month) * (1 - smoothstep(8.6, 9.3, month)) * dark * smoothstep(11, 18, c.temp)
    * (1 - smoothstep(0.02, 0.2, c.rain)) * (0.08 + 0.92 * env.park) * (1 - high) * cabin;
  return out;
}

const ROOFED = new Set(['car', 'taxi', 'van', 'ambulance', 'fire', 'police', 'responseVan']);
/** vozidlo se zavřenou kabinou */
export const hasRoof = (kind: string | null | undefined): boolean => !!kind && ROOFED.has(kind);

export const MARKET_REACH = 170;

/** Hlasitost trhu podle vzdálenosti od stromu: mezi stánky plná, za rohem náměstí slábne, v dešti a sněhu je méně lidí. */
export function marketLevel(distance: number, c: Pick<AmbientCtx, 'rain' | 'snow'>): number {
  if (distance >= MARKET_REACH) return 0;
  const fall = 1 / (1 + (Math.max(0, distance - 28) / 24) ** 2);
  return fall * (1 - smoothstep(MARKET_REACH * 0.7, MARKET_REACH, distance)) * (1 - 0.4 * clamp01(c.rain)) * (1 - 0.15 * clamp01(c.snow));
}

/** Strana zdroje −1 až 1 pro posluchače s pohledem (sin yaw, cos yaw). Uvnitř zdroje zvuk obklopuje, proto je uprostřed. */
export function sourcePan(dx: number, dz: number, yaw: number, radius: number): number {
  const d = Math.hypot(dx, dz);
  if (d < 1e-3) return 0;
  const right = (-Math.cos(yaw) * dx + Math.sin(yaw) * dz) / d;
  return right * 0.85 * smoothstep(radius * 0.6, radius * 1.6, d);
}

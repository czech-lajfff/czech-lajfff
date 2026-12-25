// Čistá logika přistání (bez three.js): zpevněné plochy, vodítko ILS na HUD, hodnocení dosednutí.
// Souřadnice jsou lokální metry (x = východ, z = jih), kurzy v radiánech od severu po směru hodinových ručiček.
import type { AirportData, RunwayEnd, RunwayRec } from '../data/regionTypes';
import { t } from '../i18n';

/** sklon sestupové roviny ILS (3°) */
export const GLIDE_DEG = 3;
/** dosah vodítka od prahu (m) */
const ILS_RANGE = 18000;

/** obdélníková dráha / pruh pro přistání (osa z bodu a do b, šířka w) */
export interface Strip { ax: number; az: number; bx: number; bz: number; w: number }

export interface LandingZones {
  strips: Strip[];
  /** odbavovací plochy (polygony) */
  polys: number[][];
  /** pojezdové dráhy (osa, šířka) */
  ribbons: { w: number; p: number[] }[];
}

export function zonesFromAirport(a: AirportData, extra: Strip[] = []): LandingZones {
  return {
    strips: [...a.runways.map((r) => ({ ax: r.ends[0].x, az: r.ends[0].z, bx: r.ends[1].x, bz: r.ends[1].z, w: r.w })), ...extra],
    polys: a.aprons.map((p) => p.p),
    ribbons: a.taxiways,
  };
}

function distToSeg(x: number, z: number, ax: number, az: number, bx: number, bz: number): { d: number; t: number } {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
  return { d: Math.hypot(x - (ax + dx * t), z - (az + dz * t)), t };
}

function inRing(x: number, z: number, r: number[]): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const zi = r[i + 1], zj = r[j + 1];
    if ((zi > z) !== (zj > z) && x < ((r[j] - r[i]) * (z - zi)) / (zj - zi) + r[i]) inside = !inside;
  }
  return inside;
}

/** true, když bod leží na zpevněné ploše (dráha s okrajem `margin` m, pojezdová dráha, odbavovací plocha) */
export function onPavement(z: LandingZones, x: number, zz: number, margin = 8): boolean {
  for (const s of z.strips) {
    // včetně půlkruhu za koncem (obratiště)
    if (distToSeg(x, zz, s.ax, s.az, s.bx, s.bz).d <= s.w / 2 + margin) return true;
  }
  for (const r of z.ribbons) {
    const p = r.p;
    for (let i = 0; i < p.length - 2; i += 2) if (distToSeg(x, zz, p[i], p[i + 1], p[i + 2], p[i + 3]).d <= r.w / 2 + margin * 0.5) return true;
  }
  for (const p of z.polys) if (inRing(x, zz, p)) return true;
  return false;
}

/** kurz z bodu a do bodu b (0 = sever, π/2 = východ) */
export function course(ax: number, az: number, bx: number, bz: number): number {
  const c = Math.atan2(bx - ax, -(bz - az));
  return c < 0 ? c + Math.PI * 2 : c;
}
export function angleDelta(a: number, b: number): number {
  return ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
}

export interface IlsReading {
  /** dráha a konec, na který se přistává */
  runway: RunwayRec;
  end: RunwayEnd;
  /** vzdálenost k prahu podél osy (m, kladná = před prahem) */
  dist: number;
  /** boční odchylka od osy (m, kladná = vpravo od osy při pohledu ve směru přistání) */
  lateral: number;
  /** úhlová odchylka od osy ve stupních (kladná = letadlo vpravo, je třeba doleva) */
  locDeg: number;
  /** výška nad prahem (m) */
  height: number;
  /** odchylka od sestupové roviny ve stupních (kladná = letadlo nad rovinou) */
  gsDeg: number;
  /** cílová výška na sestupové rovině v této vzdálenosti (m nad prahem) */
  targetHeight: number;
}

/**
 * Odečet ILS pro daný konec dráhy: letadlo (x, y, z), práh ve výšce thrY. Osa přistání vede od prahu
 * kurzem end.course; letadlo je „před prahem“, když leží proti směru přistání.
 */
export function ilsReading(runway: RunwayRec, end: RunwayEnd, thrY: number, x: number, y: number, z: number): IlsReading {
  // jednotkový vektor ve směru přistání (kurz → x = sin, z = −cos)
  const ux = Math.sin(end.course), uz = -Math.cos(end.course);
  const rx = x - end.x, rz = z - end.z;
  const along = rx * ux + rz * uz; // kladné = za prahem (už nad dráhou)
  const dist = -along;
  // vpravo od směru přistání: (−uz, ux)
  const lateral = rx * -uz + rz * ux;
  const height = y - thrY;
  // dotyková zóna ~300 m za prahem: sestupová rovina míří tam
  const gd = Math.max(1, dist + 300);
  const targetHeight = Math.tan((GLIDE_DEG * Math.PI) / 180) * gd;
  const locDeg = (Math.atan2(lateral, Math.max(1, dist + runway.length)) * 180) / Math.PI;
  const gsDeg = (Math.atan2(height, gd) * 180) / Math.PI - GLIDE_DEG;
  return { runway, end, dist, lateral, locDeg, height, gsDeg, targetHeight };
}

/**
 * Výběr konce dráhy pro přiblížení: letadlo v dosahu ILS, před prahem, letí zhruba ve směru přistání
 * (do ±60°) a je v kuželu ±35° od osy. Vrací nejlépe zarovnaný konec, nebo null.
 */
export function pickApproach(runways: RunwayRec[], x: number, z: number, heading: number): { runway: RunwayRec; end: RunwayEnd } | null {
  let best: { runway: RunwayRec; end: RunwayEnd } | null = null, bs = Infinity;
  for (const r of runways) for (const end of r.ends) {
    const ux = Math.sin(end.course), uz = -Math.cos(end.course);
    const rx = x - end.x, rz = z - end.z;
    const dist = -(rx * ux + rz * uz);
    if (dist < -r.length * 0.9 || dist > ILS_RANGE) continue;
    const lat = rx * -uz + rz * ux;
    const cone = Math.abs(Math.atan2(lat, Math.max(1, dist + r.length)));
    const hd = Math.abs(angleDelta(heading, end.course));
    if (cone > (35 * Math.PI) / 180 || hd > Math.PI / 3) continue;
    const score = cone * 2 + hd + Math.max(0, dist) / ILS_RANGE;
    if (score < bs) { bs = score; best = { runway: r, end }; }
  }
  return best;
}

export interface Touchdown {
  /** svislá rychlost (m/s, záporná = klesání) */
  vy: number;
  /** náklon (rad) */
  roll: number;
  /** podélný sklon (rad, kladný = nos nahoru) */
  pitch: number;
  /** rychlost vůči zemi (m/s) */
  speed: number;
  gearDown: boolean;
  paved: boolean;
  water: boolean;
}

/** null = měkké dosednutí, jinak důvod havárie (text pro hráče v jazyce rozhraní) */
export function touchdownVerdict(td: Touchdown): string | null {
  if (td.water) return t('land.water');
  if (td.vy < -7) return t('land.hard');
  if (Math.abs(td.roll) > 0.5) return t('land.wing');
  if (td.pitch < -0.25 && td.speed > 15) return t('land.nose');
  if (!td.gearDown && td.speed > 8) return t('land.gear');
  if (!td.paved && td.speed > 14) return t('land.offRunway');
  return null;
}

/** při pojíždění: sjetí ze zpevněné plochy ve vysoké rychlosti */
export function rolloutVerdict(speed: number, paved: boolean): string | null {
  return !paved && speed > 18 ? t('land.excursion') : null;
}

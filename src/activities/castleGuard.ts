// Rozpis návštěvnického programu, nikoli doba služby. Zdroje a odlišení sezóny stejnokroje: docs/ATTRACTIONS.md.
import type { GameTime } from '../core/GameTime';
import { FRAME } from '../world/castle/castlePlan';
import { GATE } from '../world/castle/courtyardModels';
import { archetypeIndex, BODIES, CUT } from '../people/archetypes';
import { generatePerson, type PersonLook } from '../people/generator';
import { PART } from '../people/rig';
import type { CastleUniform } from '../people/ultra/ultraGearLook';

export type GuardPhase = 'off' | 'watch' | 'change' | 'noon';
export function guardPhase(time: Pick<GameTime, 'hour' | 'seconds'>): GuardPhase {
  const hour = time.hour, elapsed = time.seconds % 3600;
  // Stojící dvojice je součástí brány i mimo program. Střídání běží jen v ohlášené hodiny.
  if (hour < 9 || hour > 18) return 'watch';
  // Délka animace je herní zkratka. Poslední vystoupení začíná v 18:00.
  if (hour === 12 && elapsed < 90) return 'noon';
  if (elapsed < 30) return 'change';
  return 'watch';
}

export function lightUniform(date: Date): boolean {
  // Přechod závisí na počasí. Pro hru přibližně od poloviny června do začátku září.
  const md = (date.getMonth() + 1) * 100 + date.getDate();
  return md >= 615 && md < 910;
}

/**
 * Stejnokroj podle data: světlý v létě, tmavý po zbytek roku a plášť v prosinci až únoru.
 * Období pláště je herní zkratka, veřejný zdroj ho neuvádí (docs/POSTAVY-ULTRA.md).
 */
export function guardUniform(date: Date): CastleUniform {
  if (lightUniform(date)) return 'light';
  const month = date.getMonth() + 1;
  return month === 12 || month <= 2 ? 'coat' : 'dark';
}

/** pleť a vlasy strážných: dospělí v aktivní službě, odstíny časté u české populace; hnědé a tmavě blond převažují, zrzavý je jeden */
const GUARDS: readonly [skin: number, hair: number][] = [
  [0xeac0a0, 0x4a3020], [0xf3d2b8, 0x8a6a42], [0xeac0a0, 0x6b4a2c], [0xf3d2b8, 0x2e2018], [0xeac0a0, 0x2e2018],
  [0xf3d2b8, 0xc9a66b], [0xeac0a0, 0x8a6a42], [0xf3d2b8, 0x6b4a2c], [0xeac0a0, 0x7a3a22], [0xd9a47c, 0x2e2018],
];

/**
 * Jednoduchá podoba strážného: společný střih družstva, liší se výškou, pletí a vlasy. Barvy patří obecnému
 * historizujícímu stejnokroji (jako `CASTLE_COLORS` v Ultra), záměrně ne skutečným uniformám Hradní stráže.
 */
export function guardLook(i: number, light: boolean): PersonLook {
  const look = generatePerson(203 + i, { temp: light ? 21 : 8 }, 'adult'), pal = look.palette;
  look.body = 0; look.height = BODIES[0].height * look.scale; look.cut = CUT.JACKET_WINTER; look.arch = archetypeIndex(0, CUT.JACKET_WINTER);
  [pal[PART.SKIN], pal[PART.HAIR]] = GUARDS[i % GUARDS.length];
  pal[PART.TOP] = pal[PART.SLEEVE] = light ? 0xa3a5a1 : 0x26392e;
  pal[PART.BOTTOM] = pal[PART.SHIN] = 0x54554f;
  pal[PART.ACCENT] = pal[PART.SPARE] = light ? 0x26392e : 0x5a2026; pal[PART.SHOES] = 0x222326;
  look.wear = undefined;
  return look;
}

// Rámec střídání: počátek uprostřed hlavní brány (GATE), +x do nádvoří, +z podél pilířů k jihu.
const [P0, P1] = [GATE.piers[3].p, GATE.piers[4].p], CA = Math.cos(FRAME.a), SA = Math.sin(FRAME.a);
const U = (P0[0] + P1[0]) / 2, V = (P0[1] + P1[1]) / 2, TURN = FRAME.a - Math.atan2(P1[0] - P0[0], P1[1] - P0[1]), CT = Math.cos(TURN), ST = Math.sin(TURN);
/** střed hlavní brány ve světě */
export const GUARD_AT = { x: FRAME.x + U * CA - V * SA, z: FRAME.z + U * SA + V * CA } as const;
/** strážní stojí na náměstí před pilíři brány */
const POST = -3.5;

/**
 * Místo účastníka střídání `sec` sekund po celé: 0 a 1 stojí na stráži, `march` dalších přichází od Matyášovy brány a odchází,
 * zbytek přihlíží na náměstí. Útvar projde branou ve dvojstupu a zastaví za ní, předává jen poslední dvojice vedle strážných.
 */
export function guardPlace(i: number, march: number, sec: number, end: number): { x: number; z: number; heading: number; walking: boolean; distance: number } {
  const side = i % 2 === 0 ? -1 : 1, travel = Math.min(12, sec, end - sec), outward = sec >= end - 12;
  let x = POST, z = side * 3.4, heading = -Math.PI / 2, walking = false, distance = 0;
  if (march && i < 2 + march) {
    // poslední dvojice a dosavadní strážní si vymění místa dvěma mírně odlišnými oblouky, aby jedna postava neprošla druhou
    const post = i < 2, relief = post || i >= march, last = march / 2 - 1;
    const row = post ? last : Math.floor((i - 2) / 2), handover = Math.min(1, Math.max(0, (sec - 12) / 5));
    const formation = relief ? (post ? handover : 1 - handover) : 1, dx = 12.6 - travel + (row - last) * 1.25, dz = -side * 2.7;
    x += formation * dx + (relief ? Math.sin(Math.PI * handover) * (post ? 0.45 : -0.45) : 0);
    z += formation * dz;
    const swapping = relief && handover > 0 && handover < 1;
    walking = swapping || (formation === 1 && (sec < 12 || outward));
    if (swapping) heading = Math.atan2(post ? dx : -dx, post ? dz : -dz);
    else if (outward && formation === 1) heading = Math.PI / 2;
    distance = swapping ? handover * Math.hypot(dx, dz) : outward ? 12 - travel : travel;
  } else if (i >= 2 + march) {
    const k = i - 2 - march;
    x = POST - 2 - k * 1.25; z = -4.2 - (k % 2) * 0.7; heading = -0.14 * (2 - k);
  }
  return { x: GUARD_AT.x + x * CT - z * ST, z: GUARD_AT.z + x * ST + z * CT, heading: heading - TURN, walking, distance };
}

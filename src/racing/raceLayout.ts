// Rozmístění nočního srazu (#1144): dvě řady aut čelem do uličky, hloučky lidí a organizátor. A rošt na startu.
// Stejná noc dá stejnou podobu. Čistá logika.
import { mulberry32 } from '../core/util';
import type { CarBody } from '../vehicles/carSpecs';
import type { Meet } from './raceMeet';
import type { RaceTrack } from './raceTrack';

export interface Place { x: number; z: number; h: number }
export interface MeetCar extends Place { body: CarBody; color: string; open: boolean }
export type Pose = 'stand' | 'wait' | 'point' | 'wave';
export interface MeetPerson extends Place { seed: number; pose: Pose }
export interface MeetLayout { cars: MeetCar[]; people: MeetPerson[]; organiser: MeetPerson }

/** polovina uličky, rozestup aut a nejvýš lidí: hustota zůstává v rozpočtu běžného davu */
const AISLE = 4.6, GAP = 3.2;
export const MAX_PEOPLE = 16;
const BODIES: readonly CarBody[] = ['coupe', 'hatchback', 'coupe', 'sedan', 'liftback', 'hatchback', 'estate'];
const COLORS = ['#1f4fa3', '#b3261e', '#e8e8e4', '#23262b', '#e0a21b', '#2f7d4f', '#6a6f78', '#7a2f7f'];

export function layoutMeet(m: Meet): MeetLayout {
  const { site } = m, rnd = mulberry32(m.seed ^ 0x5bd1), sin = Math.sin(site.h), cos = Math.cos(site.h);
  // u = podél uličky, w = napříč (vpravo kladně)
  const at = (u: number, w: number, h: number): Place => ({ x: site.x + sin * u - cos * w, z: site.z + cos * u + sin * w, h });
  const cars: MeetCar[] = [], people: MeetPerson[] = [], rows = Math.ceil(m.cars / 2);
  for (let i = 0; i < m.cars; i++) {
    const side = i % 2 ? 1 : -1, u = (Math.floor(i / 2) - (rows - 1) / 2) * GAP + (rnd() - 0.5) * 0.3;
    // čelo míří do uličky: auto vpravo hledí doleva
    const h = site.h + (side * Math.PI) / 2 + (rnd() - 0.5) * 0.08, open = rnd() < 0.55;
    cars.push({ ...at(u, side * (AISLE + 2.2), h), body: BODIES[Math.floor(rnd() * BODIES.length)], color: COLORS[Math.floor(rnd() * COLORS.length)], open });
    // u otevřené kapoty stojí jeden až dva lidé a dívají se do motoru
    if (open) for (let k = rnd() < 0.5 ? 2 : 1; k > 0; k--) {
      people.push({ ...at(u + (k === 2 ? 0.75 : -0.55), side * (AISLE - 0.9 - rnd() * 0.3), h + Math.PI), seed: Math.floor(rnd() * 1e9), pose: rnd() < 0.3 ? 'point' : 'stand' });
    }
  }
  // hlouček uprostřed uličky, tváří k sobě
  for (let g = 0; g < 2; g++) {
    const u0 = (g ? 1 : -1) * (rows * GAP * 0.25 + 1), n = 3 + Math.floor(rnd() * 2), turn = rnd() * 6;
    for (let k = 0; k < n; k++) {
      const a = turn + (k / n) * Math.PI * 2, p = at(u0 + Math.sin(a) * 0.95, Math.cos(a) * 0.95, 0), c = at(u0, 0, 0);
      people.push({ ...p, h: Math.atan2(c.x - p.x, c.z - p.z), seed: Math.floor(rnd() * 1e9), pose: rnd() < 0.15 ? 'wave' : 'stand' });
    }
  }
  people.length = Math.min(people.length, MAX_PEOPLE);
  // organizátor stojí na konci uličky a dívá se ven, odkud hráč přichází
  const organiser: MeetPerson = { ...at((rows * GAP) / 2 + 3.2, 0, site.h), seed: Math.floor(rnd() * 1e9), pose: 'wait' };
  return { cars, people, organiser };
}

/** Místo na startu; úzkou ulicí se stojí za sebou, v širší po dvou. Místo 0 patří hráči. */
export function gridSlot(tr: RaceTrack, i: number, field: number): { s: number; lat: number } {
  const wide = tr.right[0] - tr.left[0] > 2.4, row = wide ? Math.floor(i / 2) : i, rows = wide ? Math.ceil(field / 2) : field;
  return { s: 3 + (rows - 1 - row) * 7, lat: wide && i % 2 ? tr.left[0] : tr.right[0] };
}

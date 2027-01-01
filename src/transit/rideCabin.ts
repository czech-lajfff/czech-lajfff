// Vnitřek vozu, kterým hráč jede (nízká až vysoká kvalita): po dobu jízdy nahradí v dávce karoserií geometrii vozu, takže
// počet volání kreslení zůstává. Ultra má vlastní podrobný vnitřek (UltraTransit.ts). Čistá logika bez DOM.
import * as THREE from 'three';
import { dryBox } from '../city/dryRoom';
import { ColorGeo } from '../vehicles/colorGeo';
import { clearOfJoints } from './cabinSeats';
import { HIGH_FLOOR, HISTORIC_TRAM, LOW_FLOOR, TRAIN_CAR, TRAM_TYPES, ART_PROFILE, tramSectionLengths, type TramKind } from './models';

export type RideKind = TramKind | 'bus' | 'busLong' | 'trolley' | 'historic' | 'train' | 'single';
interface RideDoor { z: number; w: number; side: -1 | 0 | 1 }
interface RideSection { z0: number; z1: number; doors: RideDoor[] }
interface RideSpec {
  w: number; floor: number; belt: number; top: number; ceiling: number;
  sections: RideSection[];
  /** čelo s kabinou řidiče je na konci +z, záď na −z; false = průchod do dalšího vozu */
  cab: boolean; rear: boolean;
  outside: string; frame: string; seat: string;
}

/** výška očí sedícího cestujícího nad podlahou a předsunutí před střed sedáku (vlastní opěradlo neořízne blízká rovina) */
export const RIDER_EYE = 1.25, RIDER_LEAN = 0.12;
/** osa sedadel u okna; dál od stěny, než kam sahá ořezová rovina kamery (0,3 m) */
export const SEAT_X = 0.74;

/** jednoduchý cestující se do měkkého sedáku zaboří (m); nohy pak malým lidem visí méně */
export const SEAT_GIVE = 0.03;
/** sedadlo jednoduchého vnitřku vozu: horní plocha sedáku nad podlahou, opěradlo a posun sedícího dopředu, aby se do něj nevešel ani kabát (m) */
export const RIDE_SEAT = { top: 0.47, cushion: [0.45, 0.08, 0.43], back: [0.45, 0.56, 0.07], backY: 0.75, backZ: -0.24, tilt: 0.12, ahead: 0.025 } as const;
/** podélná lavice jednoduchého vozu metra: střed (x od osy vozu) a rozměry sedáku a opěradla, kde sedí cestující a výška sedáku (m) */
export const METRO_BENCH = { top: 0.46, cushion: { x: 0.98, sx: 0.5, sy: 0.15 }, back: { x: 1.16, y: 0.6, sx: 0.14, sy: 0.28 }, sit: 0.88 } as const;

const FLOOR = '#575b5e', LINER = '#c3c5c0', DARK = '#2b2f32', POLE = '#d9b23c', LIGHT = '#fffaf0';

const door = (z: number, w = 1.3, side: -1 | 0 | 1 = -1): RideDoor => ({ z, w, side });

function tramSections(kind: Exclude<TramKind, 'short'>): RideSection[] {
  const L = TRAM_TYPES[kind].carLength, J = ART_PROFILE[kind].gap, zF = L / 2 - 1;
  const lens = tramSectionLengths(kind), last = lens.length - 1;
  let z1 = zF;
  return lens.map((len, i) => {
    const z0 = z1 - len, side = kind === 'kt8' ? 0 : -1, zc = (z0 + z1) / 2;
    // prostřední články moderního vozu mají dveře blíž středovému kloubu, pod středem stojí podvozek
    const doors = [door(i === 0 ? z1 - 1.1 : i === last ? z0 + 1.1 : kind === 'modern' ? zc + (i === 1 ? -2 : 2) : zc, 1.3, side)];
    z1 = z0 - J;
    return { z0, z1: z0 + len, doors };
  });
}

export function rideSpec(kind: RideKind): RideSpec {
  const low = { w: 2.44, floor: LOW_FLOOR, belt: 1.08, top: 2.22, ceiling: 2.56, cab: true, rear: true, outside: '#da332e', frame: DARK, seat: '#8d3a34' };
  const bus = { ...low, w: 2.5, belt: 1.05, top: 2.4, ceiling: 2.7 };
  const half = TRAIN_CAR / 2;
  switch (kind) {
    case 'short': return { ...low, w: 2.48, floor: HIGH_FLOOR, belt: 1.55, top: 2.45, ceiling: 2.84, frame: '#efe4cc', sections: [{ z0: -6, z1: 6, doors: [door(5.1, 1.2), door(0.2, 1.2), door(-5.1, 1.2)] }] };
    case 'bus': return { ...bus, sections: [{ z0: -5.65, z1: 5.4, doors: [door(4.65, 1.2), door(0.4, 1.2), door(-4.55, 1.2)] }] };
    case 'busLong': case 'trolley': return { ...bus, sections: [{ z0: -1.7, z1: 8.3, doors: [door(7.55, 1.2), door(2.2, 1.2)] }, { z0: -8.55, z1: -2.3, doors: [door(-3.4, 1.2), door(-7.6, 1.2)] }] };
    case 'historic': return { ...low, w: HISTORIC_TRAM.width, floor: 0.72, belt: 1.72, top: 2.42, ceiling: 2.92, outside: '#79242b', frame: '#59453a', seat: '#8a6238', sections: [{ z0: -3.9, z1: 3.9, doors: [door(3.45, 0.68, 0), door(-3.45, 0.68, 0)] }] };
    // vlaky: v patrovém sedí cestující nahoře, kde nejsou dveře
    case 'train': return { ...low, w: 2.76, floor: 2.42, belt: 3.02, top: 3.88, ceiling: 4.36, cab: false, rear: false, outside: '#e9ecee', frame: '#314e67', seat: '#40617f', sections: [{ z0: -half + 3, z1: half - 3, doors: [] }] };
    case 'single': return { ...low, w: 2.8, floor: 1.05, belt: 1.72, top: 2.8, ceiling: 3.42, cab: false, rear: false, outside: '#c9cbcd', frame: '#282e34', seat: '#40617f', sections: [{ z0: -half + 0.4, z1: half - 2, doors: [door(9.1, 1.6, 0), door(-9.1, 1.6, 0)] }] };
    default: return { ...low, ...(kind === 'modern' ? { belt: 0.98, top: 2.30 } : null), w: ART_PROFILE[kind].w, sections: tramSections(kind) };
  }
}

const dry = new Map<RideKind, readonly THREE.Matrix4[]>();
/** uzavřené články vozu pro déšť a sníh, s polovinou měchu nebo s kabinou řidiče na koncích */
export function dryCars(kind: RideKind): readonly THREE.Matrix4[] {
  let boxes = dry.get(kind);
  if (!boxes) {
    const s = rideSpec(kind), last = s.sections.length - 1;
    dry.set(kind, boxes = s.sections.map((c, i) => dryBox(s.w / 2, s.floor - 0.2, s.ceiling + 0.1, c.z0 - (i === last && s.rear ? 0.6 : 0.32), c.z1 + (!i && s.cab ? 0.6 : 0.32))));
  }
  return boxes;
}

/** sedadla (x, z) směrem dopředu, bez míst u dveří */
export function rideSeats(s: RideSpec): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  s.sections.forEach((c, i) => {
    const a = c.z0 + 0.55, b = c.z1 - (s.cab && !i ? 1.5 : 0.45);
    for (const x of [SEAT_X, -SEAT_X]) for (let z = b; z >= a; z -= 0.86)
      if (!c.doors.some((d) => (!d.side || d.side === Math.sign(x)) && Math.abs(d.z - z) < d.w / 2 + 0.42)) out.push({ x, z });
  });
  return out;
}

/** místo cestujícího ve voze s hráčem: sedící na sedadle, stojící v uličce kousek před ním, nikdy v měchu */
export function riderSpot(s: RideSpec, seat: { x: number; z: number }, standing: boolean): { x: number; z: number } {
  return standing ? { x: Math.sign(seat.x) * 0.22, z: clearOfJoints(seat.z + 0.4, s.sections) } : { x: seat.x, z: seat.z + RIDE_SEAT.ahead };
}

/** místo hráče: u pravého okna v zadní polovině prvního článku, takže vidí vnitřek, kabinu řidiče i ulici */
export function rideSeat(s: RideSpec): { x: number; z: number } {
  const c = s.sections[0], aim = c.z0 + (c.z1 - c.z0) * 0.3;
  return rideSeats(s).filter((p) => p.x < 0).reduce((a, b) => (Math.abs(b.z - aim) < Math.abs(a.z - aim) ? b : a));
}

export function rideGeometry(kind: RideKind): THREE.BufferGeometry {
  const s = rideSpec(kind), g = new ColorGeo(), lamps = new ColorGeo(), h = s.w / 2, first = s.sections[0], last = s.sections[s.sections.length - 1];
  const wall = (side: number, y0: number, y1: number, z0: number, z1: number, color: string) => {
    if (z1 - z0 < 0.02) return;
    g.span(side * (h - 0.05), side * (h - 0.015), y0, y1, z0, z1, LINER);
    g.span(side * (h - 0.015), side * h, y0, y1, z0, z1, color);
  };
  for (const [i, c] of s.sections.entries()) {
    g.span(-h + 0.02, h - 0.02, s.floor - 0.06, s.floor, c.z0, c.z1, FLOOR);
    g.span(-h + 0.02, h - 0.02, s.ceiling, s.ceiling + 0.05, c.z0, c.z1, LINER);
    for (const x of [-0.5, 0.5]) lamps.span(x - 0.07, x + 0.07, s.ceiling - 0.025, s.ceiling, c.z0 + 0.3, c.z1 - 0.3, LIGHT);
    for (const side of [-1, 1]) {
      const doors = c.doors.filter((d) => !d.side || d.side === side).sort((a, b) => a.z - b.z);
      let from = c.z0;
      for (const d of [...doors, null]) {
        const to = d ? d.z - d.w / 2 : c.z1;
        wall(side, s.floor - 0.1, s.belt, from, to, s.outside);
        // sloupky mezi okny
        const panes = Math.max(1, Math.round((to - from) / 1.5));
        for (let k = 0; k <= panes; k++) {
          const z = from + (to - from) * k / panes;
          g.span(side * (h - 0.06), side * h, s.belt, s.top, z - 0.045, z + 0.045, s.frame);
        }
        if (!d) break;
        from = d.z + d.w / 2;
        // křídla dveří: práh, rám, svislá spára a madla
        wall(side, s.floor - 0.1, s.floor + 0.12, to, from, DARK);
        for (const z of [to + 0.03, d.z, from - 0.03]) g.span(side * (h - 0.05), side * h, s.floor + 0.12, s.top, z - 0.03, z + 0.03, DARK);
        for (const z of [to - 0.1, from + 0.1]) if (z > c.z0 + 0.1 && z < c.z1 - 0.1) g.span(side * (h - 0.44) - 0.017, side * (h - 0.44) + 0.017, s.floor, s.ceiling, z - 0.017, z + 0.017, POLE);
      }
      wall(side, s.top, s.ceiling + 0.05, c.z0, c.z1, s.outside);
      g.span(side * (h - 0.46) - 0.015, side * (h - 0.46) + 0.015, s.ceiling - 0.28, s.ceiling - 0.25, c.z0 + 0.2, c.z1 - (s.cab && !i ? 1.4 : 0.2), POLE);
      for (let z = c.z0 + 0.4; z < c.z1 - 0.3; z += 1.7) g.span(side * (h - 0.46) - 0.01, side * (h - 0.46) + 0.01, s.ceiling - 0.25, s.ceiling, z - 0.01, z + 0.01, POLE);
    }
    // měch do dalšího článku a rámy průchodu
    const next = s.sections[i + 1];
    if (next) {
      for (const side of [-1, 1]) g.span(side * (h - 0.16), side * (h - 0.1), s.floor - 0.06, s.ceiling + 0.05, next.z1, c.z0, DARK);
      g.span(-h + 0.1, h - 0.1, s.floor - 0.06, s.floor - 0.005, next.z1, c.z0, DARK);
      g.span(-h + 0.1, h - 0.1, s.ceiling - 0.06, s.ceiling + 0.05, next.z1, c.z0, DARK);
      for (const z of [c.z0, next.z1]) for (const side of [-1, 1]) g.span(side * (h - 0.34), side * (h - 0.05), s.floor, s.ceiling, z - 0.03, z + 0.03, LINER);
    }
  }
  for (const { x, z } of rideSeats(s)) {
    const { top, cushion, back, backY, backZ, tilt } = RIDE_SEAT;
    g.box(...cushion, x, s.floor + top - cushion[1] / 2, z, s.seat);
    g.box(...back, x, s.floor + backY, z + backZ, s.seat, -tilt);
    g.box(0.08, 0.39, 0.3, x, s.floor + 0.2, z, DARK);
    if (s.w > 2.7) { // vlak: dvojice sedadel
      const inner = x - Math.sign(x) * 0.47;
      g.box(0.45, 0.08, 0.43, inner, s.floor + 0.43, z, s.seat);
      g.box(0.45, 0.56, 0.07, inner, s.floor + 0.75, z - 0.24, s.seat, -0.12);
    }
  }
  if (s.cab) {
    // příčka kabiny řidiče do výšky pasu, čelní sklo se sloupky a pult
    const z = first.z1 - 0.9, f = first.z1 + 0.75;
    g.span(-h + 0.06, h - 0.06, s.floor, s.belt, z - 0.025, z + 0.025, LINER);
    for (const x of [-h + 0.09, -0.35, h - 0.09]) g.span(x - 0.03, x + 0.03, s.belt, s.ceiling, z - 0.025, z + 0.025, s.frame);
    g.span(-h + 0.1, h - 0.1, s.floor - 0.06, s.belt - 0.12, f - 0.05, f, s.outside);
    g.span(-h + 0.1, h - 0.1, s.floor + 0.5, s.floor + 0.56, f - 0.5, f - 0.05, DARK);
    g.span(-h + 0.1, h - 0.1, s.top, s.ceiling + 0.05, first.z1, f - 0.2, LINER);
    g.span(-h + 0.02, h - 0.02, s.floor - 0.06, s.floor, first.z1, f, FLOOR);
    for (const side of [-1, 1]) {
      g.span(side * (h - 0.05), side * h, s.floor - 0.1, s.belt, first.z1, f - 0.1, LINER);
      g.bar([side * (h - 0.14), s.belt - 0.12, f - 0.04], [side * (h - 0.14), s.ceiling, f - 0.24], 0.08, s.frame);
    }
  }
  const back = (z: number, solid: number) => {
    g.span(-h + 0.02, h - 0.02, s.floor - 0.1, solid, z - 0.05, z, LINER);
    g.span(-h + 0.02, h - 0.02, s.top, s.ceiling + 0.05, z - 0.05, z, LINER);
    for (const side of [-1, 1]) g.span(side * (h - 0.12), side * (h - 0.02), solid, s.top, z - 0.05, z, s.frame);
  };
  if (s.rear) back(last.z0, s.belt);
  else {
    // čelní stěny oddílu vlaku s dveřmi do chodby
    for (const z of [first.z1, last.z0]) {
      for (const side of [-1, 1]) g.span(side * 0.45, side * (h - 0.02), s.floor, s.ceiling, z - 0.03, z + 0.03, LINER);
      g.span(-0.45, 0.45, s.floor, s.ceiling, z - 0.015, z + 0.015, '#7f8b93');
      g.span(-0.24, 0.24, s.floor + 0.95, s.floor + 1.75, z - 0.02, z + 0.02, DARK);
    }
  }
  return merge(g.build(), lamps.build());
}

/** barvy vnitřku jsou posunuté o 2 a stropních světel o 4: podle toho je shader dávky (applyCabinLight) stíní a rozsvítí */
function merge(cabin: THREE.BufferGeometry, lamps: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry(), n = cabin.attributes.position.count;
  for (const name of ['position', 'normal', 'color'] as const) {
    const a = cabin.attributes[name].array as Float32Array, b = lamps.attributes[name].array as Float32Array, all = new Float32Array(a.length + b.length);
    all.set(a); all.set(b, a.length);
    if (name === 'color') for (let i = 0; i < all.length; i++) all[i] += i < a.length ? 2 : 4;
    out.setAttribute(name, new THREE.BufferAttribute(all, 3));
  }
  out.setIndex([...Array.from(cabin.index!.array), ...Array.from(lamps.index!.array, (i) => i + n)]);
  out.computeBoundingBox(); out.computeBoundingSphere();
  return out;
}

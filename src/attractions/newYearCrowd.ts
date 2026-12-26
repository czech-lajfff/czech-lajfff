// Jak na Silvestra stojí lidé na mostech a na náměstí: samotní, ve dvojicích a ve skupinkách. Čistá logika (testy v
// tests/unit/newYearCrowd.test.ts); pózy a předměty kreslí crowd.ts.
import { CROWD_POSE, type CrowdSpot } from '../people/crowdLayout';
import { STATE } from '../people/rig';

/** kolik lidí stojí spolu a jak často (součet od nuly); podíly jsou náš odhad */
const SIZES = [[1, 0.1], [2, 0.55], [3, 0.77], [4, 0.92], [5, 1]] as const;
/** podíl dvojic, které se drží za ruce */
const HANDS = 0.45;
/** co dělají ruce ostatních (součet od nuly): většina je má volně podél těla */
const POSES = [[STATE.STAND, 0.38], [STATE.LISTEN, 0.72], [STATE.FOLDED, 0.78], [CROWD_POSE.GLASS, 0.87], [CROWD_POSE.PHONE, 0.94], [CROWD_POSE.SPARKLER, 1]] as const;
/** rozestup ramen dvojice (m) a nejmenší vzdálenost dvou lidí z různých skupinek */
const PAIR = 0.62, APART = 0.7;

export interface Member { /** vpravo podél zábradlí a dopředu od středu skupinky (m) */ x: number; z: number; /** natočení proti směru, kam skupinka hledí */ turn: number; pose: number }
const from = <T>(table: readonly (readonly [T, number])[], r: number): T => table.find(([, w]) => r < w)![0];

/** Skupinka hledící do +z: dvojice vedle sebe, větší v oblouku čelem k sobě s jedním, kdo právě mluví. `reach` = její poloměr. */
export function company(rnd: () => number): { members: Member[]; reach: number } {
  const n = from(SIZES, rnd()), pose = () => from(POSES, rnd());
  if (n === 1) return { members: [{ x: 0, z: 0, turn: (rnd() - 0.5) * 0.9, pose: pose() }], reach: 0.3 };
  if (n === 2) {
    // za ruce drží levý z pohledu dvojice svou pravou; druhého přesně postaví `Crowd.joinHands`
    const hands = rnd() < HANDS, turn = hands ? 0 : 0.2 + 0.5 * rnd(), slip = hands ? 0 : (rnd() - 0.5) * 0.24;
    return { members: [{ x: -PAIR / 2, z: slip, turn, pose: hands ? CROWD_POSE.HAND_L : pose() }, { x: PAIR / 2, z: -slip, turn: -turn, pose: hands ? CROWD_POSE.HAND_R : pose() }], reach: PAIR / 2 + 0.3 };
  }
  // oblouk je otevřený dopředu, aby všichni viděli i na řeku; rozestup sousedů nejméně `APART`
  const arc = n === 5 ? 4.4 : n === 4 ? 3.8 : 3, r = Math.max(0.5, APART / (2 * Math.sin(arc / (n - 1) / 2))), talks = Math.floor(rnd() * n);
  const members = Array.from({ length: n }, (_, k) => {
    const a = Math.PI + (k / (n - 1) - 0.5) * arc + (rnd() - 0.5) * 0.08;
    return { x: r * Math.sin(a), z: r * Math.cos(a), turn: Math.atan2(-Math.sin(a), -Math.cos(a)) + (rnd() - 0.5) * 0.3, pose: k === talks ? STATE.TALK : pose() };
  });
  return { members, reach: r + 0.3 };
}

/** místa skupinky se středem (x, z), která hledí směrem `heading`; `ground` = výška země */
export function placeCompany(members: readonly Member[], x: number, z: number, heading: number, ground: (x: number, z: number) => number): CrowdSpot[] {
  const c = Math.cos(heading), s = Math.sin(heading);
  return members.map((m) => { const px = x + c * m.x + s * m.z, pz = z - s * m.x + c * m.z; return [px, ground(px, pz), pz, heading + m.turn, m.pose]; });
}

/** mřížka obsazených míst: `free` = nikdo není blíž než `APART` */
export class Occupancy {
  private readonly cells = new Map<number, [number, number][]>();
  private key(x: number, z: number): number { return (Math.floor(x) + 32768) * 65536 + Math.floor(z) + 32768; }
  free(x: number, z: number): boolean {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [px, pz] of this.cells.get(this.key(x + i, z + j)) ?? []) if (Math.hypot(px - x, pz - z) < APART) return false;
    return true;
  }
  add(x: number, z: number): void { const k = this.key(x, z), list = this.cells.get(k); if (list) list.push([x, z]); else this.cells.set(k, [[x, z]]); }
}

/** Jak silně se `s` sekund po půlnoci tleská (0–1): prvních 12 s všichni vybraní, do 35 s potlesk doznívá. */
export const midnightCheer = (s: number): number => (s < 0 || s >= 35 ? 0 : s < 12 ? 1 : 1 - (s - 12) / 23);

/** Má běžet fronta tleskajících variant (31. 12. od 23:45 až do konce oslavy 1. 1. ve 2:00)? */
export const shouldPrepareCheer = (day: { m: number; d: number }, hour: number): boolean =>
  (day.m === 12 && day.d === 31 && hour >= 23.75) || (day.m === 1 && day.d === 1 && hour < 2);

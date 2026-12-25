// Diváci podél maratonské trati: skupinky za zábranami, u startu a cíle hustěji (bez three.js).
import { STATE } from '../people/rig';
import { courseHalf } from './marathonWalk';

/** nejvýš diváků do 25 m od brány a po dvojicích dál (v Ultra víc), u stanoviště v historickém jádru a jinde */
export const SPECTATORS = { start: { near: 30, far: 14 }, startUltra: { near: 56, far: 24 }, core: 16, route: 9 } as const;
/** jak daleko podél trati od středu místa stojí (m) */
export const SPECTATOR_REACH = { start: 54, route: 62 } as const;
/** poloměr kolem diváka, který chodci obcházejí (m) */
export const SPECTATOR_R = 0.35;

/** `along` = metry po trati od středu místa, `out` = metry za přední řadou, `turn` = natočení proti kolmici k trati */
export interface Spectator { along: number; side: 1 | -1; out: number; turn: number; state: number }

/** Přední řada diváků od osy trati: za zábranou a mimo pás uzavřený pro chodce. */
export function spectatorOffset(width: number, barrier: number): number {
  return Math.max(barrier + 0.75, courseHalf(width) + SPECTATOR_R + 0.35);
}

const pose = (u: number): number => (u < 0.4 ? STATE.CLAP : u < 0.54 ? STATE.WAVE : u < 0.8 ? STATE.WAIT : STATE.STAND);

/** Skupinky po nejvýš `most` lidech v náhodném pořadí; vlastník je postaví popořadě, dokud nemá dost diváků. */
export function spectatorGroups(reach: number, rnd: () => number, most = 5): Spectator[][] {
  const out: Spectator[][] = [], taken: { side: number; a: number; b: number }[] = [];
  for (let tries = 0; tries < reach * 3; tries++) {
    const u = rnd(), n = Math.min(most, u < 0.14 ? 1 : u < 0.5 ? 2 : u < 0.76 ? 3 : u < 0.92 ? 4 : 5);
    const front = n > 3 ? n - 1 : n, side = rnd() < 0.5 ? 1 : -1, len = (front - 1) * 0.75;
    const a = -reach + rnd() * (2 * reach - len), b = a + len;
    if (taken.some((t) => t.side === side && a < t.b + 1.3 && b > t.a - 1.3)) continue;
    taken.push({ side, a, b });
    out.push(Array.from({ length: n }, (_, i): Spectator => {
      const back = i >= front;
      return {
        along: back ? a + len * 0.5 + 0.36 : a + i * 0.75 + (rnd() - 0.5) * 0.12, side,
        out: (back ? 0.8 : 0) + rnd() * 0.2, turn: (rnd() - 0.5) * 0.7,
        state: pose(rnd()),
      };
    }));
  }
  return out;
}

/** Dvě nepravidelné řady těsně za zábranami do 25 m od brány, nejhustší u ní; strany se střídají, druhá řada kouká mezerami první. */
export function gateSpectators(rnd: () => number): Spectator[][] {
  const row = (side: 1 | -1) => {
    const front: Spectator[] = [], all: Spectator[] = [];
    for (let tries = 0; tries < 400 && all.length < 60; tries++) {
      const back = front.length > 2 && rnd() < 0.4, u = rnd();
      const along = back ? front[Math.floor(rnd() * front.length)].along + (rnd() < 0.5 ? 0.42 : -0.42) : (rnd() < 0.5 ? 1 : -1) * 24.5 * u ** 1.7;
      const p: Spectator = { along, side, out: back ? 0.78 + rnd() * 0.25 : rnd() * 0.22, turn: (rnd() - 0.5) * 0.5, state: pose(rnd()) };
      if (all.some((q) => Math.hypot(q.along - p.along, q.out - p.out) < 0.62)) continue;
      all.push(p);
      if (!back) front.push(p);
    }
    return all;
  };
  const a = row(1), b = row(-1);
  return a.flatMap((p, i) => (b[i] ? [[p], [b[i]]] : [[p]]));
}

/** Strop chodců platí i s diváky v okolí: kolik chodců smí být, když je jich venku `want`. */
export const pedestriansWith = (spectators: number, want: number, limit: number): number => Math.max(0, Math.min(want, limit - spectators));

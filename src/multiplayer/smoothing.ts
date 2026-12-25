// Vyhlazení pohybu ostatních lidí ve společné procházce (#1226). Čistá logika bez three.js a bez sítě.
//
// Stav nese čas odesílatele. Příjemce si odhadne nejrychlejší doručení (posun hodin i cesta dohromady) a obraz
// pouští o kousek později, aby měl skoro vždy stav před i za zobrazeným okamžikem. O kolik později, určuje naměřené
// kolísání: samotné stálé zpoždění sítě rezervu nezvětšuje. Když data nedorazí, pohyb krátce pokračuje a oprava se rozloží.
import { F, TURN, stateChanged, type NetState } from './protocol.mjs';

/** nejmenší a největší rezerva proti kolísání (ms) */
export const MIN_DELAY = 70, MAX_DELAY = 500;
/** jak dlouho se smí pohyb domýšlet bez dat (ms) */
export const MAX_AHEAD = 250;
/** okno, ze kterého se odhaduje posun hodin a kolísání (ms) */
const WINDOW = 5000;
/** rychlejší přesun než tohle (m/s) je přemístění, ne pohyb: neprokládá se */
const MAX_TRAVEL = 120;

export interface RemotePose {
  x: number; y: number; z: number;
  heading: number; speed: number;
  pitch: number; roll: number; steer: number;
  pose: number; vehicle: number; body: number; paint: number; flags: number;
}

const wrap = (d: number) => ((d + TURN * 1.5) % TURN) - TURN / 2;
/** po zastavení se nic nedomýšlí, jinak by člověk přejel místo, kde stojí */
const moving = (a: NetState, b: NetState): boolean => b[F.speed] !== 0 && !jumped(a, b) && stateChanged(a, b);
const jumped = (a: NetState, b: NetState): boolean => a[F.vehicle] !== b[F.vehicle] || a[F.body] !== b[F.body]
  || a[F.unit] !== b[F.unit] || a[F.space] !== b[F.space] || a[F.place] !== b[F.place]
  || Math.hypot(b[F.x] - a[F.x], b[F.y] - a[F.y], b[F.z] - a[F.z]) / 100 > Math.max(3, (MAX_TRAVEL * (b[F.t] - a[F.t])) / 1000);

/** stav mezi `a` a `b`; k > 1 pokračuje v pohybu za `b` */
function mix(a: NetState, b: NetState, k: number): RemotePose {
  const at = (i: number) => a[i] + (b[i] - a[i]) * k;
  // póza, vozidlo, světla a lak se neprokládají; za posledním stavem platí poslední známé
  const s = k >= 1 ? b : a;
  const near = Math.min(1, k);
  const angle = (i: number) => (a[i] + (b[i] - a[i]) * near) / 1000;
  return {
    x: at(F.x) / 100, y: at(F.y) / 100, z: at(F.z) / 100,
    heading: ((a[F.heading] + wrap(b[F.heading] - a[F.heading]) * near) / TURN) * 2 * Math.PI,
    speed: (a[F.speed] + (b[F.speed] - a[F.speed]) * near) / 100,
    pitch: angle(F.pitch), roll: angle(F.roll), steer: angle(F.steer),
    pose: s[F.pose], vehicle: s[F.vehicle], body: s[F.body], paint: s[F.paint], flags: s[F.flags],
  };
}

/** poslední známé stavy jednoho člověka a jejich plynulé přehrávání */
export class RemoteTrack {
  private readonly states: NetState[] = [];
  private readonly arrivals: { at: number; transit: number; wait: number }[] = [];
  private play = NaN;
  private lastNow = NaN;
  private error = { x: 0, y: 0, z: 0 };
  /** použitá rezerva (ms), pro diagnostiku */
  delay = MIN_DELAY;
  /** kolikrát došla data a pohyb se domýšlel */
  starved = 0;
  private ahead = false;
  /** přehraný čas pohybu a jeho domyšlená část (ms) */
  readonly shown = { moving: 0, guessed: 0 };

  /** `maxDelay` = strop rezervy (ms): menší ukáže pohyb dřív, ale víc se ho domyslí */
  constructor(private readonly maxDelay = MAX_DELAY) {}

  /** `now` = místní čas příjmu (ms) */
  push(state: NetState, now: number): void {
    const last = this.states.at(-1);
    if (last && state[F.t] <= last[F.t]) return;
    const before = this.ahead ? this.raw(this.play) : null;
    let from = last;
    // člověk do okamžiku `still` stál: bez vloženého stavu by se rozchod roztáhl přes celou přestávku
    if (last && state[F.still] > last[F.t] && state[F.still] < state[F.t]) {
      from = last.slice();
      from[F.t] = state[F.still];
      this.states.push(from);
    }
    const transit = now - state[F.t];
    // známka života stojícího člověka o potřebné rezervě nic neříká
    const wait = from && stateChanged(from, state) ? now - from[F.t] : -Infinity;
    this.arrivals.push({ at: now, transit, wait });
    while (this.arrivals.length > 1 && this.arrivals[0].at < now - WINDOW) this.arrivals.shift();
    this.states.push(state);
    if (this.states.length > 64) this.states.splice(0, this.states.length - 64);
    if (before) {
      const after = this.raw(this.play)!;
      const d = { x: before.x - after.x, y: before.y - after.y, z: before.z - after.z };
      // velký rozdíl je přemístění, ten se nevyhlazuje
      if (Math.hypot(d.x, d.y, d.z) < 8) for (const k of ['x', 'y', 'z'] as const) this.error[k] += d[k];
      this.ahead = this.play > state[F.t];
    }
  }

  /** ms od posledního přijatého stavu */
  silence(now: number): number { return this.arrivals.length ? now - this.arrivals.at(-1)!.at : Infinity; }

  /** poloha pro snímek v místním čase `now` (ms) */
  sample(now: number): RemotePose | null {
    if (!this.states.length) return null;
    const dt = Number.isFinite(this.lastNow) ? Math.max(0, now - this.lastNow) : 0;
    this.lastNow = now;
    let fastest = Infinity, need = -Infinity;
    for (const a of this.arrivals) { fastest = Math.min(fastest, a.transit); need = Math.max(need, a.wait); }
    this.delay = Math.min(this.maxDelay, Math.max(MIN_DELAY, need - fastest + 10));
    const target = now - fastest - this.delay, off = target - (this.play + dt);
    // malý rozdíl se dožene nejvýš o 15 % rychlejším nebo pomalejším přehráváním, velký hned
    if (!(Math.abs(off) < 1000)) { this.play = target; this.error = { x: 0, y: 0, z: 0 }; }
    else this.play += dt * (1 + Math.min(0.15, Math.max(-0.15, off / 500)));
    while (this.states.length > 2 && this.states[1][F.t] <= this.play) this.states.shift();
    const last = this.states.at(-1)!, prev = this.states.at(-2);
    const ahead = this.play > last[F.t] && !!prev && moving(prev, last);
    if (ahead && !this.ahead) this.starved++;
    this.ahead = ahead;
    if (prev && moving(prev, last)) { this.shown.moving += dt; if (ahead) this.shown.guessed += dt; }
    const p = this.raw(this.play)!, fade = Math.exp(-dt / 120);
    for (const k of ['x', 'y', 'z'] as const) { this.error[k] *= fade; p[k] += this.error[k]; }
    return p;
  }

  private raw(t: number): RemotePose | null {
    const s = this.states, last = s.at(-1);
    if (!last) return null;
    if (s.length < 2) return mix(last, last, 1);
    if (t >= last[F.t]) {
      const prev = s.at(-2);
      if (!prev || !moving(prev, last)) return mix(last, last, 1);
      // domýšlení postupně slábne: po MAX_AHEAD člověk stojí
      const over = Math.min(MAX_AHEAD, t - last[F.t]), eased = over - (over * over) / (2 * MAX_AHEAD);
      return mix(prev, last, 1 + eased / Math.max(15, last[F.t] - prev[F.t]));
    }
    let i = s.length - 2;
    while (i > 0 && s[i][F.t] > t) i--;
    const a = s[i], b = s[i + 1];
    if (t <= a[F.t] || jumped(a, b)) return mix(a, a, 0);
    return mix(a, b, (t - a[F.t]) / (b[F.t] - a[F.t]));
  }
}

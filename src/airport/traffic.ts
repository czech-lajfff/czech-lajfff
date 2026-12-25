// Provoz na dráze 06/24 (provoz na 24, převládající západní vítr): střídavě přistání a vzlet jednoho
// dopravního letadla. Čistá logika polohy (bez three.js), Airport z ní staví mesh a hlídá aktivní dráhu.
import type { RunwayRec } from '../data/regionTypes';
import type { HeightFn } from './airportGeometry';

export type TrafficPhase = 'wait' | 'approach' | 'rollout' | 'lineup' | 'takeoff' | 'climb' | 'goaround';

const GLIDE = Math.tan((3 * Math.PI) / 180);
const CLIMB = Math.tan((7 * Math.PI) / 180);
/** pauza mezi operacemi (s) */
export const TRAFFIC_GAP = 60;

export class RunwayTraffic {
  phase: TrafficPhase = 'wait';
  /** odpočet do další operace (s) */
  timer = 20;
  /** další operace je přistání */
  nextLanding = true;
  x = 0; y = 0; z = 0;
  /** směr nosu (rad, rotace kolem osy y; 0 = +z) a klopení (rad, + nos nahoru) */
  heading = 0;
  pitch = 0;
  speed = 0;
  /** vzdálenost podél osy dráhy od prahu 24 ve směru provozu (m, záporná = před prahem) */
  s = 0;
  private ux: number; private uz: number;
  private bx: number; private bz: number;
  private thrY: number;
  readonly length: number;

  constructor(readonly runway: RunwayRec, private height: HeightFn) {
    const [a, b] = runway.ends; // a = práh 06 (západ), b = práh 24 (východ)
    const len = Math.hypot(a.x - b.x, a.z - b.z) || 1;
    this.length = len;
    this.ux = (a.x - b.x) / len; this.uz = (a.z - b.z) / len;
    this.bx = b.x; this.bz = b.z;
    this.thrY = height(b.x, b.z);
    this.heading = Math.atan2(this.ux, this.uz);
  }

  /** letadlo je vidět (probíhá operace) */
  get visible(): boolean { return this.phase !== 'wait'; }

  /** dráha je aktivní: letadlo na dráze, na konečném přiblížení do 5 km nebo nízko po vzletu */
  get active(): boolean {
    switch (this.phase) {
      case 'rollout': case 'lineup': case 'takeoff': return true;
      case 'approach': return this.s > -5000;
      case 'climb': return this.y - this.thrY < 150;
      default: return false;
    }
  }

  private place(): void {
    this.x = this.bx + this.ux * this.s;
    this.z = this.bz + this.uz * this.s;
  }

  /** hold = dráhu nelze použít (hráč v pásu dráhy, vlastní letadlo hráče na dráze nebo na přiblížení) */
  update(dt: number, hold: boolean): void {
    switch (this.phase) {
      case 'wait':
        this.timer -= dt;
        if (this.timer > 0 || hold) return;
        if (this.nextLanding) {
          this.phase = 'approach'; this.s = -7000; this.speed = 72; this.pitch = 0.04; this.y = this.thrY + 7300 * GLIDE;
        } else {
          this.phase = 'lineup'; this.s = 30; this.speed = 0; this.pitch = 0; this.timer = 8;
        }
        this.nextLanding = !this.nextLanding;
        break;
      case 'approach': {
        // přerušené přiblížení, když se dráha zablokuje před prahem
        if (hold && this.s < 0) { this.phase = 'goaround'; break; }
        this.s += this.speed * dt;
        const td = 300; // dosednutí za prahem
        this.y = this.thrY + Math.max(0, (td - this.s) * GLIDE);
        if (this.s >= td) { this.phase = 'rollout'; this.pitch = 0; this.y = this.height(this.x, this.z); }
        break;
      }
      case 'rollout':
        this.speed = Math.max(12, this.speed - 2.2 * dt);
        this.s += this.speed * dt;
        this.y = this.height(this.x, this.z);
        // sjezd z dráhy (letadlo zmizí na pojezdové dráze)
        if (this.speed <= 12.01 || this.s > this.length - 200) this.finish();
        break;
      case 'lineup':
        this.y = this.height(this.x, this.z);
        this.timer -= dt;
        if (this.timer <= 0) this.phase = 'takeoff';
        break;
      case 'takeoff':
        this.speed = Math.min(80, this.speed + 2.0 * dt);
        this.s += this.speed * dt;
        this.y = this.height(this.x, this.z);
        if (this.speed >= 75) { this.phase = 'climb'; }
        break;
      case 'climb':
      case 'goaround':
        this.speed = Math.min(85, this.speed + 1.5 * dt);
        this.s += this.speed * dt;
        this.pitch = Math.min(0.14, this.pitch + 0.08 * dt);
        this.y += this.speed * CLIMB * dt;
        if (this.s > this.length + 6000) this.finish();
        break;
    }
    this.place();
  }

  private finish(): void {
    this.phase = 'wait';
    this.timer = TRAFFIC_GAP;
    this.speed = 0;
  }
}

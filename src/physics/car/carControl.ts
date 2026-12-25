// Pocit z řízení: vyhlazení vstupu podle ovladače, úhel kol podle rychlosti, pomoc ve smyku. Bez enginu, čistá logika.
import { ALPHA_PEAK, lateralGrip, type CarModel, type Grip } from './carModel';

export type SteerDevice = 'keys' | 'gamepad' | 'touch';
export interface DriverInput {
  /** −1 brzda / zpátečka … 1 plyn */
  pedal: number;
  handbrake: boolean;
  /** −1 vpravo … 1 vlevo, jak přišlo z ovladače */
  steer: number;
  device: SteerDevice;
}

const clamp = (x: number, lo: number, hi: number): number => x < lo ? lo : x > hi ? hi : x;
const finite = (x: number): number => Number.isFinite(x) ? clamp(x, -1, 1) : 0;
/** mrtvá zóna páčky a mocnina křivky: malé výchylky jsou jemné, krajní dá pořád plné řízení */
const DEAD = 0.08, CURVE = 1.5;
/** směrová úchylka vozu (rad), od které volant sám dotáčí do smyku */
const COUNTER_FROM = 0.09;

/** Výchylka po mrtvé zóně a křivce (klávesy beze změny). */
export function shapeSteer(raw: number, device: SteerDevice): number {
  const x = finite(raw);
  if (device === 'keys') return x;
  const a = Math.abs(x);
  return a <= DEAD ? 0 : Math.sign(x) * ((a - DEAD) / (1 - DEAD)) ** CURVE;
}

/**
 * Vyhlazený povel řízení. Klávesa nabíhá po rampě (ve městě plný rejd asi za 0,25 s, na dálnici za 0,45 s), zpět na střed
 * rychleji; páčka a dotyk mají jen krátké zpoždění, které skryje skoky vzorkování.
 */
export class SteerFilter {
  value = 0;
  reset(): void { this.value = 0; }
  step(raw: number, device: SteerDevice, speed: number, dt: number): number {
    const want = shapeSteer(raw, device);
    if (device !== 'keys') return this.value += (want - this.value) * (1 - Math.exp(-dt / (device === 'touch' ? 0.07 : 0.045)));
    const back = want === 0 || want * this.value < 0;
    const rate = back ? 6 : 4 - 1.8 * clamp((Math.abs(speed) - 8) / 25, 0, 1);
    return this.value += clamp(want - this.value, -rate * dt, rate * dt);
  }
}

/**
 * Úhel, při kterém přední kola pracují těsně u vrcholu přilnavosti: větší by jen dřel a auto by hůř zatáčelo.
 * Plný povel tak při každé rychlosti znamená nejostřejší zatáčku, kterou auto opravdu projede.
 */
export function steerLimit(m: CarModel, speed: number, grip: Grip): number {
  const v2 = speed * speed;
  if (v2 < 1) return m.maxSteer;
  return Math.min(m.maxSteer, Math.atan(m.wheelbase * lateralGrip(grip) * 0.95 / v2) + 0.25 * ALPHA_PEAK);
}

/** Úhel kol: povel krát mez, ve smyku navíc dotočení po směru pohybu (kladné = doleva). */
export function steerAngle(m: CarModel, command: number, speed: number, slideAngle: number, grip: Grip): number {
  let a = command * steerLimit(m, speed, grip);
  const over = Math.abs(slideAngle) - COUNTER_FROM;
  if (over > 0 && speed > 3) a += Math.sign(slideAngle) * over * 0.8;
  return clamp(a, -m.maxSteer, m.maxSteer);
}

/** Úhel smyku, za který auto s ruční brzdou nepustí (rad), a dovolený bez ní. */
export const DRIFT_MAX = 0.6, SLIDE_MAX = 0.12;

/**
 * Stáčivé zrychlení stabilizace (rad/s²). Zasahuje jen při přetáčení (vůz se točí rychleji, než odpovídá volantu a
 * přilnavosti) a za mezním úhlem smyku; nedotáčivost ani běžnou jízdu nemění. S ruční brzdou nechá auto sklouznout,
 * jen nedovolí hodiny.
 */
export function stabilityYaw(m: CarModel, steer: number, vf: number, slideAngle: number, yawRate: number, grip: Grip, handbrake: boolean): number {
  if (vf < 4) return 0;
  const cap = lateralGrip(grip) / vf, want = clamp(vf * Math.tan(steer) / m.wheelbase, -cap, cap);
  let max = 6 * Math.min(1, grip.peak / 0.8);
  let a = 0;
  const extra = yawRate - want;
  if (!handbrake && Math.abs(extra) > 0.03 && extra * yawRate > 0) a -= extra * 4;
  // mez se ruční brzdou blíží s předstihem podle rychlosti stáčení, ať ji auto nepřeletí setrvačností
  const limit = handbrake ? DRIFT_MAX : SLIDE_MAX, over = Math.abs(slideAngle) + (handbrake ? Math.abs(yawRate) * 0.12 : 0) - limit;
  // záporný úhel smyku = vůz míří víc vlevo, než jede → stáčet doprava, a naopak
  if (over > 0 && handbrake) max *= 2;
  if (over > 0) a += Math.sign(slideAngle) * over * 14 - yawRate * Math.min(1, over * 6) * 2.5;
  return clamp(a, -max, max);
}

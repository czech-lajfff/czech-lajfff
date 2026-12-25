// Chůze, klus, očichávání a sed psa. Jedna póza pro podrobného i jednoduchého psa: poloha a náklon každé kosti v soustavě
// psa (+z vpřed, zem v y = 0). Fáze kroku se řídí ujetou dráhou, takže tlapka ve stoji na zemi neklouže.
import { DOG_BONES, dogForm, type DogForm, type DogType } from './dogRig';

export interface DogMotion {
  /** fáze kroku 0–1, vyhlazená rychlost (m/s), rozchozenost 0–1, podíl klusu 0–1 */
  phase: number; v: number; go: number; trot: number;
  /** očichávání a sed 0–1, čas v klidu (s) */
  sniff: number; sit: number; still: number;
  /** nálada ocasu 0–1 a jeho čas */
  wag: number; time: number;
  /** výška země pod předními a zadními tlapkami vůči psovi (m) */
  front: number; back: number;
}
export const newDogMotion = (): DogMotion => ({ phase: 0, v: 0, go: 0, trot: 0, sniff: 0, sit: 0, still: 0, wag: 0.2, time: 0, front: 0, back: 0 });

const B = (n: (typeof DOG_BONES)[number]) => DOG_BONES.indexOf(n);
const CHEST = B('chest'), PELVIS = B('pelvis'), NECK = B('neck'), HEAD = B('head'), TAIL = B('tailA'), TIP = B('tailB');
/** kohoutek: hřbet leží o poloměr hrudníku nad jeho kloubem */
export const dogHeight = (f: DogForm): number => f.bones[CHEST][1] + f.size.deep;
/** délka dvojkroku (m): při chůzi asi 1,4 výšky, v klusu víc */
export function dogStride(height: number, v: number): number { return height * (1.1 + 0.5 * Math.min(1.8, v / Math.sqrt(9.81 * height * 0.75))); }
/** od jaké rychlosti pes kluše; malý pes vedle člověka kluše, velký jde krokem */
export const trotSpeed = (height: number): number => 0.72 * Math.sqrt(9.81 * height * 0.75);

const ease = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt));
/** posune fáze o skutečně ujetou dráhu `moved` (m); `sniffing` a `resting` říkají, co pes dělá na místě */
export function stepDogMotion(m: DogMotion, type: DogType, moved: number, dt: number, sniffing: boolean, sits: boolean, happy: boolean): void {
  if (dt <= 0) return;
  const h = dogHeight(dogForm(type)), v = Math.min(8, moved / dt), slow = trotSpeed(h);
  m.v = ease(m.v, v, 10, dt);
  m.phase = (m.phase + Math.min(moved, 0.6) / dogStride(h, m.v)) % 1;
  m.go = ease(m.go, m.v > 0.08 ? Math.min(1, m.v / (slow * 0.45)) : 0, 9, dt);
  // klus drží, dokud pes výrazně nezpomalí
  m.trot = ease(m.trot, m.v > slow * (m.trot > 0.5 ? 0.9 : 1.05) ? 1 : 0, 5, dt);
  m.still = m.v < 0.06 && !sniffing ? m.still + dt : 0;
  m.sniff = ease(m.sniff, sniffing && m.v < 0.5 ? 1 : 0, 6, dt);
  m.sit = ease(m.sit, sits && m.still > 1.4 ? 1 : 0, m.still ? 3.2 : 7, dt);
  m.wag = ease(m.wag, happy ? 1 : 0.22, 3, dt);
  m.time += dt;
}

/** pořadí nohou (levá zadní, levá přední, pravá zadní, pravá přední) v chůzi a v klusu */
const WALK = { hl: 0, fl: 0.25, hr: 0.5, fr: 0.75 }, TROT = { hl: 0, fr: 0.03, hr: 0.5, fl: 0.53 } as Record<keyof typeof WALK, number>;
/** tlapka v kroku: `z` −1 až 1 (vpřed), `lift` 0–1 */
export function pawCycle(u: number, duty: number): { z: number; lift: number } {
  if (u < duty) return { z: 1 - 2 * (u / duty), lift: 0 };
  const s = (u - duty) / (1 - duty);
  return { z: -1 + 2 * s * s * (3 - 2 * s), lift: Math.sin(Math.PI * s) };
}

const angle = (y: number, z: number) => Math.atan2(-y, z);
const LEGS = (['hl', 'fl', 'hr', 'fr'] as const).map((name) => ({ name, front: name[0] === 'f', up: B(`${name}Upper`), lo: B(`${name}Lower`), me: B(`${name}Meta`), paw: B(`${name}Paw`) }));

export class DogPose {
  /** polohy kloubů (x, y, z), náklon a natočení kostí */
  readonly at = new Float32Array(DOG_BONES.length * 3);
  readonly pitch = new Float32Array(DOG_BONES.length);
  readonly yaw = new Float32Array(DOG_BONES.length);
  private form!: DogForm;

  private set(b: number, y: number, z: number, pitch: number, yaw = 0): void {
    this.at[b * 3] = this.form.bones[b][0]; this.at[b * 3 + 1] = y; this.at[b * 3 + 2] = z; this.pitch[b] = pitch; this.yaw[b] = yaw;
  }
  /** kloub `b` pevně spojený s kostí `on` */
  private hang(b: number, on: number): [number, number] {
    const r = this.form.bones, dy = r[b][1] - r[on][1], dz = r[b][2] - r[on][2], c = Math.cos(this.pitch[on]), s = Math.sin(this.pitch[on]);
    return [this.at[on * 3 + 1] + dy * c - dz * s, this.at[on * 3 + 2] + dy * s + dz * c];
  }
  /** bod klidové pózy na kosti `on` v soustavě psa */
  point(on: number, p: ArrayLike<number>, out: { x: number; y: number; z: number }): void {
    const r = this.form.bones[on], dx = p[0] - r[0], dy = p[1] - r[1], dz = p[2] - r[2], c = Math.cos(this.pitch[on]), s = Math.sin(this.pitch[on]);
    const y = dy * c - dz * s, z = dy * s + dz * c, cy = Math.cos(this.yaw[on]), sy = Math.sin(this.yaw[on]);
    out.x = this.at[on * 3] + dx * cy + z * sy; out.y = this.at[on * 3 + 1] + y; out.z = this.at[on * 3 + 2] - dx * sy + z * cy;
  }

  solve(form: DogForm, m: DogMotion): this {
    this.form = form;
    const r = form.bones, h = dogHeight(form), { sit, sniff, go, trot } = m, turn = Math.PI * 2 * m.phase;
    const chest = r[CHEST], hip = r[PELVIS], along = chest[2] - hip[2], slope = Math.atan2(m.front - m.back, along), mid = (m.front + m.back) / 2;
    // trup: v sedu záď klesne k zemi, při očichávání se předek sníží
    const bob = go * h * (0.007 + 0.012 * trot) * Math.cos(2 * turn + 0.6), sitHip = h * 0.37;
    const low = sniff * (1 - sit) * h * 0.1, cy = chest[1] + mid + (m.front - mid) * (1 - sit) + bob - low, reach = Math.hypot(hip[1] - chest[1], along), rest = angle(hip[1] - chest[1], -along);
    const hy = (hip[1] + m.back + bob) * (1 - sit) + (sitHip + m.back) * sit;
    // náklon spojnice hrudník–záď, aby záď vyšla do `hy`
    const lean = Math.asin(Math.max(-0.95, Math.min(0.95, (cy - hy) / reach))), tilt = angle(-Math.sin(lean), -Math.cos(lean)) - rest;
    const body = Math.atan2(Math.sin(tilt), Math.cos(tilt));
    this.set(CHEST, cy, chest[2] - sit * h * 0.06, body);
    // v sedu přední nohy stojí rovně: rameno nesmí být výš, než kam dosáhnou
    if (sit > 0.01) {
      const up = LEGS[1].up, lo = LEGS[1].lo, me = LEGS[1].me, paw = LEGS[1].paw, d = (a: number, b: number) => Math.hypot(r[a][1] - r[b][1], r[a][2] - r[b][2]);
      const most = r[paw][1] + d(me, paw) * 0.98 + (d(up, lo) + d(lo, me)) * 0.97 + m.front, over = this.hang(up, CHEST)[0] - most;
      if (over > 0) this.at[CHEST * 3 + 1] -= over;
    }
    const [py, pz] = this.hang(PELVIS, CHEST);
    this.set(PELVIS, py, pz, body - sit * 0.28 + sniff * 0.03);
    // krk a hlava: při očichávání čenich skoro na zem
    const [ny, nz] = this.hang(NECK, CHEST), nose = form.nose.at, far = Math.hypot(nose[1] - r[NECK][1], nose[2] - r[NECK][2]), up0 = angle(nose[1] - r[NECK][1], nose[2] - r[NECK][2]);
    const down = Math.asin(Math.min(0.97, Math.max(-0.5, (ny - m.front - h * 0.07) / far))) - up0;
    const nod = go * 0.035 * Math.sin(2 * turn) + 0.012 * Math.sin(m.time * 1.7) * (1 - go), look = 0.16 * Math.sin(m.time * 0.43) * Math.sin(m.time * 0.19 + 1) * (1 - sniff) * (1 - go * 0.7);
    const neck = (body * 0.25 + nod + go * 0.1) * (1 - sniff) + (down * 1.12 + 0.03 * Math.sin(m.time * 9)) * sniff + sit * 0.05;
    this.set(NECK, ny, nz, neck, look * 0.5);
    const [ey, ez] = this.hang(HEAD, NECK);
    this.set(HEAD, ey, ez, neck * (1 - sniff) * 0.45 + sniff * (down * 0.62 + 0.04 * Math.sin(m.time * 11)), look);
    this.at[HEAD * 3] = Math.sin(look * 0.5) * (ez - nz);
    // ocas: vrtí se a vsedě neprojde zemí
    const [ty, tz] = this.hang(TAIL, PELVIS), swing = Math.sin(m.time * (4 + 9 * m.wag)) * (0.1 + 0.5 * m.wag), t1 = r[TIP], t2 = form.size.tail;
    const free = (from: readonly number[], to: readonly number[], y: number, pitch: number) => {
      const l = Math.hypot(to[1] - from[1], to[2] - from[2]), a0 = angle(to[1] - from[1], to[2] - from[2]), s = Math.max(-1, Math.min(1, (y - m.back - form.size.tailR) / l));
      // směr vzad: sklon dolů nejvýš po zem
      const a = a0 + pitch, drop = Math.sin(a);
      return drop > s ? Math.PI - Math.asin(s) - a0 : pitch;
    };
    const tp = free(r[TAIL], t1, ty, body * (1 - sit) - go * 0.08);
    this.set(TAIL, ty, tz, tp, swing * 0.7);
    this.set(TIP, 0, 0, 0);
    const tail = { x: 0, y: 0, z: 0 }; this.point(TAIL, t1, tail);
    this.set(TIP, tail.y, tail.z, free(t1, t2, tail.y, body * (1 - sit) - go * 0.05), swing);
    this.at[TIP * 3] = tail.x;
    // nohy
    const stride = dogStride(h, m.v), duty = 0.63 - 0.15 * trot, amp = stride * duty * 0.5 * go;
    for (const leg of LEGS) {
      const { front, up, lo, me, paw } = leg, on = front ? CHEST : PELVIS;
      const off = WALK[leg.name] + (((TROT[leg.name] - WALK[leg.name] + 1.5) % 1) - 0.5) * trot, c = pawCycle((((m.phase + off) % 1) + 1) % 1, duty);
      const [uy, uz] = this.hang(up, on), step = front ? 0 : sit, ground = front ? m.front : m.back;
      const lift = c.lift * go, tuck = lift * (front ? 0.75 : 0.45);
      const foot = r[paw], fz0 = front ? foot[2] - sit * h * 0.02 : foot[2] * (1 - step) + (uz + h * 0.27) * step;
      const fy = foot[1] + ground + lift * h * (0.075 + 0.035 * trot), fz = fz0 + c.z * amp + (front ? -0.05 : 0.15) * h * go;
      // nárt: ve švihu se skládá dozadu, vsedě zadní leží na zemi
      const my = r[me][1] - foot[1], mz = r[me][2] - foot[2], roll = front ? 0 : c.lift ? 0 : Math.max(0, -c.z) * go * 0.35;
      const mp = tuck + roll - step * 1.25, cm = Math.cos(mp), sm = Math.sin(mp);
      let ay = fy + my * cm - mz * sm, az = fz + my * sm + mz * cm;
      const l1 = Math.hypot(r[lo][1] - r[up][1], r[lo][2] - r[up][2]), l2 = Math.hypot(r[me][1] - r[lo][1], r[me][2] - r[lo][2]);
      let dy = ay - uy, dz = az - uz, d = Math.hypot(dy, dz);
      const max = (l1 + l2) * 0.998, min = Math.abs(l1 - l2) * 1.05 + 1e-4;
      const k = d > max ? max / d : d < min ? min / d : 1;
      dy *= k; dz *= k; d *= k; ay = uy + dy; az = uz + dz;
      const bend = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)))), a = angle(dy, dz) + (front ? bend : -bend);
      const ky = uy - Math.sin(a) * l1, kz = uz + Math.cos(a) * l1;
      this.set(up, uy, uz, a - angle(r[lo][1] - r[up][1], r[lo][2] - r[up][2]));
      this.set(lo, ky, kz, angle(ay - ky, az - kz) - angle(r[me][1] - r[lo][1], r[me][2] - r[lo][2]));
      this.set(me, ay, az, mp);
      const [wy, wz] = this.hang(paw, me);
      this.set(paw, wy, wz, tuck * 1.3);
    }
    return this;
  }
}

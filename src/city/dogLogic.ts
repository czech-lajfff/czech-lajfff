import { mulberry32, pointInRing } from '../core/util';
import { newDogMotion } from './dogPose';
import type { DogType } from './dogRig';

// Evidence MHMP 2020: přibližně pes na 15 obyvatel. Převod na chodce, špička a místní váhy jsou odhad.
export function walkerChance(hour: number, temp: number, rain: number, park: boolean, centre: boolean) {
  const peak = Math.max(0, 1 - Math.abs(hour - 7) / 3, 1 - Math.abs(hour - 18) / 4);
  return ((park ? 2.8 : centre ? 0.55 : 1.5) / 15) * (0.55 + peak) * (1 - 0.7 * rain) * (temp < 0 ? 0.55 : 1);
}

/** délka městského vodítka i se smyčkou (m) */
export const LEASH = 1.35;
/** Průvěs uprostřed vodítka při vzdálenosti `d` od ruky k obojku (oblouk téže délky, nejvýš tak, aby se u malého psa nedotklo země). */
export function leashSag(d: number): number {
  return d >= LEASH ? 0 : Math.min(0.34, Math.sqrt((3 / 8) * d * (LEASH - d)));
}

export interface DogMark {
  x: number;
  y: number;
  z: number;
  life: number;
  print: boolean;
}
// Herní odhad pro Prahu, nikoli výsledek českého průzkumu; zdroje v docs/visuals/psi.md.
export const PICK_UP = 0.85;

/** Úklid po psovi: majitel přistoupí, předkloní se, uprostřed předklonu sebere sáček a vrátí se na svou trasu (s). */
export const CLEANUP = { step: 0.7, bend: 2.5, back: 0.6, reach: 0.6, maxStep: 0.45 } as const;
export interface DogCleanup { t: number; x: number; z: number; taken: boolean }
/** `step` 0–1 = kus cesty k hromádce, `bend` = fáze předklonu 0–1 (jen během něj). */
export function cleanupPose(t: number): { step: number; bend?: number; grab: boolean; done: boolean } {
  const { step, bend, back } = CLEANUP, grab = t >= step + bend / 2;
  if (t < step) return { step: t / step, grab, done: false };
  if (t < step + bend) return { step: 1, bend: (t - step) / bend, grab, done: false };
  return { step: Math.max(0, 1 - (t - step - bend) / back), grab, done: t >= step + bend + back };
}
/** Místo, odkud majitel na hromádku dosáhne; ze své trasy vykročí nejvýš o `maxStep`, aby nevstoupil do vozovky. */
export function cleanupSpot(x: number, z: number, mark: { x: number; z: number }, k: number): { x: number; z: number } {
  const dx = mark.x - x, dz = mark.z - z, d = Math.hypot(dx, dz) || 1;
  const step = Math.max(0, Math.min(CLEANUP.maxStep, d - CLEANUP.reach)) * k;
  return { x: x + (dx / d) * step, z: z + (dz / d) * step };
}

/** Polygon tagged leisure=dog_park; a point alone does not permit off-lead play. */
export interface DogRun {
  p: ArrayLike<number>;
  holes?: ArrayLike<number>[];
}

export interface DogRunPlay {
  run: DogRun;
  phase: 'follow' | 'throw' | 'fetch' | 'return';
  timer: number;
  elapsed: number;
  /** Where the dog waits for the throw and returns to: beside its owner. */
  startX: number;
  startZ: number;
  /** The ball leaves the owner's hand. */
  handX: number;
  handZ: number;
  targetX: number;
  targetZ: number;
}

export interface DogRunMotion {
  moving: boolean;
  holdOwner: boolean;
  ball?: { x: number; z: number; mode: 'flight' | 'ground' | 'carried'; progress?: number };
}

export function inDogRun(x: number, z: number, run: DogRun) {
  return pointInRing(x, z, run.p) && !run.holes?.some((h) => pointInRing(x, z, h));
}

/** Keep both the run to the ball and the return inside the mapped polygon and its holes. */
export function dogRunLineInside(ax: number, az: number, bx: number, bz: number, run: DogRun) {
  if (!inDogRun(ax, az, run) || !inDogRun(bx, bz, run)) return false;
  const rx = bx - ax, rz = bz - az;
  if (Math.hypot(rx, rz) < 1e-6) return true;
  const cuts = [0, 1];
  for (const ring of [run.p, ...(run.holes ?? [])]) {
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      const sx = ring[j] - ring[i], sz = ring[j + 1] - ring[i + 1];
      const den = rx * sz - rz * sx;
      if (Math.abs(den) < 1e-9) continue;
      const qx = ring[i] - ax, qz = ring[i + 1] - az;
      const t = (qx * sz - qz * sx) / den;
      const u = (qx * rz - qz * rx) / den;
      if (t > 1e-8 && t < 1 - 1e-8 && u >= -1e-8 && u <= 1 + 1e-8) cuts.push(t);
    }
  }
  cuts.sort((a, b) => a - b);
  for (let i = 1; i < cuts.length; i++) {
    const t = (cuts[i - 1] + cuts[i]) / 2;
    if (!inDogRun(ax + rx * t, az + rz * t, run)) return false;
  }
  return true;
}

/** Pick a short fetch target that lies in the polygon and can be reached and returned along one path. */
export function dogFetchTarget(x: number, z: number, run: DogRun, rnd: () => number) {
  for (let i = 0; i < 32; i++) {
    const angle = rnd() * Math.PI * 2;
    const distance = FETCH_MIN + rnd() * FETCH_SPAN;
    const tx = x + Math.sin(angle) * distance;
    const tz = z + Math.cos(angle) * distance;
    if (dogRunLineInside(x, z, tx, tz, run)) return { x: tx, z: tz };
  }
  return undefined;
}

function moveInDogRun(x: number, z: number, tx: number, tz: number, speed: number, dt: number, run: DogRun) {
  const dx = tx - x, dz = tz - z, distance = Math.hypot(dx, dz);
  if (distance < 1e-4 || !dogRunLineInside(x, z, tx, tz, run)) return { x, z, moving: false };
  const step = Math.min(distance, Math.max(0, speed * dt));
  return { x: x + dx / distance * step, z: z + dz / distance * step, moving: step > 0 };
}

const TOSS_SECONDS = 0.55;
const FETCH_MIN = 2;
const FETCH_SPAN = 6;
const FOLLOW_SPEED = 2.8;
const FETCH_SPEED = 4.2;
const RETURN_SPEED = 3.2;

/** Game cycle for off-lead following, a throw, the fetch run and the return to the owner. */
export function stepDogRun(dog: Dog, owner: { x: number; z: number; h: number }, run: DogRun, dt: number): DogRunMotion | null {
  if (!inDogRun(owner.x, owner.z, run)) {
    dog.play = undefined;
    return null;
  }
  if (!dog.play || dog.play.run !== run) {
    dog.play = {
      run,
      phase: 'follow',
      timer: 0.8 + dog.rnd() * 1.4,
      elapsed: 0,
      startX: owner.x,
      startZ: owner.z,
      handX: owner.x,
      handZ: owner.z,
      targetX: owner.x,
      targetZ: owner.z,
    };
    if (!inDogRun(dog.x, dog.z, run)) {
      dog.x = owner.x;
      dog.z = owner.z;
    }
  }
  const play = dog.play;
  if (!inDogRun(dog.x, dog.z, run)) {
    dog.x = owner.x;
    dog.z = owner.z;
  }

  if (play.phase === 'follow') {
    const c = Math.cos(owner.h), s = Math.sin(owner.h);
    const fx = owner.x + 0.79 * c + 0.64 * s;
    const fz = owner.z - 0.79 * s + 0.64 * c;
    const follow = inDogRun(fx, fz, run) ? { x: fx, z: fz } : { x: owner.x, z: owner.z };
    const step = moveInDogRun(dog.x, dog.z, follow.x, follow.z, FOLLOW_SPEED, dt, run);
    dog.x = step.x;
    dog.z = step.z;
    if (step.moving) dog.h = Math.atan2(follow.x - dog.x, follow.z - dog.z);
    play.timer -= dt;
    if (play.timer <= 0 && Math.hypot(dog.x - owner.x, dog.z - owner.z) <= 1.5) {
      const target = dogFetchTarget(owner.x, owner.z, run, dog.rnd);
      // Míč letí od páníčka, pes běží ze svého místa vedle něj: obě přímky musí zůstat ve výběhu.
      if (target && dogRunLineInside(dog.x, dog.z, target.x, target.z, run)) {
        play.startX = dog.x;
        play.startZ = dog.z;
        play.handX = owner.x;
        play.handZ = owner.z;
        play.targetX = target.x;
        play.targetZ = target.z;
        play.elapsed = 0;
        play.phase = 'throw';
        dog.h = Math.atan2(target.x - dog.x, target.z - dog.z);
      } else play.timer = 2 + dog.rnd() * 2;
    }
    return { moving: step.moving, holdOwner: false };
  }

  if (play.phase === 'throw') {
    play.elapsed += dt;
    const progress = Math.min(1, play.elapsed / TOSS_SECONDS);
    if (progress >= 1) {
      play.phase = 'fetch';
      play.elapsed = 0;
    }
    return {
      moving: false,
      holdOwner: true,
      ball: {
        x: play.handX + (play.targetX - play.handX) * progress,
        z: play.handZ + (play.targetZ - play.handZ) * progress,
        mode: 'flight',
        progress,
      },
    };
  }

  if (play.phase === 'fetch') {
    const step = moveInDogRun(dog.x, dog.z, play.targetX, play.targetZ, FETCH_SPEED, dt, run);
    dog.x = step.x;
    dog.z = step.z;
    if (step.moving) dog.h = Math.atan2(play.targetX - dog.x, play.targetZ - dog.z);
    if (Math.hypot(play.targetX - dog.x, play.targetZ - dog.z) < 0.12) {
      dog.x = play.targetX;
      dog.z = play.targetZ;
      play.phase = 'return';
    }
    return { moving: step.moving, holdOwner: true, ball: { x: play.targetX, z: play.targetZ, mode: 'ground' } };
  }

  const step = moveInDogRun(dog.x, dog.z, play.startX, play.startZ, RETURN_SPEED, dt, run);
  dog.x = step.x;
  dog.z = step.z;
  if (step.moving) dog.h = Math.atan2(play.startX - dog.x, play.startZ - dog.z);
  if (Math.hypot(play.startX - dog.x, play.startZ - dog.z) < 0.12) {
    dog.x = play.startX;
    dog.z = play.startZ;
    play.phase = 'follow';
    play.timer = 2.5 + dog.rnd() * 3.5;
  }
  return {
    moving: step.moving,
    holdOwner: true,
    ball: { x: dog.x + Math.sin(dog.h) * 0.16, z: dog.z + Math.cos(dog.h) * 0.16, mode: 'carried' },
  };
}
export function dogProfile(seed: number, chance: number) {
  const rnd = mulberry32(seed ^ 0x5d06);
  if (rnd() >= chance) return;
  const r = rnd();
  // první tři podíly podle evidence plemen, zbytek (odhad): čtvrtina malých, polovina středních kříženců, čtvrtina velkých
  const shape: DogType =
    r < 0.093
      ? 'terrier'
      : r < 0.148
        ? 'dachshund'
        : r < 0.192
          ? 'retriever'
          : (['terrier', 'mutt', 'mutt', 'shepherd'] as const)[Math.floor(rnd() * 4)];
  return {
    shape,
    name: ['Ben', 'Max', 'Bety'][Math.floor(rnd() * 3)],
    coat: Math.floor(rnd() * 5),
    timer: 4 + rnd() * 16,
    bag: false,
    stops: 0,
    walkLeft: 100 + rnd() * 80,
    targetX: 0,
    targetZ: 0,
    play: undefined as DogRunPlay | undefined,
    bin: undefined as { x: number; z: number } | undefined,
    pickup: undefined as DogMark | undefined,
    clean: undefined as DogCleanup | undefined,
    rnd,
    x: NaN,
    z: NaN,
    y: 0,
    h: 0,
    /** kde a jaká byla naposledy změřená výška (`groundHolds`) */
    gx: 0, gy: NaN, gz: 0,
    /** kam se natáčí */
    heading: 0,
    sniff: 0,
    /** právě ho někdo hladí */
    petted: false,
    /** sedne si, když páníček déle stojí (odhad: dva psi ze tří) */
    sits: ((seed >>> 5) & 0xffff) % 3 > 0,
    motion: newDogMotion(),
  };
}
export type Dog = NonNullable<ReturnType<typeof dogProfile>>;

/** Čistá logika plynulého sledování kamery; nezávisí na three.js ani na délce snímku. */

/**
 * Exponenciální sledování cíle, který se během snímku rovnoměrně posunul z `from` do `to`.
 * Na rozdíl od prostého `lerp` drží při stálé rychlosti stejný odstup, i když délka snímků kolísá.
 */
export function followLinear(value: number, from: number, to: number, rate: number, dt: number): number {
  if (dt <= 0) return value;
  const lag = (to - from) / dt / rate;
  return to - lag + (value - from + lag) * Math.exp(-rate * dt);
}

/** Výška sleduje cíl pomaleji (schody, obrubníky, dlažba), ale nikdy se neopozdí o víc než `maxLag`. */
export function followHeight(value: number, from: number, to: number, rate: number, dt: number, maxLag: number): number {
  const next = followLinear(value, from, to, rate, dt);
  return Math.max(to - maxLag, Math.min(to + maxLag, next));
}

export interface ArmState {
  arm: number;
  /** rameno nic nezkracuje a kopíruje přání (kolečko myši, přechod do vozidla) */
  free: boolean;
  /** rychlost návratu (m/s) */
  speed: number;
  /** jak dlouho je za kamerou volno (s) */
  clear: number;
}

export const freeArm = (arm: number): ArmState => ({ arm, free: true, speed: 0, clear: 0 });

/** Mez ramene očekávaná za `time` sekund podle pohybu postavy a otáčení pohledu. */
export interface ArmForecast { time: number; limit: number }

/** Za tak dlouho po uvolnění se rameno začne vracet; mezi sloupy podloubí tak kamera nepumpuje. */
export const ARM_HOLD = 0.35;
const ARM_ACCEL = 5;
const ARM_MAX_SPEED = 3.2;
const ARM_EASE = 2.6;
/** nejrychlejší předčasné zkrácení; zbytek dorovná tvrdá mez */
const ARM_SHRINK = 16;

/**
 * Jeden krok délky ramene. `desired` už je vyhlazené přání, `limit` je tvrdá mez (zeď za kamerou) a platí okamžitě,
 * `forecast` rameno zkracuje dopředu tak, aby se na budoucí mez dostalo včas a plynule.
 */
export function stepArm(state: ArmState, desired: number, limit: number, dt: number, forecast: readonly ArmForecast[] = []): ArmState {
  const from = state.free ? desired : Math.min(state.arm, desired);
  let shrink = 0;
  for (const { time, limit: next } of forecast) if (next < from) shrink = Math.max(shrink, (from - next) / Math.max(time, dt, 1e-3));
  shrink = Math.min(shrink, ARM_SHRINK);
  if (shrink > 0 || limit < from) return { arm: Math.max(0, Math.min(limit, from - shrink * dt)), free: false, speed: 0, clear: 0 };
  if (state.free) return freeArm(desired);
  const clear = state.clear + dt;
  if (clear < ARM_HOLD) return { arm: from, free: false, speed: 0, clear };
  const goal = Math.min(desired, limit);
  const speed = Math.min(ARM_MAX_SPEED, state.speed + ARM_ACCEL * dt, (goal - from) * ARM_EASE + 0.05);
  const arm = Math.min(goal, from + speed * dt);
  return arm >= desired - 1e-3 ? freeArm(desired) : { arm, free: false, speed, clear };
}

/** Spodní mez nad zemí: nahoru rychle a nikdy pod `hard`, dolů pomalu. Vrací zdvih kamery nad její běžnou výšku. */
export function stepFloorLift(lift: number, y: number, soft: number, hard: number, dt: number): number {
  const want = Math.max(0, soft - y);
  const next = want + (lift - want) * Math.exp(-(want > lift ? 14 : 5) * dt);
  return Math.max(next, hard - y, 0);
}

/** pohled přes rameno: největší odsazení od postavy (m) */
export const SHOULDER = 0.42;
/** jak daleko do stran se hledá zeď (m); od této vzdálenosti už záběru nevadí */
export const SIDE_REACH = 1.8;
const SIDE_TIGHT = 1;
const roomy = (room: number): number => Math.max(0, Math.min(1, (room - SIDE_TIGHT) / (SIDE_REACH - SIDE_TIGHT)));

/** Kam odsadit kameru: běžně vpravo, u zdi po pravé straně na volnou levou, mezi dvěma zdmi na střed. */
export function shoulderWish(right: number, left: number): number {
  const r = roomy(right);
  return SHOULDER * (r - (1 - r) * roomy(left));
}

/** Volno po straně: zeď platí hned, uvolnění se dotahuje pozvolna, aby kamera mezi sloupy nepřebíhala. */
export function stepRoom(room: number, seen: number, dt: number): number {
  return Math.min(seen, room + 0.9 * dt);
}

/** nejnižší úhel kamery při sklonění pod průchod (rad) */
const DROP_FLOOR = 0.06;

/** O kolik snížit úhel kamery (rad), aby zeď nad průchodem nezakryla výhled; `blocked` ověří daný úhel. */
export function overheadDrop(pitch: number, blocked: (pitch: number) => boolean): number {
  if (pitch <= DROP_FLOOR || !blocked(pitch)) return 0;
  for (const share of [0.5, 1]) {
    const drop = (pitch - DROP_FLOOR) * share;
    if (!blocked(pitch - drop)) return drop;
  }
  // obyčejná zeď za kamerou: sklonění by nepomohlo, rameno se jen zkrátí
  return 0;
}

// „Něco se děje“: jeden zdroj pozornosti pro zásahy, požár, nehodu i honičku. Kolemjdoucí do místa nevstoupí, část se jich
// na chvíli zastaví a dívá se, ostatní se cestou ohlížejí. Čistá logika bez three.js.
export interface ScenePoint { x: number; z: number }
/** Vlastník smí polohy a pole kdykoli změnit (jedoucí auto, nosítka na cestě k sanitce). */
export interface SceneSpot {
  x: number; y: number; z: number;
  /** volný prostor pro posádku (m); lidé drží odstup aspoň `KEEP_AWAY` */
  radius: number;
  /** odkud si dění ještě všimnou (m), výchozí `WATCH_RANGE`, u většího místa jeho okraj a 12 m navíc */
  reach?: number;
  /** kam povede cesta z místa (záď sanitky): i ta musí zůstat volná */
  way?: ScenePoint | null;
  /** na co se dívají, když to není střed místa (`y` = výška očí cíle) */
  focus?: { x: number; y: number; z: number } | null;
  /** jen projíždí (honička): lidé se za ním otočí, ale nezastaví se a nikam neustupují */
  passing?: boolean;
  /** po kolika sekundách zájem sám skončí; bez něj trvá do uvolnění místa */
  seconds?: number;
}

/** Co si chodec o dění pamatuje, dokud je v dohledu. */
export interface SceneWatch { spot: SceneSpot; until: number; turn: boolean; done: boolean; fled: boolean; /** místo už skončilo, dokoukává */ over?: boolean }

export interface SceneWalker { x: number; y: number; z: number; dir: number; seed: number; sceneWatch?: SceneWatch }

/** Dění si všimne, kdo je blíž (m) a má na ně volný výhled. */
export const WATCH_RANGE = 20;
/** nejmenší odstup přihlížejících od místa i od cesty z něj (m) */
export const KEEP_AWAY = 4;
/** hlava se od těla otočí nejvýš o tolik (rad), dál se natáčí celý člověk */
export const HEAD_TURN = 70 * Math.PI / 180;
/** za chůze se trup natočí nejvýš o tolik (rad), aby nohy nešly bokem */
export const TORSO_TURN = 0.4;

export const reachOf = (s: SceneSpot): number => s.reach ?? Math.max(WATCH_RANGE, s.radius + 12);
export const keepOf = (s: SceneSpot): number => Math.max(KEEP_AWAY, s.radius);

/** Nejbližší bod místa nebo cesty z něj. */
function nearest(s: SceneSpot, x: number, z: number): ScenePoint {
  if (!s.way) return s;
  const dx = s.way.x - s.x, dz = s.way.z - s.z, l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - s.x) * dx + (z - s.z) * dz) / l2)) : 0;
  return { x: s.x + dx * t, z: s.z + dz * t };
}
export function sceneDistance(s: SceneSpot, x: number, z: number): number {
  const p = nearest(s, x, z);
  return Math.hypot(p.x - x, p.z - z);
}

/** Vede přímá trasa směrem `tx, tz` skrz místo nebo přes cestu z něj? */
function leadsThrough(s: SceneSpot, x: number, z: number, tx: number, tz: number, spare: number): boolean {
  const l = Math.hypot(tx, tz) || 1, side = (p: ScenePoint) => ((p.x - x) * tz - (p.z - z) * tx) / l;
  const a = side(s), b = s.way ? side(s.way) : a;
  return a * b < 0 || Math.min(Math.abs(a), Math.abs(b)) < keepOf(s) + spare + 0.2;
}

/** Nejbližší dění v dosahu (výhled ověřuje volající); `passing = false` vynechá to, co jen projíždí. */
export function sceneNear(spots: Iterable<SceneSpot>, x: number, y: number, z: number, passing = true): SceneSpot | null {
  let spot: SceneSpot | null = null, best = Infinity;
  for (const s of spots) {
    const d = sceneDistance(s, x, z);
    if ((passing || !s.passing) && d < best && d < reachOf(s) && Math.abs(s.y - y) < 2.5) { spot = s; best = d; }
  }
  return spot;
}

/** asi třetina lidí se u dění zastaví */
export const stops = (seed: number): boolean => seed % 3 === 0;
/** kdo jde dál, střídá ohlédnutí (asi 2,5 s) a pohled před sebe (asi 2 s) */
export const glances = (seed: number, now: number): boolean => (now + seed % 23 * 0.37) % 4.5 < 2.5;

/**
 * Krok chodce u dění; `tx, tz` je směr trasy pro `dir = 1`, `sees` = má volný výhled. Vrací místo, u kterého chodec stojí
 * a dívá se, nebo null, když jde dál (případně už otočený zpátky). Nikdy ho neposouvá stranou, aby nevstoupil do vozovky.
 * `spare` = o kolik metrů blíž může být někdo ze skupiny, za kterou rozhoduje: otočí se o to dřív.
 */
export function stepSceneWatch(ped: SceneWalker, spots: Iterable<SceneSpot>, tx: number, tz: number, now: number, sees = true, spare = 0): SceneSpot | null {
  const spot = sceneNear(spots, ped.x, ped.y, ped.z, false);
  if (!spot) {
    // po odjezdu se nerozejdou všichni naráz: každý ještě chvíli postojí
    const w = ped.sceneWatch;
    if (w && w.until > now) {
      if (!w.over) { w.over = true; w.until = Math.min(w.until, now + 0.5 + ped.seed % 7 * 0.4); }
      return w.spot;
    }
    if (w?.turn && w.until > 0) ped.dir = -ped.dir;
    ped.sceneWatch = undefined;
    return null;
  }
  if (ped.sceneWatch?.spot !== spot) ped.sceneWatch = { spot, until: 0, turn: false, done: false, fled: false };
  const w = ped.sceneWatch, near = nearest(spot, ped.x, ped.z), d = Math.hypot(near.x - ped.x, near.z - ped.z), keep = keepOf(spot);
  const toward = ((near.x - ped.x) * tx + (near.z - ped.z) * tz) * ped.dir > 0;
  if (d < keep) {
    // Kdo je uvnitř, odejde kratší cestou; na slepém konci trasy zůstane stát.
    w.until = 0;
    if (!toward) return null;
    if (w.fled) return spot;
    ped.dir = -ped.dir;
    w.fled = w.done = true;
    return null;
  }
  if (w.until > 0) {
    if (now < w.until) return spot;
    w.until = 0; w.done = true;
    if (w.turn) ped.dir = -ped.dir;
    w.turn = false;
    return null;
  }
  // Každý stojí jinak daleko a jinak dlouho, aby nevznikla řada.
  const watcher = stops(ped.seed) && sees && !w.done, edge = keep + spare + 0.3 + ped.seed % 5 * 0.45;
  if (watcher && (!toward || d < keep + spare + 1 + ped.seed % 7)) {
    w.turn = false; w.until = now + 5 + ped.seed % 6;
    return spot;
  }
  // Trasa vede skrz místo: na okraji se ohlédne a vrátí se.
  if (!toward || d > (w.done ? keep + spare + 0.3 : edge) || !leadsThrough(spot, ped.x, ped.z, tx, tz, spare)) return null;
  w.turn = true; w.until = now + (stops(ped.seed) && !w.done ? 5 + ped.seed % 6 : 1.2 + ped.seed % 4 * 0.4);
  return spot;
}

export interface Pose { turn: number; head: boolean }
/**
 * Natočení těla proti směru, kterým by člověk stál nebo šel (`off` = o kolik je dění od toho směru, −π až π), a jestli se k dění
 * dívá i hlavou. Kdo stojí, natočí se celý; kdo jde, jen trup a jen když dění nemá za zády.
 */
export function attend(off: number, still: boolean, glancing: boolean, out: Pose): Pose {
  out.turn = 0; out.head = false;
  if (still) { out.turn = off; out.head = true; }
  else if (glancing && Math.abs(off) < HEAD_TURN + TORSO_TURN) { out.turn = Math.max(-TORSO_TURN, Math.min(TORSO_TURN, off)); out.head = true; }
  return out;
}

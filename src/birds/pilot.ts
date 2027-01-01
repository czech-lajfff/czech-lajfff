// Řízení ptáka bez three.js (#1806): vstup na povely letu, náraz do domů a země, usednutí a vzlet, meze letu.
import { bounce, stallSpeed, step, STEP, type BirdControl, type BirdState, type Vec } from './flight';
import type { BirdSpec } from './species';

/** co pták potřebuje vědět o městě */
export interface BirdGround {
  /** nejvyšší pevný povrch (zem, střecha, most) nejvýš v `below` */
  surface(x: number, z: number, below: number): number;
  water(x: number, z: number): boolean;
  /** vytlačení z kolmé stěny; `nx`, `nz` je normála od stěny */
  wall(x: number, z: number, r: number, y: number): { x: number; z: number; hit: boolean; nx: number; nz: number };
  /** úseky kolizí v okolí: jejich horní hrana je zábradlí, parapet, zídka nebo lavička */
  edges?(x: number, z: number, r: number): readonly BirdEdge[];
  /** uvnitř domu: zdi končí u okapu a pod šikmou střechou by se jinak prolétlo */
  inside?(x: number, z: number, y: number): boolean;
}

/** tělo pro kolize: stejný obal jako u zdí (`resolve`), 0,4 m kolem středu */
export const BODY = 0.4;

/** Uvnitř domu = v půdorysu (s průchody a podloubími) a zároveň pod střechou; nad svahem pod hřebenem se létá a sedá. */
export function birdInside(y: number, roof: number | undefined, contains: (feet: number, body: number) => boolean): boolean {
  return roof !== undefined && y < roof && contains(y - BODY / 2, BODY);
}

/** nejbližší přípustný ořez kamery; blíž už hloubka v dálce ztrácí přesnost */
export const MIN_NEAR = 0.2;

/**
 * Přední ořez kamery za ptákem: `free` je vzdálenost k nejbližší části ptáka. Ořez se jen přiblíží, když by ptáka
 * uřízl. Stojí-li kamera u překážky tak blízko, že by ani nejbližší ořez nestačil, pták se neukáže (pohled jako očima).
 */
export function birdNear(current: number, free: number, eyes: boolean): { near: number; shown: boolean } {
  if (eyes || free < MIN_NEAR) return { near: Math.min(current, 0.3), shown: false };
  return { near: Math.min(current, free), shown: true };
}

export interface BirdEdge { ax: number; az: number; bx: number; bz: number; top: number; topB?: number; temporary?: boolean }
export interface PerchSpot { x: number; y: number; z: number }

/** Nejbližší bod horní hrany do 1,5 m vodorovně a nejvýš 4 m pod ptákem (0,3 m nad ním). */
export function edgeSpot(edges: readonly BirdEdge[], x: number, y: number, z: number, free: (spot: PerchSpot) => boolean = () => true): PerchSpot | null {
  let best: PerchSpot | null = null, near = 1.5;
  for (const e of edges) {
    if (e.temporary) continue;
    const dx = e.bx - e.ax, dz = e.bz - e.az, t = Math.min(1, Math.max(0, ((x - e.ax) * dx + (z - e.az) * dz) / (dx * dx + dz * dz || 1)));
    const px = e.ax + dx * t, pz = e.az + dz * t, top = e.top + ((e.topB ?? e.top) - e.top) * t, d = Math.hypot(x - px, z - pz);
    if (d >= near || top > y + 0.3 || top < y - PERCH_HEIGHT) continue;
    const spot = { x: px, y: top, z: pz };
    if (!free(spot)) continue;
    near = d; best = spot;
  }
  return best;
}

export interface BirdBounds { minX: number; maxX: number; minZ: number; maxZ: number }

/** výška těla sedícího ptáka nad povrchem a nejvyšší let nad zemí (m) */
export const CLEARANCE = 0.15, CEILING = 600;
const RADIUS = 0.5, PERCH_HEIGHT = 4;

/** Rorýs na zem ani na větev nesedá. */
export const canSit = (s: BirdSpec): boolean => s.id !== 'swift';

/** Místo pod ptákem, na které se odtud dá usednout (hrana zábradlí má přednost před zemí pod ní); jinak null. */
export function perchSpot(s: BirdSpec, b: BirdState, g: BirdGround): PerchSpot | null {
  if (!canSit(s) || Math.hypot(b.vel.x, b.vel.y, b.vel.z) > 2.5 * stallSpeed(s)) return null;
  const { x, y, z } = b.pos, floor = g.surface(x, z, y + 0.3);
  // cíl nesmí být zakrytý výše položeným povrchem: sedící pták už kolize neřeší
  const edge = edgeSpot(g.edges?.(x, z, 1.5) ?? [], x, y, z, p => g.surface(p.x, p.z, Math.max(y, p.y) + 0.3) <= p.y + 0.1);
  if (edge && edge.y > floor + 0.4) return edge;
  return !g.water(x, z) && y - floor <= PERCH_HEIGHT ? { x, y: floor, z } : null;
}

export function sit(b: BirdState, spot: PerchSpot): void {
  b.pos = { x: spot.x, y: spot.y + CLEARANCE, z: spot.z };
  b.vel = { x: 0, y: 0, z: 0 };
  b.up = { x: 0, y: 1, z: 0 };
  b.bank = 0; b.fold = 0; b.rest = 0; b.effort = 0; b.airspeed = 0; b.g = 1; b.stalled = false;
}

export function takeOff(s: BirdSpec, b: BirdState, heading: number): void {
  const v = stallSpeed(s) * 1.1;
  b.pos.y += 0.2;
  b.vel = { x: Math.sin(heading) * v, y: 3, z: Math.cos(heading) * v };
  b.airspeed = v;
}

/**
 * Posune let o `dt` pevnými kroky a po každém vyřeší náraz. Pták se nezraní: od zdi, vody i země se odrazí,
 * jen pomalu přisedající sokol nebo poštolka usedne (vrací true).
 */
export function fly(s: BirdSpec, b: BirdState, c: BirdControl, wind: Vec, dt: number, g: BirdGround, bounds: BirdBounds): boolean {
  b.rest += Math.min(0.25, Math.max(0, dt));
  while (b.rest >= STEP - 1e-9) {
    b.rest -= STEP;
    const before = b.pos.y, last = { ...b.pos };
    step(s, b, c, wind);
    const floor = g.surface(b.pos.x, b.pos.z, before + 0.3) + CLEARANCE;
    if (b.pos.y < floor) {
      const speed = Math.hypot(b.vel.x, b.vel.y, b.vel.z);
      b.pos.y = floor;
      if (canSit(s) && !g.water(b.pos.x, b.pos.z) && speed < 1.5 * stallSpeed(s) && c.flap === 0 && !c.hover) { sit(b, { x: b.pos.x, y: floor - CLEARANCE, z: b.pos.z }); return true; }
      bounce(b, { x: 0, y: 1, z: 0 });
      b.vel.y = Math.max(b.vel.y, 1.5);
    }
    const out = g.wall(b.pos.x, b.pos.z, RADIUS, b.pos.y);
    if (out.hit) {
      b.pos.x = out.x; b.pos.z = out.z;
      bounce(b, { x: out.nx, y: 0, z: out.nz });
    }
    if (g.inside?.(b.pos.x, b.pos.z, b.pos.y) && !g.inside(last.x, last.z, last.y)) {
      const speed = Math.hypot(b.vel.x, b.vel.z);
      b.pos.x = last.x; b.pos.y = last.y; b.pos.z = last.z;
      if (speed > 0.1) bounce(b, { x: -b.vel.x / speed, y: 0, z: -b.vel.z / speed });
      else b.vel.y = 0;
    }
    // na kraji města se let otočí zpátky, nad stropem přestane stoupat
    if ((b.pos.x < bounds.minX && b.vel.x < 0) || (b.pos.x > bounds.maxX && b.vel.x > 0)) b.vel.x = -b.vel.x;
    if ((b.pos.z < bounds.minZ && b.vel.z < 0) || (b.pos.z > bounds.maxZ && b.vel.z > 0)) b.vel.z = -b.vel.z;
    if (b.pos.y > floor + CEILING) { b.pos.y = floor + CEILING; b.vel.y = Math.min(b.vel.y, 0); }
  }
  return false;
}

/** páka řízená tažením myší nebo prstem: drží výchylku a sama se vrací */
export interface Stick { x: number; y: number }

export interface BirdKeys { up: number; down: number; left: number; right: number; flap: boolean; fold: boolean; hover: boolean }

export function control(stick: Stick, look: Stick, keys: BirdKeys, dt: number): BirdControl {
  const back = Math.exp(-2.5 * dt), clamp = (v: number) => Math.min(1, Math.max(-1, v));
  stick.x = clamp(stick.x * back + look.x * 0.006);
  stick.y = clamp(stick.y * back + look.y * 0.006);
  // W tlačí nos dolů, S zvedá; tažení nahoru zvedá
  return { pitch: clamp(keys.down - keys.up - stick.y), turn: clamp(keys.right - keys.left + stick.x), flap: keys.flap ? 1 : 0, fold: keys.fold ? 1 : 0, hover: keys.hover };
}

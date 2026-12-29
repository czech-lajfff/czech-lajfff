// Jediný svět Rapieru ve hře: líné načtení s opakováním, pevný krok a statické těleso, na které věší kolidery ostatní moduly.
import { loadLate } from '../core/loadLate';
import { retryDelay } from '../world/tileRetry';

export type Rapier = typeof import('@dimforge/rapier3d-compat');
export type RWorld = InstanceType<Rapier['World']>;
export type RBody = ReturnType<RWorld['createRigidBody']>;
export type RCollider = ReturnType<RWorld['createCollider']>;

export const PHYSICS_STEP = 1 / 60;
/** nejvíc kroků za snímek; zbytek času se zahodí, svět se při přetížení zpomalí */
export const MAX_STEPS = 3;

/**
 * Skupiny kolizí (horních 16 bitů = členství, dolních = s čím koliduje). Výškové pole země je jen ve skupině 4, takže
 * s ním dál koliduje všechno kromě karoserie s vlastní vrstvou kol: ta bere zem z `Collision.groundAt` (car/carBody.ts).
 */
export const GROUND_GROUPS = 0x0004ffff;
/** stěny města: ve hře je pro auto řeší `Vehicles.groundCollision` i s poškozením a posunem ostatních aut */
export const WALL_GROUPS = 0x0008ffff;
export const CAR_GROUPS = 0xfffffffb;
export const PLAYER_CAR_GROUPS = 0xfffffff3;

/**
 * Rapier počítá ve float32: 20 km od nuly je krok polohy 2 mm a rychlost se zkreslí o procenta. Dál než HOME_R od středu
 * města proto počátek enginu jede s hráčem po násobcích 64 m (části `cityChunks`). Do HOME_R zůstává v nule.
 */
export const ORIGIN_STEP = 64;
export const HOME_R = 8192;
/** jak daleko od posunutého počátku smí být hráč */
export const FOLLOW_R = 1024;

interface Point { x: number; y: number; z: number }

export class PhysicsWorld {
  /** počátek enginu ve světových souřadnicích (double); mění ho jen `recenter`, výška se neposouvá */
  readonly origin = { x: 0, z: 0 };
  R: Rapier | null = null;
  world: RWorld | null = null;
  staticBody: RBody | null = null;
  loading = false;
  loadTask: Promise<void> | null = null;
  loadMs = 0;
  stepMs = 0;
  private fails = 0;
  /** ms do dalšího automatického pokusu po výpadku načtení; 0 = neplánováno */
  private retryInMs = 0;
  private acc = 0;
  /** volá se těsně před každým pevným krokem a po něm (síly kol, zápis stavu) */
  readonly beforeStep = new Set<(dt: number) => void>();
  readonly afterStep = new Set<() => void>();
  private gravity = 9.81;

  /** wanted: vypnutá fyzika svět po dokončení načtení nezveřejní */
  constructor(private wanted: () => boolean) {}

  get gravityMagnitude(): number { return this.gravity; }
  set gravityMagnitude(value: number) {
    this.gravity = value;
    if (this.world) this.world.gravity = { x: 0, y: -value, z: 0 };
  }

  /** dynamický import → samostatný chunk s wasm; souběžná volání sdílejí jeden běh */
  load(): Promise<void> {
    if (!this.wanted() || this.R) return Promise.resolve();
    if (this.loadTask) return this.loadTask;
    this.loading = true;
    this.loadTask = this.run();
    return this.loadTask;
  }

  private async run(): Promise<void> {
    const t0 = performance.now();
    let world: RWorld | null = null;
    try {
      const mod = await loadLate(() => import('@dimforge/rapier3d-compat'));
      if (!this.wanted()) return;
      const R = (mod.default ?? mod) as Rapier;
      await R.init();
      if (!this.wanted()) return;
      world = new R.World({ x: 0, y: -this.gravity, z: 0 });
      world.timestep = PHYSICS_STEP;
      const staticBody = world.createRigidBody(R.RigidBodyDesc.fixed());
      this.R = R;
      this.world = world;
      this.staticBody = staticBody;
      this.loadMs = performance.now() - t0;
      this.fails = 0;
      this.retryInMs = 0;
    } catch (e) {
      world?.free();
      console.error('Rapier se nenačetl:', e);
      this.world = null; // statické instance zůstanou viditelné i bez fyziky
      this.R = null;
      this.staticBody = null;
      this.fails++;
      this.retryInMs = retryDelay(this.fails);
    } finally {
      this.loading = false;
      this.loadTask = null;
    }
  }

  /** světová poloha → souřadnice enginu; mimo src/physics je nikdo nevidí */
  toPhysics(p: Readonly<Point>): Point { return { x: p.x - this.origin.x, y: p.y, z: p.z - this.origin.z }; }
  /** souřadnice enginu → světová poloha */
  toWorld(p: Readonly<Point>): Point { return { x: p.x + this.origin.x, y: p.y, z: p.z + this.origin.z }; }

  /** Začátek snímku, před stavbou kolizí a dotazy na engine: drží počátek u hráče (i po teleportu). */
  follow(x: number, z: number): void {
    const far = (r: number, ox: number, oz: number) => Math.max(Math.abs(x - ox), Math.abs(z - oz)) > r, o = this.origin;
    if (!far(o.x || o.z ? FOLLOW_R : HOME_R, o.x, o.z)) return;
    if (far(HOME_R, 0, 0)) this.recenter(x, z); else this.recenter(0, 0);
  }

  /**
   * Přesune počátek na nejbližší násobek ORIGIN_STEP. Všechna tělesa i kolize se posunou o stejný rozdíl, rychlost,
   * natočení a spánek zůstanou. Dotazy na engine platí až po dalším kroku.
   */
  recenter(x: number, z: number): void {
    const o = this.origin, nx = Math.round(x / ORIGIN_STEP) * ORIGIN_STEP, nz = Math.round(z / ORIGIN_STEP) * ORIGIN_STEP;
    const dx = o.x - nx, dz = o.z - nz;
    if (!dx && !dz) return;
    o.x = nx; o.z = nz;
    const shift = (p: Point): Point => ({ x: p.x + dx, y: p.y, z: p.z + dz });
    this.world?.forEachCollider((c) => {
      const body = c.parent();
      // kolize města a košů: bez tělesa, nebo na nehybném tělese v nule
      if (!body) c.setTranslation(shift(c.translation()));
      else if (body.isFixed()) c.setTranslationWrtParent(shift(c.translationWrtParent()!)); // translation() se obnoví až krokem
    });
    this.world?.forEachRigidBody((b) => {
      if (b.isFixed()) return;
      const next = b.isKinematic() ? shift(b.nextTranslation()) : null;
      b.setTranslation(shift(b.translation()), false);
      if (next) b.setNextKinematicTranslation(next); // jinak by z posunu vznikla rychlost
    });
  }

  /** odpočet do dalšího pokusu o načtení */
  retry(dt: number): void {
    if (this.R || this.loading || this.retryInMs <= 0 || !Number.isFinite(dt) || dt <= 0) return;
    this.retryInMs = Math.max(0, this.retryInMs - dt * 1000);
    if (this.retryInMs === 0) void this.load();
  }

  /** díl kroku, který ještě neproběhl: poloha pro kresbu leží mezi posledními dvěma stavy */
  get alpha(): number { return this.acc / PHYSICS_STEP; }

  /** provede pevné kroky za uplynulý čas a vrátí jejich počet */
  step(dt: number): number {
    if (!this.world || !Number.isFinite(dt) || dt <= 0) return 0;
    this.acc = Math.min(this.acc + dt, MAX_STEPS * PHYSICS_STEP);
    const t0 = performance.now();
    let steps = 0;
    while (this.acc >= PHYSICS_STEP) {
      for (const f of this.beforeStep) f(PHYSICS_STEP);
      this.world.step();
      for (const f of this.afterStep) f();
      this.acc -= PHYSICS_STEP; steps++;
    }
    if (steps) this.stepMs = performance.now() - t0;
    return steps;
  }
}

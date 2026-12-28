// Šplh po okapových svodech, požárních žebřících a lešení (#1127). Místa odvozuje `climbPlan.ts`, pohyb
// `ladderMotion.ts`; kreslí se v dávce mobiliáře (žádný draw call navíc). Lezecká stěna je v `sports/Climbing.ts`.
import type { GameCtx } from '../core/ctx';
import { clamp } from '../core/util';
import { fmtNum, t } from '../i18n';
import { helpKeys } from '../ui/keyLabels';
import type { MergeMesh, MergeSource } from '../city/StreetFurniture';
import type { BuildingInfo } from '../world/Buildings';
import type { Seg } from '../world/Collision';
import type { RoadRec } from '../data/types';
import { tileKey } from '../data/worldCodec.mjs';
import { planClimbables, SCAFFOLD_BAY, SCAFFOLD_DEPTH, shareOf, STREET_REACH, type Climbable, type ClimbKind, type PlanProbe } from './climbPlan';
import { climbModel } from './climbModels';
import { beginLadder, BODY_GAP, deckNear, grabYaw, ladderPose, RUNG, stepLadder, type LadderState } from './ladderMotion';

/** Dosah kreslení: svod je úzký, zdálky by z něj zbyl jen šum. */
const DRAW: Record<ClimbKind, number> = { pipe: 60, ladder: 90, scaffold: 120 };
const SCAN = 130, RESCAN_M = 15;
/** Nejvýš tolik domů za snímek: příjezd do nové čtvrti se rozloží. */
const PLAN_PER_FRAME = 8;
const GRAB_SECONDS = 0.45;

interface Site { c: Climbable; model: MergeMesh; h: number }
interface Session { c: Climbable; state: LadderState; from: { x: number; y: number; z: number }; grab: number; rung: number }
interface BuildingsNear { infosNear(x: number, z: number, r: number): BuildingInfo[] }

/** cesty, ke kterým dům neobrací průčelí */
const NOT_STREETS = new Set(['service', 'footway', 'path', 'cycleway', 'steps', 'track', 'bridleway', 'corridor']);
const ROAD_CELL = 32;
interface RoadSeg { ax: number; az: number; dx: number; dz: number; invLen2: number; r2: number }
interface RoadGrid { len: number; cells: Map<number, RoadSeg[]> }
const roadCellKey = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);
function buildRoadGrid(roads: readonly RoadRec[]): RoadGrid {
  const cells = new Map<number, RoadSeg[]>();
  for (const r of roads) {
    if (r.tunnel || r.bridge || NOT_STREETS.has(r.t) || r.w <= 0) continue;
    const p = r.p, rad = r.w / 2, r2 = rad * rad;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3];
      const dx = bx - ax, dz = bz - az;
      const seg: RoadSeg = { ax, az, dx, dz, invLen2: 1 / (dx * dx + dz * dz || 1), r2 };
      const x0 = Math.floor((Math.min(ax, bx) - rad) / ROAD_CELL);
      const x1 = Math.floor((Math.max(ax, bx) + rad) / ROAD_CELL);
      const z0 = Math.floor((Math.min(az, bz) - rad) / ROAD_CELL);
      const z1 = Math.floor((Math.max(az, bz) + rad) / ROAD_CELL);
      for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) {
        const k = roadCellKey(cx, cz);
        let bucket = cells.get(k);
        if (!bucket) { bucket = []; cells.set(k, bucket); }
        bucket.push(seg);
      }
    }
  }
  return { len: roads.length, cells };
}

export class LadderSystem implements MergeSource {
  dirty = false;
  /** háček pro zvuk: dohmat ruky na příčku nebo svod */
  onRung: ((at: { x: number; y: number; z: number }, material: 'metal' | 'wood') => void) | null = null;
  private planned = new WeakMap<BuildingInfo, Site[]>();
  private roadGrids = new WeakMap<readonly RoadRec[], RoadGrid>();
  private sites: Site[] = [];
  private queue: BuildingInfo[] = [];
  private pendingDraw = false;
  private center = { x: Infinity, z: Infinity };
  private decks = new Set<string>();
  private session: Session | null = null;
  private readonly probe: PlanProbe;
  /** žebříky mimo domy, třeba ve zdi Čertovky: vedou z vody, berou se tedy i při plavání */
  private readonly fixed: Site[] = [];

  constructor(private readonly ctx: GameCtx, private readonly buildings: BuildingsNear) {
    const { collision, terrain } = ctx;
    this.probe = {
      height: (x, z) => terrain.heightAt(x, z),
      roof: (x, z) => collision.buildingSurfaceAt(x, z),
      inside: (x, z, y) => collision.inside(x, z, y),
      street: (x, z) => this.onStreet(x, z),
    };
    ctx.world.onTileLoaded.push(() => { this.center.x = Infinity; });
    ctx.world.onTileUnloaded.push((tile) => {
      for (const info of tile.infos) if (this.decks.delete(deckKey(info))) {
        collision.removeTile(deckKey(info));
        collision.removeTile(`${deckKey(info)}:rail`);
      }
      this.center.x = Infinity;
    });
  }

  addFixed(places: readonly Climbable[]): void {
    for (const c of places) this.fixed.push({ c, model: climbModel(c, false), h: Math.atan2(c.nx, c.nz) });
    this.center.x = Infinity;
    this.pendingDraw = true;
  }

  get active(): boolean { return this.session !== null; }
  /** Místa v okolí kamery (testy, mapa). */
  get nearby(): readonly Climbable[] { return this.sites.map((s) => s.c); }

  update(dt: number): void {
    if (this.ctx.outdoors) this.scan();
    const s = this.session;
    if (!s) { this.offer(); return; }
    // Režim mohl změnit někdo jiný (přemístění, havárie, zatčení).
    if (this.ctx.player.mode !== 'climbing') { this.session = null; this.resetCamera(); return; }
    this.climb(s, dt);
  }

  /** Přemístění hráče šplh ukončí bez pádu. */
  cancel(): void {
    if (!this.session) return;
    this.session = null;
    if (this.ctx.player.mode === 'climbing') this.ctx.player.mode = 'foot';
    this.resetCamera();
  }

  status(): string {
    const s = this.session;
    if (!s) return '';
    const height = fmtNum(Math.max(0, s.state.y - s.c.ground), 1);
    return s.c.kind === 'pipe' ? t('ladder.status.pipe', { height, grip: Math.round(s.state.grip) })
      : t('ladder.status', { what: t(`ladder.kind.${s.c.kind}`), height });
  }

  // ---- místa v okolí ----

  private scan(): void {
    const cam = this.ctx.camera.position;
    const dcx = cam.x - this.center.x, dcz = cam.z - this.center.z;
    if (dcx * dcx + dcz * dcz > RESCAN_M * RESCAN_M) {
      this.center = { x: cam.x, z: cam.z };
      this.queue = [];
      this.sites = this.fixed.filter(({ c }) => (c.x - cam.x) ** 2 + (c.z - cam.z) ** 2 < SCAN * SCAN);
      for (const info of this.buildings.infosNear(cam.x, cam.z, SCAN)) {
        const p = info.rec.p;
        if (Math.abs(p[0] - cam.x) > SCAN || Math.abs(p[1] - cam.z) > SCAN) continue;
        const known = this.planned.get(info);
        if (known) this.sites.push(...known); else this.queue.push(info);
      }
    }
    if (!this.queue.length) {
      if (this.pendingDraw) { this.pendingDraw = false; this.dirty = true; }
      return;
    }
    let added = false;
    for (let i = 0; i < PLAN_PER_FRAME && this.queue.length; i++) {
      const info = this.queue.pop()!;
      if (!this.streetsReady(info.rec.p)) continue;
      const found = this.plan(info);
      this.planned.set(info, found);
      this.sites.push(...found);
      added ||= found.length > 0;
    }
    this.pendingDraw ||= added;
    // Dávka mobiliáře se přestaví jednou, až je celé okolí hotové.
    if (!this.queue.length && this.pendingDraw) { this.pendingDraw = false; this.dirty = true; }
  }
  /** Dům u okraje dlaždice počká na sousední: bez jejích ulic by žebřík mohl skončit na průčelí. Načtení dlaždice hledání zopakuje. */
  private streetsReady(p: ArrayLike<number>): boolean {
    const { world } = this.ctx, size = world.manifest.tileSize;
    let last = NaN, seen: Set<number> | null = null;
    for (let i = 0; i < p.length; i += 2) {
      const px = p[i], pz = p[i + 1];
      for (const dx of [-STREET_REACH, STREET_REACH]) for (const dz of [-STREET_REACH, STREET_REACH]) {
        const x = px + dx, z = pz + dz;
        const tx = Math.floor(x / size), tz = Math.floor(z / size);
        const k = roadCellKey(tx, tz);
        if (k === last || seen?.has(k)) continue;
        if (world.has(x, z)) {
          if (!world.tiles.has(tileKey(tx, tz))) return false;
          if (Number.isNaN(last)) last = k;
          else (seen ??= new Set()).add(k);
        }
      }
    }
    return true;
  }
  private onStreet(x: number, z: number): boolean {
    const size = this.ctx.world.manifest.tileSize, tile = this.ctx.world.tiles.get(tileKey(Math.floor(x / size), Math.floor(z / size)));
    if (!tile) return false;
    const roads = tile.data.roads;
    let grid = this.roadGrids.get(roads);
    if (!grid || grid.len !== roads.length) {
      grid = buildRoadGrid(roads);
      this.roadGrids.set(roads, grid);
    }
    const bucket = grid.cells.get(roadCellKey(Math.floor(x / ROAD_CELL), Math.floor(z / ROAD_CELL)));
    if (!bucket) return false;
    for (let i = 0; i < bucket.length; i++) {
      const s = bucket[i];
      const t = clamp(((x - s.ax) * s.dx + (z - s.az) * s.dz) * s.invLen2, 0, 1);
      const ex = x - s.ax - t * s.dx, ez = z - s.az - t * s.dz;
      if (ex * ex + ez * ez < s.r2) return true;
    }
    return false;
  }
  /** Okap, žebřík ani lešení domu nestojí ve vodě: z průčelí do řeky by vedly přes okna až pod hladinu. */
  private overWater(c: Climbable): boolean {
    const { terrain } = this.ctx, from = c.kind === 'scaffold' ? -SCAFFOLD_BAY / 2 : 0, to = from + (c.length ?? 0);
    for (let s = from; ; s = Math.min(to, s + 1.5)) {
      for (const d of [0.5, 1, 1.5]) if (terrain.isWater(c.x + c.nz * s + c.nx * d, c.z - c.nx * s + c.nz * d)) return true;
      if (s >= to) return false;
    }
  }
  private plan(info: BuildingInfo): Site[] {
    if (info.passage || info.arcades) return [];
    const { rec } = info;
    return planClimbables({ id: rec.id, p: rec.p, minH: rec.minH, t: rec.t, name: rec.name, flat: !!info.flatTop }, this.probe).filter((c) => !this.overWater(c)).map((c) => {
      if (c.kind === 'scaffold') this.addDecks(info, c);
      return { c, model: climbModel(c, shareOf(rec.id, 4) < 0.3), h: Math.atan2(c.nx, c.nz) };
    });
  }

  /** Podlahy, po kterých se chodí, a zábradlí na vnější straně a na koncích. */
  private addDecks(info: BuildingInfo, c: Climbable): void {
    const key = deckKey(info), start = -SCAFFOLD_BAY / 2, end = start + c.length!;
    const at = (along: number, out: number): [number, number] => [c.x + c.nz * along + c.nx * out, c.z - c.nx * along + c.nz * out];
    const ring = Float32Array.from([...at(start, 0), ...at(end, 0), ...at(end, -SCAFFOLD_DEPTH - 0.2), ...at(start, -SCAFFOLD_DEPTH - 0.2)]);
    this.ctx.collision.addTile(key, c.decks!.map((y) => ({
      // minH drží spodní líc podlahy těsně pod ní, takže se pod lešením projde
      rec: { id: -1, p: ring, h: 0.1, minH: 0.01 }, base: y - 0.06, top: y, flatTop: true,
    })));
    const segs: Seg[] = [];
    const seg = (a: [number, number], b: [number, number], base: number, top: number) =>
      segs.push({ ax: a[0], az: a[1], bx: b[0], bz: b[1], base, top, id: -1 });
    for (const y of c.decks!) {
      seg(at(start + SCAFFOLD_BAY, 0), at(end, 0), y + 0.15, y + 1);
      for (const x of [start, end]) seg(at(x, 0), at(x, -SCAFFOLD_DEPTH), y + 0.15, y + 1);
    }
    for (let x = start; x <= end + 0.01; x += SCAFFOLD_BAY) seg(at(x - 0.03, 0), at(x + 0.03, 0), c.ground - 0.7, c.decks![0]);
    this.ctx.collision.addSegs(`${key}:rail`, segs);
    this.decks.add(key);
  }

  collect(cx: number, cz: number, margin: number, add: (m: MergeMesh, x: number, y: number, z: number, h: number) => void): void {
    this.draw(cx, cz, margin, add, true);
  }
  /** Svody a žebříky u zdi nemají vlastní stín: stínový průchod se nezdraží. */
  collectUnshadowed(cx: number, cz: number, margin: number, add: (m: MergeMesh, x: number, y: number, z: number, h: number) => void): void {
    this.draw(cx, cz, margin, add, false);
  }
  private draw(cx: number, cz: number, margin: number, add: (m: MergeMesh, x: number, y: number, z: number, h: number) => void, shadow: boolean): void {
    for (const { c, model, h } of this.sites) {
      if ((c.kind === 'scaffold') !== shadow || (c.x - cx) ** 2 + (c.z - cz) ** 2 > (DRAW[c.kind] + margin) ** 2) continue;
      add(model, c.x, c.ground, c.z, h);
    }
  }

  // ---- šplh ----

  private offer(): void {
    const { player } = this.ctx, p = player.pos;
    if (player.mode !== 'foot' || !this.ctx.outdoors || player.skating || this.ctx.sport.active || player.vel.y < -7) return;
    let best: Climbable | null = null, near = Infinity;
    // Plavce proud unáší a u hladké zdi se nemá čeho držet: na žebřík dosáhne z větší dálky.
    const beside = player.swimming ? 1.7 : 0.8, away = player.swimming ? 2.2 : 1.25;
    for (const { c } of player.swimming ? this.fixed : this.sites) {
      const dx = p.x - c.x, dz = p.z - c.z;
      if (dx * dx + dz * dz > 8) continue;
      const out = dx * c.nx + dz * c.nz, side = Math.abs(dx * c.nz - dz * c.nx);
      if (p.y < c.ground - 0.6 || p.y > c.top + 0.9 || side > beside) continue;
      // Zdola a z výskoku zvenku; shora ze střechy nebo z podlahy lešení zevnitř.
      const above = p.y > c.top - 0.8 || deckNear(c, p.y) !== undefined;
      if (out > away || out < (above ? -1.5 : 0)) continue;
      const d = Math.hypot(side, out - BODY_GAP);
      if (d < near) { near = d; best = c; }
    }
    if (!best) return;
    const c = best, down = p.y > c.top - 1;
    this.ctx.offerInteraction({ key: 'KeyE', label: t(down ? `ladder.down.${c.kind}` : `ladder.up.${c.kind}`), dist: near, action: () => this.begin(c) });
  }

  private begin(c: Climbable): void {
    const { player, rig } = this.ctx, { x, y, z } = player.pos;
    this.session = { c, state: beginLadder(c, y), from: { x, y, z }, grab: 0, rung: 0 };
    player.mode = 'climbing';
    player.onGround = false;
    player.moveState = 'idle';
    player.vel.set(0, 0, 0);
    rig.setMode(3.8, 1.45, true);
    rig.yaw = grabYaw(rig.yaw, Math.atan2(-c.nx, -c.nz));
    this.ctx.hud.notify(t('ladder.controls', helpKeys(this.ctx.input.bindings)), 'info', 5000);
  }

  private climb(s: Session, dt: number): void {
    const { player, input } = this.ctx, { c } = s, free = !input.uiOpen;
    const bx = c.x + c.nx * BODY_GAP, bz = c.z + c.nz * BODY_GAP;
    player.speed = 0;
    player.vel.set(0, 0, 0);
    if (s.grab < 1) s.grab = Math.min(1, s.grab + dt / GRAB_SECONDS);
    else s.state = stepLadder(s.state, c, dt, free ? input.axis('KeyS', 'KeyW') : 0, free && input.isDown('ShiftLeft'));
    const { state } = s, rung = Math.floor((state.y - c.ground) / RUNG);
    if (s.grab === 1 && rung !== s.rung) this.onRung?.({ x: c.x, y: state.y + 1.6, z: c.z }, 'metal');
    s.rung = rung;
    player.heading = Math.atan2(-c.nx, -c.nz);
    if (state.phase === 'ground') return this.stand(bx, c.ground, bz);
    if (state.phase === 'slip') { this.ctx.hud.notify(t('ladder.slip'), 'bad', 3500); return this.release(0.6); }
    if (state.phase === 'top') {
      const target = this.landing(c, c.top);
      if (state.t >= 1) return this.stand(target.x, target.y, target.z);
      // Nejdřív vytáhnout boky nad hranu, potom vkročit dovnitř.
      const up = ease(clamp(state.t / 0.65, 0, 1)), inward = ease(clamp((state.t - 0.45) / 0.55, 0, 1));
      player.pos.set(bx + (target.x - bx) * inward, state.y + (target.y - state.y) * up, bz + (target.z - bz) * inward);
      player.sync();
      if (inward > 0.4) player.avatar.animate(dt, 0.8);
      else player.avatar.animate(dt, 0, 'climb', undefined, 0, undefined, undefined, ladderPose(state.y - c.ground, c.kind, player.avatar.scale));
      return;
    }
    const k = ease(s.grab);
    player.pos.set(s.from.x + (bx - s.from.x) * k, s.from.y + (state.y - s.from.y) * k, s.from.z + (bz - s.from.z) * k);
    player.sync();
    player.avatar.animate(dt, 0, 'climb', undefined, 0, undefined, undefined, ladderPose(state.y - c.ground, c.kind, player.avatar.scale));
    if (s.grab < 1 || !free) return;
    if (input.pressed('Space')) return this.release(1.6);
    this.ctx.offerInteraction({ key: 'KeyF', label: t('ladder.release'), dist: 0, priority: true, action: () => this.release(0.6) });
    const deck = deckNear(c, state.y);
    if (deck !== undefined) this.ctx.offerInteraction({ key: 'KeyE', label: t('ladder.deck'), dist: 0, priority: true, action: () => {
      const p = this.landing(c, deck);
      this.stand(p.x, p.y, p.z);
    } });
  }

  /** Místo za hranou, kde se dá stát: skutečná střecha, u lešení jeho podlaha. */
  private landing(c: Climbable, y: number): { x: number; y: number; z: number } {
    const depth = c.kind === 'scaffold' ? SCAFFOLD_DEPTH / 2 : 0.7, x = c.x - c.nx * depth, z = c.z - c.nz * depth;
    const roof = c.kind === 'scaffold' ? y : this.ctx.collision.buildingSurfaceAt(x, z);
    return { x, y: roof !== undefined && Math.abs(roof - y) < 2.5 ? roof : y, z };
  }

  private stand(x: number, y: number, z: number): void {
    const { player } = this.ctx;
    this.session = null;
    player.mode = 'foot';
    player.pos.set(x, y + 0.02, z);
    player.vel.set(0, 0, 0);
    player.onGround = true;
    player.sync();
    this.resetCamera();
  }

  /** Pustit se: dál už běží obyčejný pád s jeho následky. */
  private release(push: number): void {
    const { player } = this.ctx, c = this.session!.c;
    this.session = null;
    player.mode = 'foot';
    player.onGround = false;
    player.vel.set(c.nx * push, 0, c.nz * push);
    this.resetCamera();
  }

  private resetCamera(): void {
    this.ctx.rig.setMode(6, 1.7, false);
    this.ctx.hud.setMission('');
  }
}

const deckKey = (info: BuildingInfo): string => `climb:${info.rec.id}`;
const ease = (v: number): number => v * v * (3 - 2 * v);

// Venkovní workouty z OSM. Postava se na nářadí dojde, chytí se přes IK a po sérii bezpečně sleze.
import type { GameCtx } from '../core/ctx';
import { dataPath } from '../data/dataPath';
import { retryDelay } from '../world/tileRetry';
import type { Seg } from '../world/Collision';
import { t } from '../i18n';
import { smoothstep } from '../core/util';
import { FITNESS_MODELS } from './outdoorFitnessModels';
import {
  fitnessEquipmentForSite, fitnessPlacement, fitnessPromptFor, type FitnessEquipment, type FitnessEquipmentKind,
  type FitnessPlacement, type FitnessSite,
} from './outdoorFitnessLayout';
import { PARALLEL_BAR_HEIGHT, PULLUP_STATIONS } from './outdoorFitnessLayout';
import { fitnessSetReps, repetitionDuration } from './outdoorFitnessSet';
import { FURN_DRAW_M, footSegs, type MergeMesh, type MergeSource } from './StreetFurniture';

const INTERACT_M = 2.1;
const APPROACH_SPEED = 1.75;
const EXIT_SPEED = 1.35;
const PLAYER_RADIUS = 0.32;
const PLAYER_HEIGHT = 1.8;
const MOVING_EPSILON = 0.12;
const ROUTE_STEP = 0.22;
const ROUTE_MARGIN = 4.5;

interface DataFile { version: number; places: FitnessSite[] }
interface RoutePoint { x: number; z: number }
type ExerciseStage = 'approach' | 'working' | 'dismount' | 'release';

interface ActiveExercise {
  equipment: FitnessEquipment;
  placement: FitnessPlacement;
  stage: ExerciseStage;
  route: RoutePoint[];
  routeIndex: number;
  side: 1 | -1;
  reps: number;
  repsDone: number;
  repElapsed: number;
  phase: number;
  pendingSeconds: number;
  releaseElapsed: number;
  releaseDuration: number;
  releaseY: number;
  releaseGround: number;
  blockedSeconds: number;
  lastMoveSpeed: number;
}

function safeSites(raw: unknown): FitnessSite[] {
  const file = raw as Partial<DataFile> | null;
  if (file?.version !== 1 || !Array.isArray(file.places)) return [];
  const out: FitnessSite[] = [];
  for (const p of file.places) {
    if (!p || typeof p.id !== 'string' || !Number.isFinite(p.x) || !Number.isFinite(p.z) || !Number.isFinite(p.heading) ||
        !Array.isArray(p.equipment) || p.equipment.some(k => !['pullupBars', 'parallelBars', 'fitnessBench'].includes(k))) continue;
    out.push({ id: p.id, x: p.x, z: p.z, heading: p.heading, equipment: [...p.equipment] });
  }
  return out;
}

function offset(x: number, z: number, h: number, lx: number, lz: number): [number, number] {
  return [x + lx * Math.cos(h) + lz * Math.sin(h), z - lx * Math.sin(h) + lz * Math.cos(h)];
}

function supportSegs(e: FitnessEquipment, ground: number): Seg[] {
  const segs: Seg[] = [];
  const add = (lx: number, lz: number, top: number, radius = 0.09) => {
    const [x, z] = offset(e.x, e.z, e.heading, lx, lz);
    segs.push(...footSegs(x, z, e.heading, radius, radius, ground - 0.25, ground + top));
  };
  if (e.kind === 'pullupBars') {
    for (const x of [-0.64, 0.64]) add(x, 0, (e.barHeight ?? PULLUP_STATIONS[2].height) + 0.06);
  } else if (e.kind === 'parallelBars') {
    for (const x of [-0.5, 0.5]) for (const z of [-0.78, 0.78]) add(x, z, PARALLEL_BAR_HEIGHT + 0.08);
  } else {
    for (const x of [-0.3, 0.3]) for (const z of [-0.58, 0.58]) add(x, z, 0.65, 0.07);
  }
  return segs;
}

function angleDelta(a: number, b: number): number {
  return ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
}

/** Venkovní hrazdy, bradla a lavice sdílejí dávku uličního mobiliáře. */
export class OutdoorFitness implements MergeSource {
  dirty = false;
  readonly equipment: FitnessEquipment[] = [];
  readonly ready: Promise<void>;
  onExercise?: (seconds: number) => void;
  /** Herní energie 0–100; neaktivní režim vrací 100, stejně jako HUD. */
  energyLevel: () => number = () => 100;
  private active: ActiveExercise | null = null;
  private waitForRelease = false;

  constructor(private readonly ctx: GameCtx) {
    this.ready = this.loadSites();
  }

  private async loadSites(fails = 0): Promise<void> {
    try {
      const response = await fetch(`${dataPath}outdoor-fitness.json`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      this.load(safeSites(await response.json()));
    } catch (error) {
      const delay = retryDelay(++fails);
      console.warn(`Venkovní posilovny se nenačetly (další pokus za ${delay} ms):`, error);
      await new Promise<void>((resolve) => setTimeout(resolve, delay));
      await this.loadSites(fails);
    }
  }

  private load(sites: FitnessSite[]): void {
    const segs: Seg[] = [];
    for (const site of sites) {
      for (const e of fitnessEquipmentForSite(site)) {
        this.equipment.push(e);
        segs.push(...supportSegs(e, this.ctx.terrain.heightAt(e.x, e.z)));
      }
    }
    if (segs.length) this.ctx.collision.addSegs('outdoor-fitness', segs);
    this.dirty = true;
  }

  collect(cx: number, cz: number, margin: number, add: (m: MergeMesh, x: number, y: number, z: number, h: number) => void): void {
    const r2 = (FURN_DRAW_M + margin) ** 2, drawn = new Set<string>();
    for (const e of this.equipment) {
      if ((e.modelX - cx) ** 2 + (e.modelZ - cz) ** 2 > r2) continue;
      const key = e.kind === 'pullupBars' ? `${e.siteId}:pullupBars` : e.id;
      if (drawn.has(key)) continue;
      drawn.add(key);
      add(FITNESS_MODELS[e.kind], e.modelX, this.ctx.terrain.heightAt(e.modelX, e.modelZ), e.modelZ, e.heading);
    }
  }

  /** Každý snímek: nabídne nářadí, řídí plynulý nástup, skutečná opakování a bezpečné seskočení. */
  update(dt: number, allowed = true): void {
    const p = this.ctx.player;
    if (this.active) {
      if (!p.exercisePose || p.mode !== 'foot' || !this.ctx.outdoors) {
        this.abort(p);
        return;
      }
      this.updateActive(Math.max(0, Math.min(dt, 0.1)), allowed);
      return;
    }

    const held = this.ctx.input.isDown('KeyE');
    if (!held) this.waitForRelease = false;
    const pos = this.ctx.cityPos;
    let nearest: FitnessEquipment | null = null, best = INTERACT_M * INTERACT_M;
    if (allowed && this.ctx.outdoors && p.mode === 'foot' && !p.swimming && !p.skating && p.onGround) {
      for (const e of this.equipment) {
        const d2 = (e.x - pos.x) ** 2 + (e.z - pos.z) ** 2;
        if (d2 < best) { best = d2; nearest = e; }
      }
    }
    if (!nearest) { this.ctx.hud.setExercise(null); return; }
    this.ctx.offerInteraction({
      key: 'KeyE', dist: Math.sqrt(best),
      label: t(p.godMode ? 'fitness.disabled' : fitnessPromptFor(nearest.kind)),
      action: () => { if (p.godMode) this.ctx.hud.notify(t('gym.disabled')); },
    });

    if (this.waitForRelease) return;
    const move = Math.hypot(this.ctx.input.axis('KeyA', 'KeyD'), this.ctx.input.axis('KeyS', 'KeyW'));
    if (!held || move >= MOVING_EPSILON || p.speed >= 0.5 || !this.ctx.canTravel ||
        this.ctx.input.uiOpen || p.godMode) return;
    const reps = fitnessSetReps(p.skills.strength, this.energyLevel());
    if (!reps) {
      this.ctx.hud.notify(t('fitness.tooTired'), 'bad');
      this.waitForRelease = true;
      return;
    }
    this.begin(nearest, reps);
  }

  private begin(equipment: FitnessEquipment, reps: number): void {
    const p = this.ctx.player, preferred = this.entrySide(equipment);
    const ground = this.ctx.terrain.heightAt(equipment.x, equipment.z);
    // výška, na kterou ruce dosáhnou, i s měřítkem postavy
    const { dims, scale } = p.avatar, reach = { shoulderY: dims.shoulderY * scale, upperArm: dims.upperArm * scale, forearm: dims.forearm * scale, handLen: dims.handLen * scale };
    let side = preferred, placement = fitnessPlacement(equipment, ground, reach, side);
    let route = this.planRoute({ x: p.pos.x, z: p.pos.z }, placement);
    if (!route) {
      side = preferred === 1 ? -1 : 1;
      placement = fitnessPlacement(equipment, ground, reach, side);
      route = this.planRoute({ x: p.pos.x, z: p.pos.z }, placement);
    }
    if (!route) {
      this.ctx.hud.notify(t('fitness.approachBlocked'), 'bad');
      this.waitForRelease = true;
      return;
    }
    this.active = {
      equipment, placement, stage: 'approach', route, routeIndex: 0, side,
      reps, repsDone: 0, repElapsed: 0, phase: 0, pendingSeconds: 0,
      releaseElapsed: 0, releaseDuration: 0, releaseY: ground, releaseGround: ground,
      blockedSeconds: 0, lastMoveSpeed: 0,
    };
    p.exercisePose = { kind: this.poseKind(equipment), phase: 0, stage: 'approach' };
    p.vel.set(0, 0, 0);
  }

  private entrySide(e: FitnessEquipment): 1 | -1 {
    const p = this.ctx.player, h = e.heading, dx = p.pos.x - e.x, dz = p.pos.z - e.z;
    const lx = dx * Math.cos(h) - dz * Math.sin(h), lz = dx * Math.sin(h) + dz * Math.cos(h);
    const side = e.kind === 'fitnessBench'
      ? (Math.abs(lx) > 0.2 ? Math.sign(lx) : Math.cos(p.heading - h) >= 0 ? 1 : -1)
      : (Math.abs(lz) > 0.2 ? Math.sign(lz) : Math.cos(p.heading - h) >= 0 ? 1 : -1);
    return side < 0 ? -1 : 1;
  }

  private local(e: FitnessEquipment, x: number, z: number): RoutePoint {
    const [wx, wz] = offset(e.x, e.z, e.heading, x, z);
    return { x: wx, z: wz };
  }

  private exitRoute(a: ActiveExercise): RoutePoint[] {
    const e = a.equipment, p = this.ctx.player;
    const candidates = e.kind === 'fitnessBench'
      ? [[a.side * 1.18, 0], [-a.side * 1.18, 0], [0, 1.3], [0, -1.3]]
      : [[0, a.side * 1.3], [0, -a.side * 1.3], [1.25, 0], [-1.25, 0]];
    let best: RoutePoint[] | null = null, bestLength = Infinity;
    for (const [x, z] of candidates) {
      const target = this.local(e, x, z), route = this.planRoute({ x: p.pos.x, z: p.pos.z }, target);
      if (!route) continue;
      const length = route.slice(1).reduce((sum, q, i) => sum + Math.hypot(q.x - route[i].x, q.z - route[i].z), 0);
      if (length < bestLength) { best = route; bestLength = length; }
    }
    return best ?? [this.local(e, 0, a.side * 1.3)];
  }

  /** A* po mřížce s konzervativní kruhovou kolizí; přechody se nevynucují skrz zídky ani stojky nářadí. */
  private planRoute(start: RoutePoint, goal: RoutePoint): RoutePoint[] | null {
    const startKey = '0,0', gx = Math.round((goal.x - start.x) / ROUTE_STEP), gz = Math.round((goal.z - start.z) / ROUTE_STEP);
    const goalKey = `${gx},${gz}`, margin = Math.ceil(ROUTE_MARGIN / ROUTE_STEP);
    const minX = Math.min(0, gx) - margin, maxX = Math.max(0, gx) + margin;
    const minZ = Math.min(0, gz) - margin, maxZ = Math.max(0, gz) + margin;
    const point = (key: string): RoutePoint => {
      if (key === startKey) return start;
      if (key === goalKey) return goal;
      const [ix, iz] = key.split(',').map(Number);
      return { x: start.x + ix * ROUTE_STEP, z: start.z + iz * ROUTE_STEP };
    };
    const standable = new Map<string, boolean>();
    const safe = (key: string): boolean => {
      if (key === startKey) return true;
      const cached = standable.get(key);
      if (cached !== undefined) return cached;
      const q = point(key), ground = this.ctx.terrain.heightAt(q.x, q.z);
      const r = this.ctx.collision.resolve(q.x, q.z, PLAYER_RADIUS, ground, PLAYER_HEIGHT);
      const ok = !r.hit && Math.hypot(r.x - q.x, r.z - q.z) < 0.015;
      standable.set(key, ok);
      return ok;
    };
    const clearLine = (a: RoutePoint, b: RoutePoint): boolean => {
      const length = Math.hypot(b.x - a.x, b.z - a.z), steps = Math.max(1, Math.ceil(length / 0.1));
      for (let i = 1; i <= steps; i++) {
        const u = i / steps, x = a.x + (b.x - a.x) * u, z = a.z + (b.z - a.z) * u;
        const ground = this.ctx.terrain.heightAt(x, z), r = this.ctx.collision.resolve(x, z, PLAYER_RADIUS, ground, PLAYER_HEIGHT);
        if (r.hit || Math.hypot(r.x - x, r.z - z) >= 0.015) return false;
      }
      return true;
    };
    if (!safe(goalKey)) return null;
    const open = [startKey], cameFrom = new Map<string, string>(), cost = new Map([[startKey, 0]]), closed = new Set<string>();
    const heuristic = (key: string) => {
      const [ix, iz] = key.split(',').map(Number), dx = Math.abs(gx - ix), dz = Math.abs(gz - iz);
      return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz);
    };
    const directions = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;
    let found = false, visits = 0;
    while (open.length && visits++ < 2200) {
      open.sort((a, b) => (cost.get(a)! + heuristic(a)) - (cost.get(b)! + heuristic(b)));
      const current = open.shift()!;
      if (current === goalKey) { found = true; break; }
      if (closed.has(current)) continue;
      closed.add(current);
      const [ix, iz] = current.split(',').map(Number), from = point(current);
      for (const [dx, dz] of directions) {
        const nx = ix + dx, nz = iz + dz, next = `${nx},${nz}`;
        if (nx < minX || nx > maxX || nz < minZ || nz > maxZ || closed.has(next) || !safe(next)) continue;
        if (dx && dz && (!safe(`${ix + dx},${iz}`) || !safe(`${ix},${iz + dz}`))) continue;
        const to = point(next);
        if (!clearLine(from, to)) continue;
        const nextCost = cost.get(current)! + (dx && dz ? Math.SQRT2 : 1);
        if (nextCost >= (cost.get(next) ?? Infinity)) continue;
        cameFrom.set(next, current); cost.set(next, nextCost); open.push(next);
      }
    }
    if (!found) return null;
    const keys = [goalKey];
    while (keys[keys.length - 1] !== startKey) {
      const previous = cameFrom.get(keys[keys.length - 1]!);
      if (!previous) return null;
      keys.push(previous);
    }
    keys.reverse();
    const route: RoutePoint[] = [start, ...keys.slice(1, -1).map(point), goal];
    // Zkrať rovné úseky; animace zůstane plynulá, ale trasa má méně mezibodů.
    for (let i = 1; i + 1 < route.length;) {
      const a = route[i - 1]!, b = route[i]!, c = route[i + 1]!;
      const ab = [b.x - a.x, b.z - a.z], bc = [c.x - b.x, c.z - b.z];
      if (Math.abs(ab[0] * bc[1] - ab[1] * bc[0]) < 1e-5 && ab[0] * bc[0] + ab[1] * bc[1] > 0 && clearLine(a, c)) route.splice(i, 1);
      else i++;
    }
    return route;
  }

  private updateActive(dt: number, allowed: boolean): void {
    const a = this.active!, p = this.ctx.player;
    const move = Math.hypot(this.ctx.input.axis('KeyA', 'KeyD'), this.ctx.input.axis('KeyS', 'KeyW'));
    const held = this.ctx.input.isDown('KeyE');
    if (a.stage === 'approach') {
      if (!held || move >= MOVING_EPSILON || !allowed || !this.ctx.canTravel || p.godMode || this.ctx.input.uiOpen) {
        p.exercisePose = null;
        this.active = null;
        this.ctx.hud.setExercise(null);
        return;
      }
      a.lastMoveSpeed = this.advanceRoute(a, dt, APPROACH_SPEED, true);
      if (this.active !== a) return;
      p.exercisePose = { kind: this.poseKind(a.equipment), phase: 0, stage: 'approach', moveSpeed: a.lastMoveSpeed };
      if (a.routeIndex >= a.route.length) this.startWorking(a);
      return;
    }
    if (a.stage === 'working') {
      if (!held || move >= MOVING_EPSILON || !allowed || !this.ctx.canTravel || p.godMode || this.ctx.input.uiOpen || this.energyLevel() <= 0) {
        this.beginDismount(a);
        return;
      }
      a.repElapsed += dt;
      a.pendingSeconds += dt;
      while (a.pendingSeconds >= 1) { a.pendingSeconds -= 1; this.onExercise?.(1); }
      const duration = repetitionDuration(a.repsDone, a.reps);
      a.phase = Math.min(1, a.repElapsed / duration);
      if (a.repElapsed >= duration) {
        a.repsDone++;
        a.repElapsed = 0;
        a.phase = 0;
        if (a.repsDone >= a.reps) {
          this.beginDismount(a);
          return;
        }
      }
      p.exercisePose = { kind: this.poseKind(a.equipment), phase: a.phase, stage: 'working', rig: a.placement.poseRig };
      this.ctx.hud.setExercise(t('fitness.reps', { done: a.repsDone, total: a.reps }));
      return;
    }
    if (a.stage === 'dismount') {
      a.lastMoveSpeed = this.advanceRoute(a, dt, EXIT_SPEED, false);
      p.exercisePose = { kind: this.poseKind(a.equipment), phase: a.phase, stage: 'dismount', rig: a.placement.poseRig };
      if (a.routeIndex >= a.route.length) {
        a.stage = 'release';
        a.releaseY = p.pos.y;
        a.releaseGround = this.ctx.terrain.heightAt(p.pos.x, p.pos.z);
        a.releaseDuration = 0.48;
        a.releaseElapsed = 0;
        p.onGround = false;
      }
      return;
    }
    a.releaseElapsed += dt;
    const progress = Math.min(1, a.releaseElapsed / a.releaseDuration);
    p.pos.y = a.releaseY + (a.releaseGround - a.releaseY) * smoothstep(0, 1, progress);
    p.onGround = progress >= 1;
    p.exercisePose = { kind: this.poseKind(a.equipment), phase: a.phase, stage: 'release' };
    if (progress >= 1) this.finish();
  }

  private startWorking(a: ActiveExercise): void {
    const p = this.ctx.player, ground = this.ctx.terrain.heightAt(a.placement.x, a.placement.z);
    const blocked = this.ctx.collision.resolve(a.placement.x, a.placement.z, PLAYER_RADIUS, ground, PLAYER_HEIGHT);
    // Všechny nástupní body jsou navržené mimo sloupky; při nově streamované překážce nepřesuneme hráče dovnitř.
    if (blocked.hit) {
      p.exercisePose = null;
      this.active = null;
      this.ctx.hud.notify(t('fitness.approachBlocked'), 'bad');
      this.ctx.hud.setExercise(null);
      this.waitForRelease = this.ctx.input.isDown('KeyE');
      return;
    }
    p.pos.set(a.placement.x, a.placement.y, a.placement.z);
    p.heading = a.placement.heading;
    p.vel.set(0, 0, 0);
    p.speed = 0;
    p.onGround = a.equipment.kind === 'fitnessBench';
    a.stage = 'working';
    a.reps = fitnessSetReps(p.skills.strength, this.energyLevel());
    a.repsDone = 0;
    a.repElapsed = 0;
    a.phase = 0;
    if (!a.reps) {
      this.ctx.hud.notify(t('fitness.tooTired'), 'bad');
      this.beginDismount(a);
      return;
    }
    p.exercisePose = { kind: this.poseKind(a.equipment), phase: 0, stage: 'working', rig: a.placement.poseRig };
    this.ctx.hud.setExercise(t('fitness.reps', { done: 0, total: a.reps }));
  }

  private beginDismount(a: ActiveExercise): void {
    const p = this.ctx.player;
    if (a.stage === 'working') {
      if (a.pendingSeconds > 0) this.onExercise?.(a.pendingSeconds);
      a.pendingSeconds = 0;
      this.ctx.hud.setExercise(null);
      this.ctx.hud.notify(t('fitness.setComplete', { reps: a.repsDone }), 'good', 5000);
    }
    a.stage = 'dismount';
    a.route = this.exitRoute(a);
    a.routeIndex = 0;
    a.blockedSeconds = 0;
    if (this.ctx.input.isDown('KeyE')) this.waitForRelease = true;
    p.exercisePose = { kind: this.poseKind(a.equipment), phase: a.phase, stage: 'dismount', rig: a.placement.poseRig };
  }

  /** Pohyb po lomené trase; každý krok prochází stejným řešením kolizí jako běžná chůze. */
  private advanceRoute(a: ActiveExercise, dt: number, speed: number, grounded: boolean): number {
    const p = this.ctx.player;
    let left = speed * dt, moved = 0;
    while (left > 1e-4 && a.routeIndex < a.route.length) {
      const target = a.route[a.routeIndex], dx = target.x - p.pos.x, dz = target.z - p.pos.z;
      const distance = Math.hypot(dx, dz);
      if (distance < 0.025) { a.routeIndex++; continue; }
      const step = Math.min(left, distance), nx = p.pos.x + dx * step / distance, nz = p.pos.z + dz * step / distance;
      const ground = this.ctx.terrain.heightAt(nx, nz);
      const resolved = this.ctx.collision.resolve(nx, nz, PLAYER_RADIUS, ground, PLAYER_HEIGHT);
      const correction = Math.hypot(resolved.x - nx, resolved.z - nz);
      if (resolved.hit) {
        a.blockedSeconds += dt;
        if (correction > 0.015) {
          p.pos.x = resolved.x; p.pos.z = resolved.z;
          if (grounded) p.pos.y = ground;
        }
        p.sync();
        if (a.blockedSeconds >= 0.2 && a.routeIndex < a.route.length) {
          const detour = this.planRoute({ x: p.pos.x, z: p.pos.z }, a.route[a.route.length - 1]!);
          if (detour) { a.route = detour; a.routeIndex = 0; a.blockedSeconds = 0; }
        }
        if (a.blockedSeconds >= 0.5) {
          if (a.stage === 'approach') {
            p.exercisePose = null;
            this.active = null;
            this.ctx.hud.notify(t('fitness.approachBlocked'), 'bad');
            this.ctx.hud.setExercise(null);
            this.waitForRelease = this.ctx.input.isDown('KeyE');
          } else this.beginReleaseAfterBlocked(a);
        }
        return moved / Math.max(dt, 1e-4);
      }
      a.blockedSeconds = 0;
      const ox = p.pos.x, oz = p.pos.z;
      p.pos.set(resolved.x, grounded ? ground : p.pos.y, resolved.z);
      moved += Math.hypot(p.pos.x - ox, p.pos.z - oz);
      left -= step;
      if (step >= distance - 1e-5) a.routeIndex++;
      const diff = angleDelta(p.heading, a.placement.heading);
      p.heading += Math.max(-dt * 2.2, Math.min(dt * 2.2, diff));
    }
    p.sync();
    return moved / Math.max(dt, 1e-4);
  }

  private beginReleaseAfterBlocked(a: ActiveExercise): void {
    const p = this.ctx.player;
    a.route = [];
    a.routeIndex = 0;
    a.stage = 'release';
    a.releaseY = p.pos.y;
    a.releaseGround = this.ctx.terrain.heightAt(p.pos.x, p.pos.z);
    a.releaseDuration = 0.35;
    a.releaseElapsed = 0;
    p.exercisePose = { kind: this.poseKind(a.equipment), phase: a.phase, stage: 'release' };
  }

  private finish(): void {
    const p = this.ctx.player;
    p.pos.y = this.ctx.terrain.heightAt(p.pos.x, p.pos.z);
    p.onGround = true;
    p.exercisePose = null;
    p.vel.set(0, 0, 0);
    p.sync();
    this.ctx.hud.setExercise(null);
    this.active = null;
  }

  private abort(p: GameCtx['player']): void {
    const a = this.active;
    if (a?.stage === 'working' && a.pendingSeconds > 0) this.onExercise?.(a.pendingSeconds);
    if (this.ctx.input.isDown('KeyE')) this.waitForRelease = true;
    this.active = null;
    p.exercisePose = null;
    this.ctx.hud.setExercise(null);
  }

  private poseKind(e: FitnessEquipment): 'pullup' | 'dip' | 'bench' {
    return e.kind === 'pullupBars' ? 'pullup' : e.kind === 'parallelBars' ? 'dip' : 'bench';
  }
}

export type { FitnessEquipmentKind };

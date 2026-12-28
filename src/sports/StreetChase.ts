import * as THREE from 'three';
import { Avatar } from '../player/Avatar';
import { nextMove, type MoveState } from '../player/moveState';
import { staminaRate } from '../player/skills';
import type { GameCtx } from '../core/ctx';
import { angleDiff, mulberry32 } from '../core/util';
import { toLocal } from '../geo/proj';
import { fmtNum, t } from '../i18n';
import { buildWalkGraph, chooseWalkDestination, nearestWalkNode, walkRoute, type WalkGraph, type WalkPathSource } from './chaseLogic';

const SITE_LIST = [
  { id: 'letna', name: 'chase.site.letna', lat: 50.0967, lon: 14.4164, radius: 255 },
  { id: 'kampa', name: 'chase.site.kampa', lat: 50.0825, lon: 14.408, radius: 220 },
  { id: 'vysehrad', name: 'chase.site.vysehrad', lat: 50.0647, lon: 14.4174, radius: 245 },
] as const;
type Site = typeof SITE_LIST[number];
type ChaseMode = 'catch' | 'escape';
const FIXED = 1 / 60;
const WALK_RADIUS = 0.32;
const CATCH_DISTANCE = 1.05;
const MAX_DURATION = 60;
const START_AHEAD = 16;
const RUN_SPEED = 3.25;
const RECOVERY_SPEED = 1.45;

interface WalkCache { version: string; roads: WalkPathSource[] }
interface Climb { readonly from: THREE.Vector3; readonly to: ReturnType<GameCtx['collision']['climbTarget']>; remaining: number }
interface ActiveChase {
  readonly site: Site;
  readonly mode: ChaseMode;
  readonly graph: WalkGraph;
  goal: number;
  readonly routeId: string;
  readonly random: () => number;
  route: number[];
  cursor: number;
  lastNode: number;
  elapsed: number;
  acc: number;
  stamina: number;
  speed: number;
  moveState: MoveState;
  onGround: boolean;
  vy: number;
  replanIn: number;
  blockedFor: number;
  feintFor: number;
  climb: Climb | null;
}

function distToRoad(x: number, z: number, road: Pick<WalkPathSource, 'p'>): number {
  let best = Infinity;
  for (let i = 0; i + 3 < road.p.length; i += 2) {
    const ax = road.p[i], az = road.p[i + 1], dx = road.p[i + 2] - ax, dz = road.p[i + 3] - az;
    const d2 = dx * dx + dz * dz, u = d2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / d2)) : 0;
    best = Math.min(best, Math.hypot(x - ax - dx * u, z - az - dz * u));
  }
  return best;
}

function advanceOnRoute(graph: WalkGraph, route: readonly number[], distance: number): number {
  let walked = 0;
  for (let i = 1; i < route.length; i++) {
    const a = graph.nodes[route[i - 1]], b = graph.nodes[route[i]];
    walked += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    if (walked >= distance) return i;
  }
  return Math.max(1, route.length - 1);
}

/** Chase along currently loaded pedestrian paths; the three start locations are the only fixed geometry. */
export class StreetChase {
  /** Žluté běžecké triko a světlé vlasy: na dálku se neplete s výchozím vzhledem hráče. */
  private readonly avatar = new Avatar({ shirt: '#d9e021', pants: '#5b6470', hair: '#c9a35c' });
  private readonly caches = new Map<string, WalkCache>();
  private state: ActiveChase | null = null;
  private x = 0; private y = 0; private z = 0;
  private vx = 0; private vy = 0; private vz = 0;
  private heading = 0;

  constructor(private readonly ctx: GameCtx, private readonly busy: () => boolean = () => false) {
    this.avatar.root.name = 'street-chase-runner';
    this.avatar.root.visible = false;
    ctx.scene.add(this.avatar.root);
  }

  get active(): boolean { return this.state !== null; }
  get runnerPosition(): Readonly<{ x: number; y: number; z: number }> | null {
    return this.state ? { x: this.x, y: this.y, z: this.z } : null;
  }

  /** Called each frame; the offer appears only beside a mapped pedestrian path in one of the three locations. */
  update(dt: number): void {
    const s = this.state;
    if (s) {
      if (!this.ctx.canTravel || this.ctx.player.mode !== 'foot' || this.ctx.player.swimming || this.ctx.player.skating) {
        this.cancel(true);
        return;
      }
      // Časomíru může zrušit i tlačítko v telefonu; bez ní by se výhra ohlásila jako prohra.
      if (!this.ctx.sport.active) { this.cancel(false); return; }
      this.tick(s, Math.min(0.05, Math.max(0, dt)));
      if (this.state) this.ctx.offerInteraction({ key: 'KeyF', label: t('chase.cancel'), dist: -Infinity, action: () => this.cancel(false) });
      return;
    }
    if (!this.canStart()) return;
    const p = this.ctx.player.pos;
    let best: { site: Site; dist: number } | null = null;
    for (const site of SITE_LIST) {
      const [x, z] = toLocal(site.lat, site.lon);
      if (Math.hypot(p.x - x, p.z - z) > site.radius) continue;
      const roads = this.getPaths(site);
      let d = Infinity;
      for (const road of roads) d = Math.min(d, distToRoad(p.x, p.z, road));
      if (d <= 5 && (!best || d < best.dist)) best = { site, dist: d };
    }
    if (!best) return;
    const { site } = best;
    // Vzdálenost k ose cesty určuje jen dostupnost. U dveří, lavičky apod. má přednost místní akce.
    this.ctx.offerInteraction({ key: 'KeyE', dist: Infinity, label: t('chase.offer', { site: t(site.name) }), action: () => this.open(site) });
  }

  /** Browser tests and gamepad/dialog actions use the same guarded start path. */
  start(mode: ChaseMode, siteId: string): boolean {
    const site = SITE_LIST.find(s => s.id === siteId);
    return site ? this.begin(mode, site) : false;
  }

  status(): string {
    const s = this.state;
    if (!s) return '';
    const seconds = Math.max(0, s.elapsed);
    return t(s.mode === 'catch' ? 'chase.status.catch' : 'chase.status.escape', {
      seconds: fmtNum(seconds, 1, 1), limit: fmtNum(MAX_DURATION),
    });
  }

  cancel(silent = false): void {
    if (!this.state) return;
    this.state = null;
    this.avatar.root.visible = false;
    this.ctx.sport.cancel(true);
    if (!silent) this.ctx.hud.notify(t('chase.cancelled'), 'info');
  }

  dispose(): void { this.avatar.dispose(); }

  private canStart(): boolean {
    const p = this.ctx.player;
    return this.ctx.canTravel && p.mode === 'foot' && p.onGround && !p.swimming && !p.skating && !p.godMode
      && !this.ctx.input.uiOpen && !this.ctx.sport.active && !this.busy();
  }

  private open(site: Site): void {
    if (!this.canStart()) return;
    this.ctx.hud.dialog(t('chase.title', { site: t(site.name) }), `<p>${t('chase.intro')}</p>`, [
      { label: t('chase.catchChoice'), action: () => { this.begin('catch', site); } },
      { label: t('chase.escapeChoice'), action: () => { this.begin('escape', site); } },
    ]);
  }

  private begin(mode: ChaseMode, site: Site): boolean {
    if (!this.canStart()) return false;
    const p = this.ctx.player;
    const roads = this.getPaths(site);
    const graph = buildWalkGraph(roads, (x, z, hint) => {
      const g = this.ctx.collision.groundAt(x, z, hint);
      return { y: g.y, water: g.water };
    }, (x, z, y) => !this.ctx.collision.inside(x, z, y + 0.45)
      && !this.ctx.collision.resolve(x, z, WALK_RADIUS, y).hit);
    const start = nearestWalkNode(graph, p.pos, 9);
    if (start === null) { this.ctx.hud.notify(t('chase.noPath'), 'info'); return false; }
    const seed = Math.floor(Math.abs(p.pos.x * 91 + p.pos.z * 17 + Date.now())) >>> 0;
    const random = mulberry32(seed);
    const goal = chooseWalkDestination(graph, start, random, 55, 225);
    if (goal === null) { this.ctx.hud.notify(t('chase.noRoute'), 'info'); return false; }
    const towardGoal = walkRoute(graph, start, goal);
    if (!towardGoal || towardGoal.length < 3) { this.ctx.hud.notify(t('chase.noRoute'), 'info'); return false; }
    const ahead = advanceOnRoute(graph, towardGoal, START_AHEAD);
    const runnerNode = towardGoal[ahead];
    const route = mode === 'catch' ? towardGoal.slice(ahead) : towardGoal.slice(0, ahead + 1).reverse();
    const first = graph.nodes[runnerNode], routeId = `honicka-${site.id}-${mode === 'catch' ? 'catch' : 'escape'}`;
    const discipline = mode === 'catch' ? 'honicka-catch' : 'honicka-escape';
    if (!this.ctx.sport.startTimer(routeId, discipline)) return false;
    this.x = first.x; this.y = first.y; this.z = first.z;
    this.vx = this.vy = this.vz = 0;
    const face = graph.nodes[route[1]] ?? graph.nodes[start];
    this.heading = Math.atan2(face.x - first.x, face.z - first.z);
    const state: ActiveChase = {
      site, mode, graph, goal: mode === 'catch' ? goal : start, route, cursor: route.length > 1 ? 1 : 0,
      lastNode: runnerNode, elapsed: 0, acc: 0, stamina: 1, speed: 0, moveState: 'idle', onGround: true,
      vy: 0, replanIn: 2, blockedFor: 0, feintFor: 8, climb: null, routeId, random,
    };
    this.state = state;
    this.avatar.root.visible = true;
    this.sync();
    const bearing = Math.atan2(this.x - p.pos.x, this.z - p.pos.z);
    p.heading = bearing;
    p.sync();
    this.ctx.rig.yaw = bearing;
    this.ctx.rig.followYaw = bearing;
    this.ctx.hud.notify(t(mode === 'catch' ? 'chase.startedCatch' : 'chase.startedEscape', { site: t(site.name) }), 'info', 6000);
    return true;
  }

  private getPaths(site: Site): WalkPathSource[] {
    const cache = this.caches.get(site.id), version = `${this.ctx.world.version}:${this.ctx.peds.walkVersion}`;
    if (cache?.version === version) return cache.roads;
    const [x, z] = toLocal(site.lat, site.lon);
    const roads = this.ctx.peds.walkPathsNear(x, z, site.radius + 20);
    this.caches.set(site.id, { version, roads });
    return roads;
  }

  private tick(s: ActiveChase, dt: number): void {
    s.elapsed += dt;
    if (s.mode === 'escape') {
      s.replanIn -= dt;
      if (s.replanIn <= 0) { this.replan(s); s.replanIn = 2; }
    }
    s.acc = Math.min(s.acc + dt, FIXED * 3);
    while (s.acc >= FIXED && this.state === s) {
      this.step(s, FIXED);
      s.acc -= FIXED;
    }
    if (this.state !== s) return;
    const p = this.ctx.player.pos;
    if (Math.hypot(this.x - p.x, this.y - p.y, this.z - p.z) < CATCH_DISTANCE && Math.abs(this.y - p.y) < 1.3) {
      if (s.mode === 'catch') this.finish(true);
      else this.finish(false);
      return;
    }
    if (s.mode === 'escape' && s.elapsed >= MAX_DURATION) { this.finish(true); return; }
    if (s.mode === 'catch' && s.elapsed >= MAX_DURATION) { this.finish(false); return; }
    this.avatar.animate(dt, s.speed, s.moveState === 'roll' || s.moveState === 'hardLand' ? s.moveState : s.moveState === 'jump' || s.moveState === 'fall' || s.moveState === 'climb' ? 'air' : 'ground', undefined,
      Math.max(0, Math.min(1, (0.45 - s.elapsed) / 0.45)));
    this.sync();
  }

  private step(s: ActiveChase, dt: number): void {
    const currentId = this.routeTarget(s);
    if (currentId === null) { this.replan(s); return; }
    const target = s.graph.nodes[currentId];
    let dx = target.x - this.x, dz = target.z - this.z, dist = Math.hypot(dx, dz);
    if (dist < 0.8 && s.cursor < s.route.length) {
      s.lastNode = currentId; s.cursor++;
      if (s.cursor >= s.route.length) this.routeEnded(s);
      else this.tryFeint(s, currentId);
      const next = this.routeTarget(s);
      if (next === null) return;
      const n = s.graph.nodes[next]; dx = n.x - this.x; dz = n.z - this.z; dist = Math.hypot(dx, dz);
    }
    s.feintFor = Math.max(0, s.feintFor - dt);
    const moving = dist > 0.12;
    const tired = s.stamina < 0.12;
    const targetSpeed = moving ? (tired ? RECOVERY_SPEED : RUN_SPEED) : 0;
    const desiredX = moving ? dx / dist * targetSpeed : 0, desiredZ = moving ? dz / dist * targetSpeed : 0;
    const response = s.onGround ? 9 : 2.5, blend = 1 - Math.exp(-response * dt);
    this.vx += (desiredX - this.vx) * blend; this.vz += (desiredZ - this.vz) * blend;
    s.speed = Math.hypot(this.vx, this.vz);
    s.stamina = Math.max(0, Math.min(1, s.stamina + staminaRate(1, !tired && moving) * dt));
    if (moving) this.heading += angleDiff(this.heading, Math.atan2(this.vx, this.vz)) * Math.min(1, dt * 10);

    const ledge = this.ctx.collision.climbTarget(this.x, this.z, this.y, this.heading);
    if (s.climb) {
      const c = s.climb;
      c.remaining = Math.max(0, c.remaining - dt);
      const t = 1 - c.remaining / 0.32, u = Math.max(0, (t - 0.55) / 0.45);
      this.x = c.from.x + (c.to!.x - c.from.x) * u;
      this.z = c.from.z + (c.to!.z - c.from.z) * u;
      this.y = c.from.y + c.to!.rise * Math.min(1, t / 0.55);
      this.vx = this.vz = this.vy = 0;
      s.moveState = nextMove('climb', { grounded: true, vy: 0, moving, running: true, actionPressed: false,
        gripHeld: false, sideways: false, ledge: c.to, finished: c.remaining === 0 });
      if (c.remaining === 0) { s.climb = null; s.onGround = true; }
      return;
    }
    const nx = this.x + this.vx * dt, nz = this.z + this.vz * dt;
    const wall = this.ctx.collision.resolve(nx, nz, WALK_RADIUS, this.y);
    if (wall.hit) {
      s.blockedFor += dt;
      const move = nextMove(s.moveState, { grounded: s.onGround, vy: this.vy, moving: true, running: true,
        actionPressed: s.onGround, gripHeld: false, sideways: false, ledge, finished: true });
      if (move === 'climb' && ledge) {
        s.moveState = 'climb'; s.climb = { from: new THREE.Vector3(this.x, this.y, this.z), to: ledge, remaining: 0.32 };
      } else if (move === 'jump') {
        s.moveState = 'jump'; s.onGround = false; this.vy = 5.2;
      } else if (s.blockedFor > 0.45) this.replan(s);
      this.vx *= 0.2; this.vz *= 0.2; s.speed = Math.hypot(this.vx, this.vz);
      return;
    }
    s.blockedFor = 0; s.replanIn = 2;
    let ny = this.y;
    if (!s.onGround) { this.vy -= 19.6 * dt; ny += this.vy * dt; }
    const ground = this.ctx.collision.groundAt(nx, nz, this.y);
    if (ground.water || (s.onGround && ground.y > this.y + 0.65)) { s.blockedFor += dt; this.vx *= 0.2; this.vz *= 0.2; if (s.blockedFor > 0.45) this.replan(s); return; }
    const resolved = this.ctx.collision.resolve(nx, nz, WALK_RADIUS, ny);
    if (resolved.hit) { s.blockedFor += dt; this.vx = this.vz = 0; if (s.blockedFor > 0.45) this.replan(s); return; }
    this.x = nx; this.z = nz;
    if (s.onGround) this.y = ground.y;
    else if (ny <= ground.y) {
      this.y = ground.y; this.vy = 0; s.onGround = true;
      s.moveState = nextMove(s.moveState, { grounded: true, vy: -4, moving, running: true, actionPressed: false,
        gripHeld: false, sideways: false, ledge: null, finished: true });
    } else { this.y = ny; s.moveState = this.vy > 0 ? 'jump' : 'fall'; }
    if (s.onGround && s.moveState !== 'jump' && s.moveState !== 'fall') {
      s.moveState = nextMove(s.moveState, { grounded: true, vy: 0, moving, running: true, actionPressed: false,
        gripHeld: false, sideways: false, ledge: null, finished: true });
    }
  }

  private routeTarget(s: ActiveChase): number | null { return s.route[s.cursor] ?? null; }

  private routeEnded(s: ActiveChase): void {
    const current = nearestWalkNode(s.graph, { x: this.x, y: this.y, z: this.z }, 5);
    if (current === null) { this.replan(s); return; }
    if (s.mode === 'catch') {
      const goal = chooseWalkDestination(s.graph, current, s.random, 30, 225);
      const path = goal === null ? null : walkRoute(s.graph, current, goal);
      if (goal === null || !path || path.length < 2) { this.replan(s); return; }
      s.goal = goal;
      s.route = path; s.cursor = 1; s.lastNode = current;
    } else this.replan(s);
  }

  private replan(s: ActiveChase): void {
    const current = nearestWalkNode(s.graph, { x: this.x, y: this.y, z: this.z }, 14);
    const p = this.ctx.player.pos;
    const goal = s.mode === 'escape' ? nearestWalkNode(s.graph, p, 35) : chooseWalkDestination(s.graph, current ?? -1, s.random, 45, 225);
    const path = current === null || goal === null ? null : walkRoute(s.graph, current, goal);
    if (current === null || goal === null || !path || path.length < 2) return;
    s.goal = goal; s.route = path; s.cursor = 1; s.lastNode = current;
    s.blockedFor = 0;
  }

  private tryFeint(s: ActiveChase, nodeId: number): void {
    if (s.feintFor > 0 || s.graph.nodes[nodeId].edges.length < 3 || s.cursor >= s.route.length) return;
    if (s.random() > 0.17) return;
    const options = s.graph.nodes[nodeId].edges.filter(e => e.to !== s.lastNode);
    if (!options.length) return;
    const choice = options[Math.floor(s.random() * options.length)].to;
    const reroute = walkRoute(s.graph, choice, s.goal);
    if (!reroute || reroute.length < 2) return;
    s.route = [...s.route.slice(0, s.cursor), ...reroute];
    s.cursor = s.route.length > 1 ? s.cursor + 1 : 0;
    s.feintFor = 9;
  }

  private finish(success: boolean): void {
    const s = this.state;
    if (!s) return;
    const result = success ? this.ctx.sport.finishTimer(1) : null;
    this.state = null;
    this.avatar.root.visible = false;
    this.ctx.sport.cancel();
    if (!success || !result) {
      this.ctx.hud.notify(t(s.mode === 'catch' ? 'chase.escaped' : 'chase.caughtBy'), 'bad', 5000);
      return;
    }
    this.ctx.hud.notify(t(s.mode === 'catch' ? 'chase.resultCatch' : 'chase.resultEscape', {
      site: t(s.site.name), seconds: fmtNum(result.seconds, 1, 1),
    }), 'good', 7000);
  }

  private sync(): void {
    this.avatar.root.position.set(this.x, this.y, this.z);
    this.avatar.root.rotation.set(0, this.heading, 0);
  }
}

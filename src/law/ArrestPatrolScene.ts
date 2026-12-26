import * as THREE from 'three';
import { Avatar } from '../player/Avatar';
import type { GameCtx } from '../core/ctx';
import { buildWalkGraphSteps, nearestWalkNode, type ChasePoint, type WalkGraph } from '../sports/chaseLogic';
import { PatrolApproachPlan, PatrolDeparturePlan } from './patrolApproachPlan';
import { LocalWalkSearch, type LocalWalkSurface } from './localWalkSearch';
import { CooperativeWalkSurface } from './cooperativeSurface';
import { caseIncident, patrolDue } from './wanted';
import { t } from '../i18n';
import { emptyPatrol, patrolRemoved, patrolSpeed, stepArrestPatrol, type PatrolPhase, type PatrolState } from './arrestPatrol';

const PHASES: readonly PatrolPhase[] = ['none', 'approaching', 'near', 'caught', 'leaving'];
const REPLAN_SECONDS = 2;
// Leave headroom for the current graph or collision operation to finish.
const PLANNING_BUDGET_MS = 0.5;

/** O kolik metrů se hráč smí během plánování vzdálit od cíle, než se plán zahodí (přesun, ne běh). */
const REPLAN_RESTART_METRES = 40;
/** Kolik prvních bodů nové trasy smí hlídka přeskočit, protože je mezitím prošla. */
const JOIN_POINTS = 16;
/** Jak často hlídka z 5 až 25 m zkouší zkrátit cestu přímo k hráči. */
const LOOK_SECONDS = 0.2;
/** Stopa běžícího člověka po 1 m: od kolika bodů se vyplatí hledat kratší trasu a kdy stopa končí. */
const TRAIL_REPLAN = 25;
const TRAIL_POINTS = 200;

/** Index bodu, ke kterému má jít ten, kdo už stojí kousek po trase. */
export function joinRoute(points: readonly { x: number; z: number }[], at: { x: number; z: number }): number {
  let best = 0, distance = Infinity;
  for (let i = 0; i < Math.min(JOIN_POINTS, points.length); i++) {
    const d = Math.hypot(points[i].x - at.x, points[i].z - at.z);
    if (d < distance) { distance = d; best = i; }
  }
  const a = points[best], b = points[best + 1];
  return a && b && (b.x - a.x) * (at.x - a.x) + (b.z - a.z) * (at.z - a.z) > 0 ? best + 1 : best;
}

/** A single pedestrian patrol, independent of the arrest and transport implementation. */
export class ArrestPatrolScene {
  private state: PatrolState = emptyPatrol();
  private avatar: Avatar | null = null;
  private partner: Avatar | null = null;
  private readonly partnerAt = { x: 0, z: 0 };
  private chaseSeconds = 0;
  private surrendered = false;
  private seesPlayer = false;
  private position = { x: 0, y: 0, z: 0 };
  private heading = 0;
  private graph: WalkGraph | null = null;
  private graphVersion = '';
  private graphX = 0;
  private graphZ = 0;
  private graphRadius = 0;
  private spawnRadius = 100;
  private graphSteps: Generator<void, WalkGraph> | null = null;
  private graphSourceSteps: Generator<void, { id: number; t: 'footway'; p: ArrayLike<number> }[]> | null = null;
  private graphSurface: CooperativeWalkSurface | null = null;
  private route: number[] = [];
  /** graf, ke kterému patří `route`; novější se zatím může stavět */
  private routeGraph: WalkGraph | null = null;
  private routeFor: 'player' | 'away' = 'player';
  private cursor = 0;
  private replanIn = 0;
  private spawnRetry = 0;
  private retryTarget: ChasePoint | null = null;
  private stuckSeconds = 0;
  private lookIn = 0;
  private approachPlan: PatrolApproachPlan | null = null;
  private approachGraph: WalkGraph | null = null;
  private approachTarget: ChasePoint | null = null;
  private localRoute: ChasePoint[] = [];
  private localCursor = 0;
  /** Kudy hráč běžel z konce trasy hlídky; po jejím dojití jde hlídka po stopě a nečeká na nový plán. */
  private trail: ChasePoint[] = [];
  /** Totéž od cíle plánu, který se teprve počítá. */
  private pendingTrail: ChasePoint[] = [];
  private replan: PatrolApproachPlan | LocalWalkSearch | null = null;
  private replanTarget: ChasePoint | null = null;
  private replanGraph: WalkGraph | null = null;
  private relocationPlan: PatrolApproachPlan | null = null;
  private relocationGraph: WalkGraph | null = null;
  private relocationTarget: ChasePoint | null = null;
  private relocationRadius = 100;
  private departurePlan: PatrolDeparturePlan | null = null;
  private departureGraph: WalkGraph | null = null;
  private readonly cameraDirection = new THREE.Vector3();

  constructor(
    private readonly ctx: GameCtx,
    private readonly onCaught: (incidentId: string) => boolean,
    private readonly transferring: () => boolean = () => false,
    /** hráč slyšel výzvu a utekl */
    private readonly onEvaded: (incidentId: string) => void = () => {},
    /** řízení na ulici ještě neskončilo */
    private readonly talking: () => boolean = () => false,
  ) {}

  /** Během povodně se pozastaví i rozběhnutá hlídka. Oba modely jsou mimo dav. */
  setVisible(visible: boolean): void {
    if (this.avatar) this.avatar.root.visible = visible;
    if (this.partner) this.partner.root.visible = visible;
  }

  update(dt: number): void {
    const planningDeadline = performance.now() + PLANNING_BUDGET_MS;
    dt = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    const player = this.ctx.player.pos;
    const wanted = this.ctx.wanted.state;
    const incidentId = caseIncident(wanted);
    const distance = this.avatar ? Math.hypot(this.position.x - player.x, this.position.z - player.z) : Infinity;
    this.ctx.camera.getWorldDirection(this.cameraDirection);
    const camera = this.ctx.camera.position;
    const direction = { x: this.cameraDirection.x, z: this.cameraDirection.z };
    this.spawnRetry = Math.max(0, this.spawnRetry - dt);
    if (this.retryTarget && Math.hypot(player.x - this.retryTarget.x, player.y - this.retryTarget.y, player.z - this.retryTarget.z) > 1) {
      this.spawnRetry = 0; this.retryTarget = null; this.graphVersion = '';
    }
    const previousHandoff = this.state.handedOffIncident;
    const playerSpeed = this.ctx.player.speed ?? 0;
    const visible = !!this.avatar && distance < 60 &&
      this.ctx.collision.rayDistance(this.position.x, this.position.z, player.x, player.z, this.position.y + 1.2) >= distance - 0.4;
    this.seesPlayer = visible && (this.state.phase === 'approaching' || this.state.phase === 'near');
    // Kdo se rozeběhne, ten se nevzdal.
    if (playerSpeed > 2.4 || !this.avatar) this.surrendered = false;
    const result = stepArrestPatrol(this.state, {
      dt, wantedLevel: wanted.level, role: wanted.incidentRole ?? null,
      fightsEnabled: (this.ctx.settings.streetFights || (wanted.kind !== undefined && wanted.kind !== 'brawl')) && this.spawnRetry === 0,
      summoned: patrolDue(wanted, this.ctx.time?.abs ?? 0), visible, surrendered: this.surrendered, talking: this.talking(),
      outdoorsOnFoot: this.ctx.canTravel, transferring: this.transferring(), distance, incidentId,
    });
    this.extendTrail(this.trail, player);
    this.extendTrail(this.pendingTrail, player);
    if (!result.spawn && !this.avatar) { this.approachPlan = null; this.approachTarget = null; this.spawnRadius = 100; }
    if (result.spawn) {
      // Rozpracovaný plán se dokončí nad svým grafem, jinak by za běžícím člověkem hlídka nikdy nevyrazila.
      const graph = this.approachPlan ? this.approachGraph : this.getGraph(planningDeadline, this.spawnRadius);
      if (!graph) return;
      if (!this.approachPlan || graph !== this.approachGraph || !this.approachTarget ||
          Math.hypot(player.x - this.approachTarget.x, player.y - this.approachTarget.y, player.z - this.approachTarget.z) > REPLAN_RESTART_METRES) {
        this.approachTarget = { x: player.x, y: player.y, z: player.z };
        this.pendingTrail = [this.approachTarget];
        this.approachGraph = graph;
        this.approachPlan = new PatrolApproachPlan(graph, this.approachTarget,
          { x: camera.x, y: camera.y, z: camera.z }, direction, this.localSurface(), null, this.spawnRadius >= 230);
      }
      const plan = this.approachPlan.advance(planningDeadline);
      if (plan === undefined) return;
      this.approachPlan = null;
      if (plan === null) {
        this.approachTarget = null;
        if (this.spawnRadius < 180) { this.spawnRadius = 180; return; }
        if (this.spawnRadius < 230) { this.spawnRadius = 230; return; }
        this.spawnRadius = 100; this.spawnRetry = REPLAN_SECONDS;
        this.retryTarget = { x: player.x, y: player.y, z: player.z }; return;
      }
      this.spawnRadius = 100; this.retryTarget = null;
      const node = plan.spawn;
      const dx = node.x - camera.x, dz = node.z - camera.z;
      const cameraLength = Math.hypot(dx, dz) * Math.hypot(direction.x, direction.z);
      const visible = cameraLength === 0 || (dx * direction.x + dz * direction.z) / cameraLength >= Math.cos(50 * Math.PI / 180);
      // Plán vznikal i za běhu hráče: místo příchodu nesmí být mezitím v záběru ani těsně u něj.
      const spawnDistance = Math.hypot(node.x - player.x, node.z - player.z);
      if (spawnDistance < 30 || visible && (!plan.visibleFallback || spawnDistance < 90)) {
        this.approachTarget = null; return;
      }
      this.position = { x: node.x, y: node.y, z: node.z };
      this.route = plan.graphRoute; this.cursor = 0; this.routeGraph = graph; this.routeFor = 'player';
      this.localRoute = plan.localRoute; this.localCursor = 0;
      this.trail = this.pendingTrail; this.pendingTrail = [];
      this.avatar = new Avatar({ shirt: '#172b48', pants: '#172b48', hair: '#302b28' });
      this.avatar.attachPoliceCap();
      this.avatar.root.name = 'arrest-patrol';
      this.ctx.scene.add(this.avatar.root);
      this.partnerAt.x = node.x; this.partnerAt.z = node.z;
      this.replanIn = REPLAN_SECONDS;
    }
    this.state = result.state;
    if (result.caught && incidentId && !this.onCaught(incidentId)) {
      this.state = { ...this.state, phase: 'near', contactSeconds: 0, handedOffIncident: previousHandoff };
    }
    if (!this.avatar) return;
    if (result.ordered) this.ctx.hud.notify(t('law.patrol.stop'), 'bad', 6000);
    if (result.evaded && incidentId) this.onEvaded(incidentId);
    if (result.destination === 'player' && this.state.ordered && !this.surrendered && distance < 25 && playerSpeed <= 2.4 && !this.ctx.input.uiOpen) {
      // přednost před „Zrušit běh“ a dalšími činnostmi, které klávesu nabízejí bez ohledu na okolí
      this.ctx.offerInteraction({ key: 'KeyE', dist: 0.3, priority: true, label: t('law.patrol.surrender'), action: () => { this.surrendered = true; } });
    }

    if (this.state.phase === 'leaving') {
      const dx = this.position.x - camera.x, dz = this.position.z - camera.z;
      const length = Math.hypot(dx, dz) * Math.hypot(direction.x, direction.z);
      if (distance > 60 || (length > 0 && (dx * direction.x + dz * direction.z) / length < Math.cos(50 * Math.PI / 180))) {
        this.removeAvatar();
        this.state = patrolRemoved(this.state);
        this.spawnRetry = REPLAN_SECONDS;
        return;
      }
    }
    if (result.destination && result.destination !== this.routeFor) this.clearRoute(result.destination);
    this.replanIn -= dt;
    // Nehotový plán snímek neukončí: hlídka zatím pokračuje po dosavadní trase.
    if (this.replanIn <= 0 && result.destination) this.planRoute(result.destination, planningDeadline, direction);
    const speed = result.destination === 'player' ? patrolSpeed(playerSpeed, visible, this.chaseSeconds) : 1.5;
    this.chaseSeconds = speed > 2.6 ? this.chaseSeconds + dt : Math.max(0, this.chaseSeconds - dt * 0.5);
    let remaining = speed * dt;
    let moved = 0;
    // Volná cesta se ověřuje nejvýš jednou za snímek, zdálky jen občas; mezitím vede hlídku stopa.
    this.lookIn -= dt;
    const close = distance <= 5, look = close || (this.lookIn <= 0 && distance <= 25 && this.route.length + this.trail.length > 0 && this.cursor >= this.route.length);
    if (look && !close) this.lookIn = LOOK_SECONDS;
    const direct = look && result.destination === 'player' && this.clearPath(this.position, player);
    while (remaining > 0 && result.destination) {
      if (direct) { this.route = []; this.localRoute = []; this.cursor = this.localCursor = 0; this.trail = [{ x: player.x, y: player.y, z: player.z }]; }
      const target = direct ? player : this.routeGraph?.nodes[this.route[this.cursor]] ?? this.localRoute[this.localCursor] ?? this.trail[0];
      if (!target) break;
      const dx = target.x - this.position.x, dz = target.z - this.position.z;
      const length = Math.hypot(dx, dz);
      if (length < 0.01) { if (direct) break; this.passPoint(); continue; }
      if (direct) this.heading = Math.atan2(dx, dz);
      const available = direct ? Math.max(0, length - 1) : length;
      if (available === 0) break;
      const step = Math.min(remaining, available);
      this.position.x += dx / length * step;
      this.position.z += dz / length * step;
      this.heading = Math.atan2(dx, dz);
      remaining -= step; moved += step;
      if (step === length && !direct) this.passPoint();
      // Odstup 1 m vychází jen se zaokrouhlením; další kolo by se posouvalo o 1e-16 m donekonečna.
      if (direct && step === available) break;
    }
    if (result.destination === 'player' && distance > 1.5) {
      this.stuckSeconds = moved < 0.01 ? this.stuckSeconds + dt : 0;
      if (moved >= 0.01) { this.relocationPlan = null; this.relocationRadius = 100; }
      if (this.stuckSeconds >= 10) {
        const dx = this.position.x - camera.x, dz = this.position.z - camera.z;
        const cameraLength = Math.hypot(dx, dz) * Math.hypot(direction.x, direction.z);
        const unseen = cameraLength > 0 && (dx * direction.x + dz * direction.z) / cameraLength < Math.cos(50 * Math.PI / 180);
        if (!unseen) {
          this.relocationPlan = null; this.relocationRadius = 100; this.replanIn = 0;
        } else {
          const graph = this.getGraph(planningDeadline, this.relocationRadius);
          if (graph) {
            if (!this.relocationPlan || this.relocationGraph !== graph || !this.relocationTarget ||
                Math.hypot(player.x - this.relocationTarget.x, player.y - this.relocationTarget.y, player.z - this.relocationTarget.z) > 1) {
              this.relocationGraph = graph; this.relocationTarget = { x: player.x, y: player.y, z: player.z };
              this.relocationPlan = new PatrolApproachPlan(graph, this.relocationTarget,
                { x: camera.x, y: camera.y, z: camera.z }, direction, this.localSurface());
            }
            const plan = this.relocationPlan.advance(planningDeadline);
            if (plan !== undefined) {
              this.relocationPlan = null;
              if (!plan && this.relocationRadius < 180) { this.relocationRadius = 180; return; }
              this.relocationRadius = 100; this.stuckSeconds = 0; this.replanIn = 0;
              if (plan) {
                const px = plan.spawn.x - camera.x, pz = plan.spawn.z - camera.z;
                const length = Math.hypot(px, pz) * Math.hypot(direction.x, direction.z);
                if (length > 0 && (px * direction.x + pz * direction.z) / length < Math.cos(50 * Math.PI / 180)) {
                  this.position = { x: plan.spawn.x, y: plan.spawn.y, z: plan.spawn.z };
                  this.route = plan.graphRoute; this.cursor = 0; this.routeGraph = graph; this.localRoute = plan.localRoute; this.localCursor = 0; this.trail = [this.relocationTarget]; this.replan = null;
                  this.approachTarget = this.relocationTarget; this.replanIn = REPLAN_SECONDS;
                }
              }
            }
          }
        }
      }
    } else this.stuckSeconds = 0;
    this.position.y = this.ctx.collision.groundAt(this.position.x, this.position.z, this.position.y).y;
    this.avatar.root.position.set(this.position.x, this.position.y, this.position.z);
    this.avatar.root.rotation.set(0, this.heading, 0);
    this.avatar.animate(dt, dt > 0 ? moved / dt : 0);
    if (!result.spawn) this.movePartner(dt, speed);
  }

  private passPoint(): void {
    if (this.cursor < this.route.length) this.cursor++;
    else if (this.localCursor < this.localRoute.length) this.localCursor++;
    else this.trail.shift();
  }

  /** Prodlouží stopu o místo, kam hráč doběhl; přeskok, přelezení plotu nebo přesun ji ukončí. */
  private extendTrail(trail: ChasePoint[], player: ChasePoint): void {
    const last = trail[trail.length - 1];
    if (!last) return;
    const length = Math.hypot(player.x - last.x, player.z - last.z);
    if (length < 1) return;
    const { collision } = this.ctx;
    // Ve skoku se nic nezapisuje, o stopě rozhodne až dopad.
    if (length <= 4 && player.y - collision.groundAt(player.x, player.z, player.y).y > 0.3) return;
    if (length > 4 || trail.length >= TRAIL_POINTS || Math.abs(player.y - last.y) > length ||
        collision.inside(player.x, player.z, player.y + 0.45) ||
        collision.rayDistance(last.x, last.z, player.x, player.z, last.y + 0.5) < length - 0.05) { trail.length = 0; return; }
    trail.push({ x: player.x, y: player.y, z: player.z });
  }

  /** Druhá postava vzniká až ve snímku po první, aby se jejich příprava nesešla. */
  private addPartner(): void {
    this.partner = new Avatar({ shirt: '#172b48', pants: '#172b48', hair: '#5b4636' });
    this.partner.attachPoliceCap();
    this.partner.root.name = 'arrest-patrol-partner';
    this.partner.root.position.set(this.partnerAt.x, this.position.y, this.partnerAt.z);
    this.ctx.scene.add(this.partner.root);
  }

  /** Druhý strážník se drží krok za prvním; u hráče si stoupne vedle něj. */
  private movePartner(dt: number, speed: number): void {
    if (!this.partner) return this.addPartner();
    const partner = this.partner;
    const at = this.partnerAt, sin = Math.sin(this.heading), cos = Math.cos(this.heading);
    const side = { x: this.position.x - sin * 0.7 + cos * 0.8, z: this.position.z - cos * 0.7 - sin * 0.8 };
    const blocked = this.ctx.collision.resolve(side.x, side.z, 0.3, this.position.y).hit;
    const tx = blocked ? this.position.x - sin * 1.1 : side.x, tz = blocked ? this.position.z - cos * 1.1 : side.z;
    const dx = tx - at.x, dz = tz - at.z, gap = Math.hypot(dx, dz);
    const step = gap > 12 ? gap : Math.min(gap, speed * 1.15 * dt);
    if (gap > 0.05) { at.x += dx / gap * step; at.z += dz / gap * step; }
    partner.root.position.set(at.x, this.ctx.collision.groundAt(at.x, at.z, this.position.y).y, at.z);
    partner.root.rotation.set(0, gap > 0.4 ? Math.atan2(dx, dz) : this.heading, 0);
    partner.animate(dt, dt > 0 && gap > 0.05 && gap <= 12 ? step / dt : 0);
  }

  /** Rozpracuje novou trasu v rozpočtu snímku; po dokončení ji vymění za dosavadní. */
  private planRoute(destination: 'player' | 'away', deadline: number, direction: { x: number; z: number }): void {
    const player = this.ctx.player.pos, camera = this.ctx.camera.position;
    const moved = (from: ChasePoint) => Math.hypot(player.x - from.x, player.y - from.y, player.z - from.z);
    this.replanIn = 0;
    this.localSurface().setDeadline?.(deadline);
    if (destination === 'player') {
      // Trasa a stopa vedou až k hráči; nový plán má smysl, teprve když by jimi hlídka šla oklikou.
      if (!this.replan && this.trail.length > 0 && this.trail.length < TRAIL_REPLAN) return;
      if (!this.replan && this.approachTarget && moved(this.approachTarget) <= 1) { this.replanIn = REPLAN_SECONDS; return; }
      // Rozpracovaný plán se dokončí i za pohybu hráče, jinak by běžícího člověka nikdy nedohnal.
      if (this.replan && this.replanTarget && moved(this.replanTarget) > REPLAN_RESTART_METRES) this.replan = null;
      if (!this.replan) {
        const graph = this.getGraph(deadline);
        if (!graph) return;
        this.replanGraph = graph;
        this.replanTarget = { x: player.x, y: player.y, z: player.z };
        this.pendingTrail = [this.replanTarget];
        const from = nearestWalkNode(graph, this.position, 5);
        this.replan = from === null
          ? new LocalWalkSearch({ ...this.position }, this.replanTarget, this.localSurface())
          : new PatrolApproachPlan(graph, this.replanTarget, { x: camera.x, y: camera.y, z: camera.z }, direction, this.localSurface(), from);
      }
      let route: number[], local: ChasePoint[], found: boolean;
      if (this.replan instanceof LocalWalkSearch) {
        const points = this.replan.advance(deadline);
        if (points === undefined) return;
        found = points !== null; route = []; local = points ?? [];
      } else {
        const plan = this.replan.advance(deadline);
        if (plan === undefined) return;
        found = plan !== null; route = plan?.graphRoute ?? []; local = plan?.localRoute ?? [];
      }
      this.replan = null; this.replanIn = REPLAN_SECONDS;
      const target = this.replanTarget, trail = this.pendingTrail;
      this.replanTarget = null; this.pendingTrail = [];
      if (this.trail.length > 0) {
        // Hlídka mezitím šla po stopě: na novou trasu přejde, jen když na ni z místa opravdu dosáhne.
        const points = route.length ? route.map(id => this.replanGraph!.nodes[id]) : local;
        const next = points[joinRoute(points, this.position)];
        if (!found || !next || !this.clearPath(this.position, next)) return;
      }
      this.route = route; this.localRoute = local; this.routeGraph = this.replanGraph;
      this.approachTarget = found ? target : null; this.trail = found ? trail : [];
    } else {
      if (!this.departurePlan) {
        const graph = this.getGraph(deadline);
        if (!graph) return;
        this.departureGraph = graph;
        this.departurePlan = new PatrolDeparturePlan(graph, { ...this.position },
          { x: player.x, y: player.y, z: player.z }, { x: camera.x, y: camera.y, z: camera.z }, direction);
      }
      const route = this.departurePlan.advance(deadline);
      if (route === undefined) return;
      this.route = route ?? []; this.departurePlan = null; this.routeGraph = this.departureGraph;
      this.localRoute = []; this.approachTarget = null;
    }
    // Během plánování hlídka popošla: naváže tam, kde právě je, a nevrací se na začátek.
    this.cursor = 0; this.localCursor = 0;
    if (this.route.length) this.cursor = joinRoute(this.route.map(id => this.routeGraph!.nodes[id]), this.position);
    else this.localCursor = joinRoute(this.localRoute, this.position);
    this.replanIn = REPLAN_SECONDS;
  }

  private clearRoute(destination: 'player' | 'away'): void {
    this.routeFor = destination;
    this.route = []; this.localRoute = []; this.trail = []; this.pendingTrail = []; this.cursor = this.localCursor = 0;
    this.approachTarget = null; this.replan = null; this.replanTarget = null; this.departurePlan = null;
    this.replanIn = 0;
  }

  private clearPath(a: ChasePoint, b: ChasePoint): boolean {
    const dx = b.x - a.x, dz = b.z - a.z, distance = Math.hypot(dx, dz);
    if (this.ctx.collision.rayDistance(a.x, a.z, b.x, b.z, a.y + 0.5) < distance - 0.1) return false;
    const steps = Math.max(1, Math.ceil(distance / 0.5));
    for (let i = 0; i <= steps; i++) {
      const x = a.x + dx * i / steps, z = a.z + dz * i / steps;
      const y = this.ctx.collision.groundAt(x, z, a.y).y;
      if (this.ctx.collision.inside(x, z, y + 0.45) || this.ctx.collision.resolve(x, z, 0.3, y).hit) return false;
    }
    return true;
  }

  private localSurface(): LocalWalkSurface {
    return this.graphSurface ??= new CooperativeWalkSurface(this.ctx.collision);
  }

  private getGraph(deadline: number, radius = 100): WalkGraph | null {
    const p = this.ctx.player.pos;
    const version = `${this.ctx.world.version}:${this.ctx.peds.walkVersion}`;
    if ((!this.graph && !this.graphSteps && !this.graphSourceSteps) || radius > this.graphRadius ||
        // Rozestavěný graf se dokončí i za běhu hráče; okruh 100 m má rezervu.
        (this.graph || Math.hypot(p.x - this.graphX, p.z - this.graphZ) > 50) && (version !== this.graphVersion || Math.hypot(p.x - this.graphX, p.z - this.graphZ) > 25)) {
      this.graphX = p.x; this.graphZ = p.z; this.graphVersion = version;
      this.graphRadius = radius;
      this.graph = null; this.graphSteps = null;
      this.graphSurface = new CooperativeWalkSurface(this.ctx.collision);
      this.graphSourceSteps = this.ctx.peds.walkPathsNearSteps(p.x, p.z, radius);
    }
    const surface = this.localSurface(); surface.setDeadline?.(deadline);
    while (this.graphSourceSteps && performance.now() < deadline) {
      const step = this.graphSourceSteps.next();
      if (step.done) {
        this.graphSourceSteps = null;
        this.graphSteps = buildWalkGraphSteps(step.value,
          (x, z, hint) => this.ctx.collision.groundAt(x, z, hint === 0 ? p.y : hint),
          (x, z, y) => surface.clearAt(x, z, y));
      }
    }
    while (this.graphSteps && performance.now() < deadline) {
      const step = this.graphSteps.next();
      if (step.done) { this.graph = step.value; this.graphSteps = null; }
    }
    return this.graph;
  }

  /** Hráč v posledním případu utekl přes výzvu hlídky. */
  get fled(): boolean {
    const id = this.state.evadedIncident;
    return !!id && this.ctx.wanted.state.incidentIds.includes(id);
  }

  /** Hlídka má hráče na očích, takže pátrání nechladne. */
  get sees(): boolean { return this.seesPlayer; }

  serialize(): PatrolState { return { ...this.state }; }

  load(raw: unknown): void {
    this.removeAvatar();
    if (!raw || typeof raw !== 'object') { this.state = emptyPatrol(); return; }
    const value = raw as Partial<PatrolState>;
    const phase = value.phase;
    if (!phase || !PHASES.includes(phase) || typeof value.contactSeconds !== 'number' ||
        !Number.isFinite(value.contactSeconds) || value.contactSeconds < 0 ||
        !(value.handedOffIncident === null || typeof value.handedOffIncident === 'string')) {
      this.state = emptyPatrol(); return;
    }
    this.state = { phase: 'none', contactSeconds: 0, handedOffIncident: value.handedOffIncident,
      ...(typeof value.evadedIncident === 'string' ? { evadedIncident: value.evadedIncident } : {}) };
  }

  private removeAvatar(): void { this.avatar?.dispose(); this.avatar = null; this.partner?.dispose(); this.partner = null; this.chaseSeconds = 0; this.surrendered = this.seesPlayer = false; this.route = []; this.localRoute = []; this.trail = []; this.pendingTrail = []; this.approachPlan = null; this.approachTarget = null; this.replan = null; this.replanTarget = null; this.relocationPlan = null; this.relocationTarget = null; this.relocationRadius = 100; this.departurePlan = null; }
  dispose(): void { this.removeAvatar(); }
}

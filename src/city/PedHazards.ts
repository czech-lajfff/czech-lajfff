import { EDGE } from '../data/roadCodec.mjs';
import type { GameCtx } from '../core/ctx';
import type { RoadGraph } from '../roads/RoadGraph';
import { STATE, type PersonState } from '../people/rig';
import type { Ped } from './Pedestrians';
import { BEACON_RANGE, HazardAction, PED_RADIUS, dodgeTarget, hearHorn, reactionBounds, roadHazard, roadReaction, vehicleOccupies, type RoadHazard } from './pedHazard';
import { playerThreat, shoveVelocity, PLAYER_DODGE_SPEED, type PlayerMotion } from './pedPlayer';
import { playerImpactKnocksDown } from './pedFallLogic';

interface Band { ax: number; az: number; bx: number; bz: number; r: number }
const SAMPLE_STEP = 0.14;
const bounds = () => ({ x0: 0, x1: 0, z0: 0, z1: 0 });
type Bounds = ReturnType<typeof bounds>;

export function pedHazardMemory() {
  return {
    active: false, from: { x: 0, y: 0, z: 0 }, tx: 0, tz: 0, vx: 0, vz: 0,
    until: 0, returning: false, action: HazardAction.None as HazardAction, beacon: false,
    carX: 0, carZ: 0, horn: { x: 0, z: 0 }, hornUntil: 0,
    playerUntil: 0, playerCooldown: 0, playerVx: 0, playerVz: 0,
    playerReturning: false, playerReturnUntil: 0,
    playerDodgeActive: false, playerDodgeStart: 0, playerDodgeUntil: 0, playerFromX: 0, playerFromY: 0, playerFromZ: 0,
    playerToX: 0, playerToZ: 0,
  };
}

function inBounds(x: number, z: number, b: Bounds): boolean {
  return x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1;
}

/** Krátká odbočka od chůze. Trasu přechodu ani polohu v ní nepřepisujeme. */
export class PedHazards {
  /** Volá se jen při skutečném přímém kontaktu běžícího hráče, nikdy při předpovězeném úhybu. */
  onKnockdown: ((ped: Ped, nx: number, nz: number, closingSpeed: number) => boolean) | null = null;
  private readonly carBounds = bounds();
  private readonly serviceBounds = bounds();
  private carMoving = false;
  private serviceMoving = false;
  private readonly roads: number[] = [];
  private readonly rails: Band[] = [];
  private readonly ground = { y: 0, water: false, bridge: false, level: 0 };
  private readonly resolved = { x: 0, z: 0, hit: false, nx: 0, nz: 0 };
  private readonly target = { x: 0, z: 0 };
  private checkPed: Ped | null = null;
  private edge = -1;
  private radius = 0;
  private blocked = false;
  private samples = 0;
  private readonly xs: number[] = [];
  private readonly zs: number[] = [];
  private readonly zebra: boolean[] = [];

  constructor(private ctx: GameCtx) {}

  prepare(player: RoadHazard | null, service: RoadHazard | null): boolean {
    this.carMoving = reactionBounds(player, false, this.carBounds);
    this.serviceMoving = reactionBounds(service, true, this.serviceBounds);
    return this.carMoving || this.serviceMoving;
  }

  step(p: Ped, dt: number, now: number, player: RoadHazard | null, service: RoadHazard | null, horn: boolean,
       graph: RoadGraph | undefined, tracks: (x: number, z: number, r: number, out: Band[]) => void): boolean {
    const m = p.hazard;
    const origin = m.active ? m.from : p;
    const x = origin.x, z = origin.z;
    const car = this.carMoving && inBounds(x, z, this.carBounds);
    const izs = this.serviceMoving && inBounds(x, z, this.serviceBounds);
    if (p.startle && now >= m.hornUntil) p.startle = undefined;
    if (!car && !izs && !horn && !m.active && now >= m.hornUntil) return false;

    if (horn && player && hearHorn(p, player) && this.visible(p, player)) {
      m.horn.x = player.x; m.horn.z = player.z; m.hornUntil = now + 0.8;
      p.startle = m.horn;
    }

    let action: HazardAction = HazardAction.None, vehicle: RoadHazard | null = null;
    const vx = m.active ? m.vx : p.vx, vz = m.active ? m.vz : p.vz;
    if (car && player && Math.abs(player.y - origin.y) < 2) {
      action = roadReaction(origin, vx, vz, player);
      if (action !== HazardAction.None && this.visible(p, player)) vehicle = player;
    }
    if (!vehicle && izs && service && Math.abs(service.y - origin.y) < 2
      && (x - service.x) ** 2 + (z - service.z) ** 2 < BEACON_RANGE ** 2) {
      action = roadReaction(origin, vx, vz, service);
      if (action !== HazardAction.None && this.visible(p, service)) vehicle = service;
    }

    // Zastavení před dráhou není úkrok: může se změnit v úkrok, pokud vůz stočí přímo na chodce.
    const dodge = action === HazardAction.Dodge || action === HazardAction.Yield;
    if (vehicle && (!m.active || (m.action === HazardAction.Stop && dodge))) {
      if (!m.active) {
        m.from.x = p.x; m.from.y = p.y; m.from.z = p.z;
        m.vx = vx; m.vz = vz;
      }
      m.tx = p.x; m.tz = p.z;
      if (dodge) {
        if (graph && this.safeDodge(p, vehicle, graph, tracks)) {
          m.tx = this.target.x; m.tz = this.target.z;
        // Nemá-li kam uhnout, nezastavovat rozběhnutého uprostřed zebry.
        } else if (p.xing?.walking && p.xing.q > p.xing.cum[1] && p.xing.q < p.xing.cum[2]) {
          m.active = false;
          return false;
        }
      }
      m.active = true; m.action = action;
    }

    if (m.active) {
      // Nevracet se do dráhy, dokud nepomine hrozba pro původní místo. Nový příjezd přeruší návrat.
      if (vehicle || vehicleOccupies(m.from, player) || vehicleOccupies(m.from, service)) {
        m.until = now + 0.35;
        m.returning = false;
        if (vehicle) {
          m.carX = vehicle.x; m.carZ = vehicle.z; m.beacon = vehicle.beacon;
        }
      } else if (now >= m.until) m.returning = true;
      if (this.move(p, dt, now) && m.returning) m.active = false;
      return true;
    }

    if (now < m.hornUntil && !p.xing?.walking) {
      p.h = Math.atan2(m.horn.x - p.x, m.horn.z - p.z);
      p.vx = p.vz = 0;
      p.state = STATE.STARTLE;
      return true;
    }
    return false;
  }

  /** Chodec před hráčem uhne; při skutečném kontaktu udělá několik bezpečných kroků a krátce zakolísá. */
  reactToPlayer(p: Ped, dt: number, now: number, player: PlayerMotion, graph: RoadGraph | undefined,
                tracks: (x: number, z: number, r: number, out: Band[]) => void): boolean {
    const m = p.hazard;
    if (now < m.playerUntil) return this.movePlayerImpact(p, dt);
    if (m.playerUntil > 0) {
      m.playerUntil = 0;
      m.playerVx = m.playerVz = 0;
      m.playerReturning = true;
    }
    if (m.playerReturning) {
      const homeDistance = Math.hypot(player.x - m.playerFromX, player.z - m.playerFromZ);
      const homeThreat = playerThreat({ x: m.playerFromX, y: m.playerFromY, z: m.playerFromZ, vx: 0, vz: 0 }, player);
      if (homeDistance > 0.95 && !homeThreat && this.movePlayerDodge(p, m.playerFromX, m.playerFromZ, dt, 1.2, STATE.WALK)) {
        m.playerReturning = false;
      } else if (now < m.playerReturnUntil) {
        p.vx = p.vz = 0; p.state = STATE.STAND;
        return true;
      } else m.playerReturning = false;
    }
    if (m.playerDodgeActive) {
      const currentThreat = playerThreat(p, player);
      if (currentThreat?.action === 'contact') {
        m.playerDodgeActive = false;
        m.playerCooldown = 0;
      } else {
        const homeThreat = playerThreat({ x: m.playerFromX, y: m.playerFromY, z: m.playerFromZ, vx: 0, vz: 0 }, player);
        if (now < m.playerDodgeStart) {
          p.vx = p.vz = 0; p.state = STATE.STAND;
        } else if (now < m.playerDodgeUntil || currentThreat || homeThreat) {
          if (this.movePlayerDodge(p, m.playerToX, m.playerToZ, dt, PLAYER_DODGE_SPEED)) {
            p.vx = p.vz = 0; p.state = STATE.STAND;
          }
        } else if (this.movePlayerDodge(p, m.playerFromX, m.playerFromZ, dt, 1.55)) {
          m.playerDodgeActive = false;
        }
        return true;
      }
    }
    if (now < m.playerCooldown || m.active) return false;

    const threat = playerThreat(p, player);
    if (!threat) return false;
    if (threat.action === 'contact') {
      if (this.knockDown(p, now, threat)) return true;
      const impulse = shoveVelocity(threat);
      m.playerUntil = now + impulse.duration;
      m.playerCooldown = now + impulse.duration + 0.8;
      m.playerReturnUntil = now + impulse.duration + 0.45;
      m.playerFromX = p.x; m.playerFromY = p.y; m.playerFromZ = p.z;
      m.playerVx = impulse.x;
      m.playerVz = impulse.z;
      return this.movePlayerImpact(p, dt);
    }

    const speed = Math.hypot(player.vx, player.vz);
    const heading = Math.atan2(player.vx, player.vz);
    const hazard = roadHazard(player.x, player.y, player.z, heading, speed, 0.36, 0.36);
    if (!graph || !this.safeDodge(p, hazard, graph, tracks)) return false;
    m.playerFromX = p.x; m.playerFromY = p.y; m.playerFromZ = p.z;
    m.playerToX = this.target.x; m.playerToZ = this.target.z;
    m.playerDodgeStart = now + 0.2;
    m.playerDodgeUntil = now + 0.4;
    m.playerDodgeActive = true;
    m.playerCooldown = now + 0.6;
    p.vx = p.vz = 0; p.state = STATE.STAND;
    return true;
  }

  /** Silný přímý kontakt má přednost před čekáním u přechodu, rozhovorem i úkrytem před deštěm. */
  knockDownOnContact(p: Ped, now: number, player: PlayerMotion): boolean {
    const m = p.hazard;
    if (now < m.playerCooldown) return false;
    const threat = playerThreat(p, player);
    return !!threat && threat.action === 'contact' && this.knockDown(p, now, threat);
  }

  private knockDown(p: Ped, now: number, threat: NonNullable<ReturnType<typeof playerThreat>>): boolean {
    if (!playerImpactKnocksDown(threat.closingSpeed)
      || !this.onKnockdown?.(p, threat.normalX, threat.normalZ, threat.closingSpeed)) return false;
    const m = p.hazard;
    m.playerUntil = 0;
    m.playerCooldown = now + 3;
    m.playerReturning = false;
    m.playerDodgeActive = false;
    p.vx = p.vz = 0;
    return true;
  }

  private visible(p: Ped, v: RoadHazard): boolean {
    const dist = Math.hypot(p.x - v.x, p.z - v.z);
    return this.ctx.collision.rayDistance(p.x, p.z, v.x, v.z, p.y + 1.2) >= dist - 0.1;
  }

  /** Výška podrážek na bezpečném místě: i při úkroku přes obrubník stojí člověk na nakreslené dlažbě, ne v ní. */
  private safeHeight(x: number, y: number, z: number): number | null {
    const col = this.ctx.collision, g = col.groundAt(x, z, y, this.ground);
    return !g.water && Math.abs(g.y - y) <= 0.35 && !col.resolve(x, z, PED_RADIUS, g.y, 1.8, this.resolved).hit ? g.y + (g.bridge ? 0 : col.footLift?.(x, z, g.y) ?? 0) : null;
  }

  /** Integruje krátký impuls po malých krocích; každá poloha musí mít oporu a volný prostor pro celé tělo. */
  private movePlayerImpact(p: Ped, dt: number): boolean {
    const m = p.hazard;
    const speed = Math.hypot(m.playerVx, m.playerVz);
    const drag = Math.exp(-5.2 * dt);
    const step = speed * (1 - drag) / 5.2;
    if (step > 1e-5 && speed > 1e-5) {
      const n = Math.ceil(step / SAMPLE_STEP);
      const ox = p.x, oz = p.z;
      for (let i = 1; i <= n; i++) {
        const f = step * (i / n) / speed;
        const x = ox + m.playerVx * f, z = oz + m.playerVz * f;
        const y = this.safeHeight(x, p.y, z);
        if (y === null) { m.playerVx = m.playerVz = 0; break; }
        p.x = x; p.z = z; p.y = y;
      }
    }
    m.playerVx *= drag; m.playerVz *= drag;
    p.vx = m.playerVx; p.vz = m.playerVz;
    if (speed > 0.05) p.h = Math.atan2(m.playerVx, m.playerVz);
    p.state = STATE.STUMBLE;
    return true;
  }

  /** Přesun i návrat úkroku vzorkuje jako impuls, aby se nesvezl přes římsu nebo stěnu. */
  private movePlayerDodge(p: Ped, tx: number, tz: number, dt: number, speed: number, state: PersonState = STATE.RUN): boolean {
    const dx = tx - p.x, dz = tz - p.z, distance = Math.hypot(dx, dz);
    const step = Math.min(distance, dt * speed);
    if (step > 1e-4) {
      const n = Math.ceil(step / SAMPLE_STEP), ox = p.x, oz = p.z;
      for (let i = 1; i <= n; i++) {
        const f = (step / distance) * (i / n), x = ox + dx * f, z = oz + dz * f;
        const y = this.safeHeight(x, p.y, z);
        if (y === null) break;
        p.x = x; p.z = z; p.y = y;
      }
      if (p.x !== ox || p.z !== oz) {
        p.vx = (p.x - ox) / dt; p.vz = (p.z - oz) / dt;
        p.h = Math.atan2(dx, dz); p.state = state;
        return distance - step < 1e-4 && Math.hypot(p.x - ox, p.z - oz) >= step - 1e-5;
      }
    }
    p.vx = p.vz = 0; p.state = STATE.STAND;
    return distance < 1e-4;
  }

  private move(p: Ped, dt: number, now: number): boolean {
    const m = p.hazard;
    const dx = (m.returning ? m.from.x : m.tx) - p.x, dz = (m.returning ? m.from.z : m.tz) - p.z;
    const d = Math.hypot(dx, dz);
    const step = Math.min(d, dt * (m.returning ? 1.55 : m.beacon ? 1.9 : 3.2));
    if (step > 1e-4) {
      const n = Math.ceil(step / SAMPLE_STEP);
      const ox = p.x, oz = p.z;
      for (let i = 1; i <= n; i++) {
        const f = (step / d) * (i / n), x = ox + dx * f, z = oz + dz * f;
        const y = this.safeHeight(x, p.y, z);
        if (y === null) break;
        p.x = x; p.z = z; p.y = y;
      }
      if (p.x !== ox || p.z !== oz) {
        p.vx = (p.x - ox) / dt; p.vz = (p.z - oz) / dt;
        p.h = Math.atan2(dx, dz);
        p.state = m.returning || m.beacon ? STATE.WALK : STATE.RUN;
        return d - step < 1e-4 && Math.hypot(p.x - ox, p.z - oz) >= step - 1e-5;
      }
    }
    p.h = Math.atan2(m.carX - p.x, m.carZ - p.z);
    p.vx = p.vz = 0;
    p.state = p.xing && !p.xing.walking ? STATE.WAIT : now < m.hornUntil ? STATE.STARTLE : STATE.STAND;
    return d < 1e-4;
  }

  private readonly roadSegment = (ax: number, az: number, bx: number, bz: number) => {
    if (!this.blocked) this.blocked = this.entersBand(ax, az, bx, bz, this.radius, this.edge);
  };

  private entersBand(ax: number, az: number, bx: number, bz: number, r: number, edge: number): boolean {
    const p = this.checkPed!;
    const reach = r + 3;
    if (p.x < Math.min(ax, bx) - reach || p.x > Math.max(ax, bx) + reach
      || p.z < Math.min(az, bz) - reach || p.z > Math.max(az, bz) + reach) return false;
    const dx = bx - ax, dz = bz - az, inv = 1 / (dx * dx + dz * dz || 1);
    const u = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) * inv));
    const limit = Math.min(r * r, (p.x - ax - dx * u) ** 2 + (p.z - az - dz * u) ** 2) - 1e-5;
    const onCrossing = edge >= 0 && p.xing?.walking && p.xing.c.edges.includes(edge);
    for (let i = 0; i < this.samples; i++) {
      if (onCrossing && this.zebra[i]) continue;
      const x = this.xs[i] - ax, z = this.zs[i] - az;
      const t = Math.max(0, Math.min(1, (x * dx + z * dz) * inv));
      if ((x - dx * t) ** 2 + (z - dz * t) ** 2 < limit) return true;
    }
    return false;
  }

  private safeDodge(p: Ped, v: RoadHazard, graph: RoadGraph,
                    tracks: (x: number, z: number, r: number, out: Band[]) => void): boolean {
    this.checkPed = p;
    this.rails.length = 0;
    tracks(p.x, p.z, 7, this.rails);
    const edges = graph.edgesNear(p.x, p.z, 16, undefined, this.roads);
    const d = graph.d, c = p.xing?.walking ? p.xing.c : null;
    const t = this.target;
    for (let k = 0; dodgeTarget(p, v, k, t); k++) {
      const dx = t.x - p.x, dz = t.z - p.z;
      const n = this.samples = Math.ceil(Math.hypot(dx, dz) / SAMPLE_STEP);
      for (let i = 0; i < n; i++) {
        const f = (i + 1) / n, x = p.x + dx * f, z = p.z + dz * f;
        this.xs[i] = x; this.zs[i] = z;
        this.zebra[i] = !!c && Math.abs((x - c.x) * c.az - (z - c.z) * c.ax) < 1.25;
      }
      this.blocked = false;
      for (const b of this.rails) {
        if (this.entersBand(b.ax, b.az, b.bx, b.bz, b.r, -1)) { this.blocked = true; break; }
      }
      for (let j = 0; j < edges.length && !this.blocked; j++) {
        const e = edges[j], flags = d.edges.flags[e];
        if (!(flags & (EDGE.CAR_F | EDGE.CAR_B)) || !!(flags & EDGE.BRIDGE) !== p.path.bridge) continue;
        this.edge = e; this.radius = d.ways.w[d.edges.way[e]] / 2 + PED_RADIUS + 0.08;
        graph.forEachSeg(e, this.roadSegment);
      }
      if (this.blocked) continue;
      // Celý úkrok, ne jen cíl; vzorky se překrývají (poloměr postavy).
      let i = 0;
      while (i < n && this.safeHeight(this.xs[i], p.y, this.zs[i]) !== null) i++;
      if (i === n) { this.checkPed = null; return true; }
    }
    this.checkPed = null;
    return false;
  }
}

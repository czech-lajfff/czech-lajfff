// Jeden noční sraz a závod ve scéně (#1144): auta a lidé na parkovišti, domluva, rošt, soupeři v provozu, výsledek.
// Modul se stahuje až u srazu (NightRaces.ts). Soupeř je běžné `Vehicle`, takže ho vidí provoz i hráčovo auto.
import { roadSurface } from '../missions/roadSurface';
import { angleDiff, clamp, mulberry32 } from '../core/util';
import type { Interaction } from '../core/ctx';
import { fmtDist, fmtMoney, t, type TKey } from '../i18n';
import { PeopleGroup, type PlacedPerson } from '../people/PlacePeople';
import { STATE, type PersonState } from '../people/rig';
import { Vehicle } from '../vehicles/Vehicles';
import type { CarBody } from '../vehicles/carSpecs';
import type { Traffic } from '../roads/Traffic';
import type { DrivenCar } from '../roads/trafficMission';
import type { RaceHost } from './NightRaces';
import { openRace, settleRace, TIERS, unlockedTiers, type RaceEnd } from './raceBook';
import { driveRival, newRival, type Persona, type Rival } from './raceDriver';
import { crosses, FLEE_R, fleeRoutes, hitsCar, RUN_SPEED, toSeg, type Escape, type FleeLane, type FleeWorld, type Point } from './raceFlee';
import { gridSlot, layoutMeet, type MeetLayout, type Pose } from './raceLayout';
import { advanceRace, checkpointAt, checkpointCount, lapOf, newRace, placeOf, type RaceState } from './raceLogic';
import type { Meet } from './raceMeet';
import { obstaclesFor, type Body } from './raceObstacles';
import { patrolStarts, type PatrolStart } from './racePatrol';
import { RACE_KINDS, searchRoute, type RaceKind, type RaceRoute } from './raceRoutes';
import { RaceTrack } from './raceTrack';
import { raceTime } from './raceText';
import { hoodMesh, RaceMarker } from './raceView';

/** lidé a auta vznikají za dohledem z ulice a mizí až daleko od hráče (m) */
const BUILD_R = 210, DROP_R = 290;
const RIVAL_R = 240, LEFT_R = 170;
/** jak daleko od hráče smí uprchlík zmizet (m) */
const GONE_R = 40;
/** na jakou vzdálenost běžící uskočí hráči (m), s malou rezervou nad slíbených 0,8 m */
const DODGE = 0.9;
/** kdo si u provozu objednal policejní vůz */
const PATROL = 'nightRaid';
const STEP = 1 / 30, ME = 'me';
const CAST: readonly { persona: Persona; body: CarBody; color: string }[] = [
  { persona: 'steady', body: 'sedan', color: '#23262b' }, { persona: 'risky', body: 'coupe', color: '#b3261e' }, { persona: 'careful', body: 'hatchback', color: '#e8e8e4' },
];
const POSES: Record<Pose, PersonState> = { stand: STATE.STAND, wait: STATE.WAIT, point: STATE.POINT, wave: STATE.WAVE };
const ARROWS = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];

interface Deal { kind: RaceKind; tier: number; route: RaceRoute; track: RaceTrack; field: number; gridHeight: (p: { x: number; z: number }) => number; left: number }
interface Rolling { v: Vehicle; r: Rival; id: string; x: number; z: number }
interface Run {
  deal: Deal; id: string; st: RaceState; car: Vehicle; rolling: Rolling[]; rnd: () => number;
  acc: number; report: number; settled: boolean; free: boolean; pursued: boolean; go: number; signal: Map<number, () => boolean>;
}

interface Fleeing { world: FleeWorld; /** kde byl hráč minulý snímek a jak rychle jde */ me: Point; vx: number; vz: number; t: number; people: PlacedPerson[]; plan: ReturnType<typeof fleeRoutes>; ready: Escape[] }

export class RaceNight {
  private meet: Meet | null = null;
  private layout: MeetLayout | null = null;
  private cars: Vehicle[] = [];
  private hoods: ReturnType<typeof hoodMesh> | null = null;
  private readonly group: PeopleGroup;
  private readonly marker: RaceMarker;
  private routes = new Map<RaceKind, RaceRoute | null>();
  private search: { kind: RaceKind; it: ReturnType<typeof searchRoute> } | null = null;
  private deal: Deal | null = null;
  private waiting: Rolling[] = [];
  private run: Run | null = null;
  /** soupeři po závodě, dokud nejsou z dohledu */
  private leaving: Rolling[] = [];
  private raided = false;
  /** sraz, který policie rozehnala; tu noc se znovu nesejde */
  private scattered: number | null = null;
  /** útěk při razii: čas od jejího začátku, plán (jeden krok za snímek) a kdo má dráhu, ale ještě nevyběhl */
  private fleeing: Fleeing | null = null;
  /** policejní vůz: hledání, odkud vyjede, nalezená místa a vyslaný vůz */
  private patrol: { search: ReturnType<typeof patrolStarts> | null; from: PatrolStart[] | null; car: DrivenCar | null } | null = null;
  private readonly bodies: Body[] = [];
  private readonly owners: ({ car: Traffic['cars'][number] } | { v: Vehicle } | null)[] = [];

  constructor(private readonly host: RaceHost) {
    this.group = new PeopleGroup(host.people, host.dress, (x, z) => host.ctx.collision.feetAt(x, z));
    this.group.seasonal = true;
    this.marker = new RaceMarker(host.ctx.scene);
  }

  get racing(): boolean { return !!this.run && !this.run.settled; }
  get busy(): boolean { return this.racing || !!this.deal; }
  get idle(): boolean { return !this.busy && !this.layout && !this.leaving.length && !this.run; }
  /** jedoucí soupeři a auta srazu: mají rozsvícená světla, aby na lidi v uličce bylo vidět */
  get lit(): readonly Vehicle[] { return [...this.rolling().map((q) => q.v), ...this.cars]; }
  /** stav pro prohlížečový test */
  get debug() { return { meet: this.meet?.site.id ?? null, cars: this.cars.length, people: this.group.size, deal: this.deal, run: this.run, routes: this.routes, layout: this.layout }; }

  private rolling(): Rolling[] { return [...this.waiting, ...(this.run?.rolling ?? []), ...this.leaving]; }

  /** `meet` = sraz, u kterého hráč právě je, nebo null */
  update(dt: number, meet: Meet | null, visible: boolean): void {
    const p = this.host.ctx.player.pos;
    if (this.meet && this.layout) {
      const d = Math.hypot(this.meet.site.x - p.x, this.meet.site.z - p.z);
      if (d > DROP_R || !visible || (meet?.seed !== this.meet.seed && d > LEFT_R)) this.clearMeet();
    }
    if (visible && meet && !this.layout && meet.seed !== this.scattered && meet.seed !== this.meet?.seed && Math.hypot(meet.site.x - p.x, meet.site.z - p.z) < BUILD_R) this.build(meet);
    this.stepSearch();
    this.stepFlee(dt);
    this.stepPatrol();
    this.group.update(dt);
    this.sidestep();
    if (this.deal) this.approach(dt);
    if (this.run) this.race(dt);
    this.leave(dt);
  }

  // ---- sraz ----
  private build(meet: Meet): void {
    const { ctx, vehicles } = this.host, layout = layoutMeet(meet);
    this.meet = meet; this.layout = layout; this.raided = false;
    this.routes.clear();
    const free = layout.cars.filter((c) => !vehicles.vehicles.some((v) => Math.hypot(v.pos.x - c.x, v.pos.z - c.z) < 4.5));
    for (const c of free) this.cars.push(this.spawnCar(c.x, c.z, c.h, c.color, c.body));
    for (const v of this.cars) v.engineOn = true;
    // addVehicle může auto odsunout od překážky, kapota pak musí být u něj
    const stood = free.map((c, i) => ({ ...c, x: this.cars[i].pos.x, z: this.cars[i].pos.z }));
    if (stood.some((c) => c.open)) {
      this.hoods = hoodMesh(stood, (x, z) => ctx.collision.groundAt(x, z).y);
      ctx.scene.add(this.hoods);
    }
    for (const q of [layout.organiser, ...layout.people]) this.group.spawn({ seed: q.seed, x: q.x, z: q.z, heading: q.h, state: POSES[q.pose] });
    this.host.known();
    this.host.law().meetStarted({ id: meet.site.id, x: meet.site.x, z: meet.site.z, people: this.group.size });
  }

  private spawnCar(x: number, z: number, h: number, color: string, body: CarBody, y?: number): Vehicle {
    const v = new Vehicle('car', x, z, h, color, true, body);
    v.queueOnly = true;
    this.host.vehicles.addVehicle(v, y);
    return v;
  }

  private clearMeet(): void {
    if (this.meet) this.host.law().meetEnded(this.meet.site.id);
    for (const v of this.cars) this.host.vehicles.removeVehicle(v);
    this.cars.length = 0;
    this.group.clear(); this.fleeing = null;
    if (this.patrol) { this.host.traffic.releaseOwner(PATROL); this.patrol = null; }
    if (this.hoods) { this.hoods.removeFromParent(); this.hoods.geometry.dispose(); (this.hoods.material as import('three').Material).dispose(); this.hoods = null; }
    this.layout = null; this.meet = null; this.search = null;
  }

  /** přijela policie: lidé se rozběhnou, domluvený závod padá */
  raid(id: string): void {
    if (this.meet?.site.id !== id || !this.layout || this.raided) return;
    this.raided = true; this.scattered = this.meet.seed;
    const people = [...this.group.list];
    const world = this.fleeWorld(), me = this.host.ctx.player.pos;
    this.fleeing = { world, me: { x: me.x, z: me.z }, vx: 0, vz: 0, t: 0, people, ready: [], plan: fleeRoutes(this.meet.site, people.map((p) => ({ x: p.x, z: p.z })), world) };
    const g = this.host.graph();
    this.patrol = { search: g && patrolStarts(g, this.meet.site, this.meet.seed, (x, z) => this.seen(x, z)), from: null, car: null };
    this.host.ctx.hud.notify(t('nightRace.raid'), 'bad', 6000);
    if (this.deal) this.dropDeal('nightRace.called');
  }

  private stepFlee(dt: number): void {
    const f = this.fleeing;
    if (!f) return;
    f.t += dt;
    const me = this.host.ctx.player.pos, vx = (me.x - f.me.x) / Math.max(dt, 1e-3), vz = (me.z - f.me.z) / Math.max(dt, 1e-3), jump = Math.hypot(vx, vz) > 12;
    f.vx = jump ? 0 : vx; f.vz = jump ? 0 : vz; f.me.x = me.x; f.me.z = me.z;
    const e = f.plan.next().value;
    if (e?.route.length) {
      const p = f.people[e.who];
      f.ready = f.ready.filter((q) => q.who !== e.who);
      f.ready.push(e);
      // hráč mu zastoupil cestu a volná bude až za chvíli
      if (e.start > f.t && p.target) { p.target = null; p.arrive = null; this.group.setState(p, STATE.STAND); }
    }
    for (let i = f.ready.length - 1; i >= 0; i--) if (f.ready[i].start <= f.t) {
      const [q] = f.ready.splice(i, 1);
      this.flee(f.people[q.who], q.route, q.start);
    }
  }

  /** hráč vběhl přímo na běžícího: ten po svém kroku uskočí, rovně od hráče, nebo šikmo, když tam má auto, zeď či člověka */
  private sidestep(): void {
    const f = this.fleeing, me = f?.world.me?.();
    if (f && me) for (const p of this.group.list) {
      const dx = p.x - me.ax, dz = p.z - me.az, d = Math.hypot(dx, dz);
      if (p.state !== STATE.RUN || d >= DODGE) continue;
      const h = d > 1e-3 ? Math.atan2(dx, dz) : p.heading;
      for (const turn of [0, 0.5, -0.5, 1, -1, 1.5, -1.5]) {
        const x = me.ax + Math.sin(h + turn) * DODGE, z = me.az + Math.cos(h + turn) * DODGE;
        if (f.world.cars.some((c) => hitsCar(c, p.x, p.z, x, z, 0.2)) || f.world.walls.some((w) => toSeg(w, x, z) < 0.3 || crosses(w, p.x, p.z, x, z))
          || this.group.list.some((q) => q !== p && Math.hypot(q.x - x, q.z - z) < 0.85)) continue;
        p.x = x; p.z = z;
        this.host.people.setTransform(p.id, x, p.y, z, p.shown);
        break;
      }
    }
  }

  /** policejní vůz s majákem a sirénou přijede z ulice; sirénu mu po příjezdu vypne provoz, maják svítí dál */
  private stepPatrol(): void {
    const p = this.patrol, { traffic } = this.host, { x, z } = this.meet?.site ?? { x: 0, z: 0 };
    if (!p || p.car) return;
    if (!p.from) {
      const step = p.search?.next();
      if (step?.done) p.from = step.value;
    } else {
      const from = p.from.shift();
      if (!from) return;
      const car = traffic.dispatch({ owner: PATROL, body: 'police', from, to: { x, z, stop: 'kerb' }, lights: 'siren' });
      // provoz může kvůli uzavírce zvolit velkou objížďku
      if (car && car.left > 900) traffic.dismissCar(car); else p.car = car;
    }
  }

  /** místo je před kamerou a tak blízko, že by hráč viděl vůz vzniknout */
  private seen(x: number, z: number): boolean {
    const { camera } = this.host.ctx, m = camera.matrixWorld.elements, dx = x - m[12], dz = z - m[14], d = Math.hypot(dx, dz);
    return d < 200 && -(dx * m[8] + dz * m[10]) > d * 0.55 * Math.hypot(m[8], m[10]);
  }

  /** běh po bodech dráhy podle plánu: `at` = kdy měl být tam, kde je; na konci člověk zmizí, až když u něj hráč není */
  private flee(p: PlacedPerson, route: readonly Point[], at: number): void {
    const [next, ...rest] = route, now = this.fleeing?.t ?? at;
    if (next) {
      // skutečný příchod se od plánu liší až o snímek; další úsek to dožene, aby zůstaly rozestupy
      const far = Math.hypot(next.x - p.x, next.z - p.z), due = at + far / RUN_SPEED;
      // walkTo by na každém bodě přepnul na chůzi a postava by zaškobrtla
      p.target = { x: next.x, z: next.z, speed: clamp(far / Math.max(0.05, due - now), 3, 5), then: STATE.STAND };
      p.grounded = true;
      this.group.setState(p, STATE.RUN);
      this.host.people.setGait(p.id, p.phase, 1);
      p.arrive = () => { this.flee(p, rest, due); };
      return;
    }
    const me = this.host.ctx.player.pos;
    p.arrive = null;
    if (Math.hypot(p.x - me.x, p.z - me.z) > GONE_R) { this.group.after(p, 0, () => this.group.remove(p)); return; }
    this.group.setState(p, STATE.STAND);
    this.group.after(p, 1, () => this.flee(p, [], 0));
  }

  /** stojící auta, zdi, ulice a voda kolem srazu */
  private fleeWorld(): FleeWorld {
    const { ctx, vehicles } = this.host, { x, z } = this.meet!.site, g = this.host.graph(), lanes: FleeLane[] = [], y = ctx.collision.groundAt(x, z).y;
    // uličkami parkoviště se běhat smí, ulicí a příjezdem, kudy jede policie, ne
    for (const e of g?.edgesNear(x, z, FLEE_R, (k) => (g.allowed(k, true, 'car') || g.allowed(k, false, 'car')) && g.className(k) !== 'service_minor') ?? []) {
      const half = g!.d.ways.w[g!.wayOf(e)] / 2;
      g!.forEachSeg(e, (ax, az, bx, bz) => { lanes.push({ ax, az, bx, bz, half }); });
    }
    return {
      cars: vehicles.vehicles.filter((v) => v.carSpec && Math.abs(v.speed) < 0.5 && Math.hypot(v.pos.x - x, v.pos.z - z) < FLEE_R + 5)
        .map((v) => ({ x: v.pos.x, z: v.pos.z, h: v.heading, length: v.carSpec!.length, width: v.carSpec!.width })),
      walls: ctx.collision.segmentsNear(x, z, FLEE_R).filter((s) => Math.max(s.top, s.topB ?? s.top) > y - 3 && Math.min(s.base, s.endBase ?? s.base) < y + 4),
      lanes, now: () => this.fleeing?.t ?? 0,
      me: () => {
        const f = this.fleeing;
        return f && ctx.player.mode === 'foot' ? { ax: f.me.x, az: f.me.z, bx: f.me.x + f.vx * 0.5, bz: f.me.z + f.vz * 0.5 } : null;
      },
      wet: (px, pz) => ctx.collision.groundAt(px, pz).water,
    };
  }

  /** nejvýš jeden pokus generátoru za snímek */
  private stepSearch(): void {
    const g = this.host.graph(), meet = this.meet;
    if (!g || !meet || !this.layout) return;
    if (!this.search) {
      const kind = RACE_KINDS.find((k) => !this.routes.has(k));
      if (!kind) return;
      const seed = meet.seed ^ (RACE_KINDS.indexOf(kind) * 7717) ^ (this.host.book.starts * 131);
      this.search = { kind, it: searchRoute(g, { kind, x: meet.site.x, z: meet.site.z, seed: seed >>> 0 }) };
    }
    const r = this.search.it.next();
    if (r.done) { this.routes.set(this.search.kind, r.value); this.search = null; }
  }

  // ---- domluva ----
  offer(): Interaction | null {
    if (!this.layout || this.raided || this.busy || !this.host.ctx.canTravel) return null;
    const o = this.layout.organiser, p = this.host.ctx.player.pos, d = Math.hypot(o.x - p.x, o.z - p.z);
    if (d > 2.6) return null;
    return { key: 'KeyE', label: t('nightRace.talk'), dist: d, action: () => this.talk() };
  }

  /** auto, kterým hráč přijel: do 60 m od organizátora */
  private playerCar(): Vehicle | null {
    const o = this.layout!.organiser;
    let best: Vehicle | null = null, bd = 60;
    for (const v of this.host.vehicles.vehicles) {
      if (!v.carSpec || !v.wasDriven || v.queueOnly || v.maintenance) continue;
      const d = Math.hypot(v.pos.x - o.x, v.pos.z - o.z);
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  }

  talk(tier = unlockedTiers(this.host.book.rep) - 1): void {
    const { ctx, book } = this.host, title = t('nightRace.talkTitle');
    if (this.host.banned()) { ctx.hud.dialog(title, `<p>${t('nightRace.talkBan')}</p>`, []); return; }
    if (!this.playerCar()) { ctx.hud.dialog(title, `<p>${t('nightRace.talkCar')}</p>`, []); return; }
    const { stake, rivals } = TIERS[tier], pending = RACE_KINDS.some((k) => !this.routes.has(k));
    const options = RACE_KINDS.flatMap((kind) => {
      const r = this.routes.get(kind);
      if (!r) return [];
      const key: TKey = r.laps > 1 ? 'nightRace.offerLaps' : 'nightRace.offer';
      return [{ label: t(key, { kind: t(`nightRace.kind.${kind}`), distance: fmtDist(r.length), laps: r.laps, rivals, stake: fmtMoney(stake) }), action: () => this.agree(kind, tier) }];
    });
    const other = Array.from({ length: unlockedTiers(book.rep) }, (_, i) => i).filter((i) => i !== tier)
      .map((i) => ({ label: t('nightRace.stakeOther', { stake: fmtMoney(TIERS[i].stake) }), action: () => this.talk(i), secondary: true }));
    const poor = ctx.economy.canSpend(stake) ? '' : `<p>${t('nightRace.poor', { stake: fmtMoney(stake) })}</p>`;
    const note = pending ? `<p>${t('nightRace.searching')}</p>` : !options.length ? `<p>${t('nightRace.noRoute')}</p>` : '';
    ctx.hud.dialog(title, `<p>${t('nightRace.talkHi')}</p>${poor}${note}`, [...(poor ? [] : options), ...other]);
  }

  private agree(kind: RaceKind, tier: number): void {
    const g = this.host.graph(), route = this.routes.get(kind);
    // policie mohla přijet, zatímco byl dialog otevřený
    if (!g || !route || this.busy || this.raided) return;
    const track = new RaceTrack(g, route), field = TIERS[tier].rivals + 1, slot = gridSlot(track, 0, field), at = track.at(slot.s, slot.lat);
    const p = this.host.ctx.player.pos;
    // Rošt leží na první hraně. Značka i všichni soupeři patří na její úroveň.
    const gridHeight = (p: { x: number; z: number }) => roadSurface(this.host.ctx.collision, g, route.steps[0].edge, p).y;
    this.deal = { kind, tier, route, track, field, gridHeight, left: 420 + Math.hypot(at.x - p.x, at.z - p.z) / 6 };
    // příští domluva nabídne jinou trasu
    this.routes.delete(kind);
    this.host.maps.setMissionPoint('nightRace', { x: at.x, z: at.z, keep: true, get label() { return t('nightRace.start'); } });
    this.marker.showSlot(at.x, gridHeight(at), at.z, at.h);
    this.host.ctx.hud.notify(t('nightRace.dealt'), 'good', 7000);
  }

  cancel(): void { if (this.deal) this.dropDeal('nightRace.called'); }

  private dropDeal(why: TKey): void {
    this.deal = null;
    this.leaving.push(...this.waiting.splice(0));
    this.host.maps.setMissionPoint('nightRace', null);
    this.marker.hide();
    this.host.ctx.hud.notify(t(why), 'info', 5000);
  }

  private ground(x: number, z: number, y = 1e9): number { return this.host.ctx.collision.groundAt(x, z, y).y; }

  // ---- rošt ----
  private approach(dt: number): void {
    const d = this.deal!, { ctx, vehicles } = this.host, slot = gridSlot(d.track, 0, d.field), at = d.track.at(slot.s, slot.lat);
    d.left -= dt;
    if (d.left <= 0) { this.dropDeal('nightRace.late'); return; }
    const p = ctx.player.pos, dist = Math.hypot(at.x - p.x, at.z - p.z);
    if (!this.waiting.length && dist < RIVAL_R) {
      const w = this.host.surface();
      for (let i = 1; i < d.field; i++) {
        const c = CAST[(i - 1 + this.host.book.starts) % CAST.length], q = gridSlot(d.track, i, d.field), o = d.track.at(q.s, q.lat);
        const v = this.spawnCar(o.x, o.z, o.h, c.color, c.body, d.gridHeight(o));
        v.wasDriven = v.engineOn = true;
        const r = newRival(d.track, v.carSpec!, c.persona, TIERS[d.tier].skill, q.lat, q.s, w);
        const roll = { v, r, id: `${c.persona}${i}`, x: o.x, z: o.z };
        this.put(roll, d.track);
        this.waiting.push(roll);
      }
    }
    const car = vehicles.current;
    if (!car?.carSpec || car.maintenance || dist > 3.2 || Math.abs(car.speed) > 0.4 || Math.abs(angleDiff(car.heading, at.h)) > 0.45 || this.waiting.length < d.field - 1) return;
    if (this.host.banned()) { this.dropDeal('nightRace.called'); return; }
    // rozdělaná jízda, směna nebo mise má přednost: na startu se čeká, dokud neskončí nebo nevyprší čas na příjezd
    if (this.host.busy()) return;
    const stake = TIERS[d.tier].stake;
    if (!ctx.economy.spend(stake, t('nightRace.stakeLog'))) { this.dropDeal('nightRace.called'); return; }
    this.host.book = openRace(this.host.book, stake);
    ctx.save();
    this.begin(d, car);
  }

  private begin(d: Deal, car: Vehicle): void {
    const rolling = this.waiting.splice(0), seed = (this.host.book.starts * 7919 + (this.meet?.seed ?? 1)) >>> 0;
    const signal = new Map<number, () => boolean>(), traffic = this.host.traffic;
    d.track.signals.forEach((s, i) => {
      const stop = traffic.signalStops.find((q) => q.edge === s.edge && q.forward === s.forward);
      if (stop) signal.set(i, () => traffic.colorOf(stop) === 'red');
    });
    car.controlsLocked = true;
    this.deal = null;
    // soupeři předchozího závodu můžou ještě jet: zastaví a uklidí se, až budou z dohledu
    if (this.run) this.leaving.push(...this.run.rolling);
    this.run = { deal: d, id: `night:${seed}`, st: newRace([ME, ...rolling.map((r) => r.id)]), car, rolling, rnd: mulberry32(seed), acc: 0, report: 0, settled: false, free: false, pursued: false, go: 0, signal };
    this.report('start');
    this.point();
  }

  // ---- závod ----
  private report(kind: 'start' | 'drive' | 'crash' | 'finish' | 'abandon'): void {
    const r = this.run!, v = r.car;
    this.host.law().report({ id: r.id, kind, x: v.pos.x, z: v.pos.z, kmh: Math.abs(v.speed) * 3.6, limit: this.host.limit() ?? 50, organised: true });
  }

  /** právě do hráče narazil soupeř, vinu na tom hráč nemá */
  private rammed = false;

  /** hráčova nehoda za závodu; volá NightRaces z `vehicles.onImpact` */
  playerCrash(v: Vehicle, speed: number): void { if (!this.rammed && this.racing && this.run!.car === v && speed > 6) this.report('crash'); }

  private race(dt: number): void {
    const run = this.run!, tr = run.deal.track, { ctx } = this.host;
    if (!run.settled) {
      const status = this.host.law().status();
      // Únik se počítá jen z honičky, která začala až při závodě.
      if (status === 'clear') run.free = true;
      else if (run.free) run.pursued = true;
      if (status === 'stopped') { this.settle('police'); return; }
    }
    this.collect(run);
    run.acc = Math.min(run.acc + dt, 0.25);
    while (run.acc >= STEP) {
      run.acc -= STEP;
      if (run.st.phase !== 'countdown') this.drive(run, tr);
      for (const e of advanceRace(run.st, tr, STEP, (id) => this.where(run, id))) {
        if (e.type === 'go') { if (run.settled) continue; run.car.controlsLocked = false; run.go = 1.5; ctx.hud.notify(t('nightRace.go'), 'good', 1500); }
        else if (e.id !== ME) {
          const q = run.rolling.find((k) => k.id === e.id);
          if (e.type === 'finish' && q) q.r.state = 'finished';
          if (e.type === 'out' && !run.settled) ctx.hud.notify(t('nightRace.rivalOut'), 'info');
        } else if (!run.settled) {
          if (e.type === 'finish') this.settle('finished');
          else if (e.type === 'out') this.settle('out');
          else this.point();
        }
      }
    }
    for (const q of run.rolling) this.put(q, tr);
    if (!run.settled && run.st.phase === 'running') {
      run.report += dt;
      if (run.report >= 1) { run.report = 0; this.report('drive'); }
    }
    // pro hráče závod skončil a soupeři už jsou z dohledu: nemá smysl je dál počítat a blokovat další domluvu
    if (run.settled) {
      const p = ctx.player.pos;
      if (run.rolling.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > RIVAL_R)) { this.leaving.push(...run.rolling); this.run = null; return; }
    }
    if (run.settled && (run.st.phase === 'over' || run.rolling.every((q) => q.r.state === 'finished' || q.r.state === 'crashed'))) {
      if (run.rolling.every((q) => q.r.v < 0.1)) { this.leaving.push(...run.rolling); this.run = null; }
    }
  }

  private where(run: Run, id: string): { x: number; z: number } | null {
    if (id === ME) return run.settled || this.host.vehicles.current !== run.car ? null : run.car.pos;
    const q = run.rolling.find((k) => k.id === id)!;
    return q.r.state === 'crashed' ? null : { x: q.x, z: q.z };
  }

  /** vše, čemu se soupeři vyhýbají; jednou za snímek */
  private collect(run: Run): void {
    const B = this.bodies, own = this.owners, { ctx, traffic, vehicles } = this.host;
    B.length = own.length = 0;
    for (const c of traffic.cars) { B.push({ x: c.x, z: c.z, h: c.h, v: c.v, length: c.len, width: c.spec.width }); own.push({ car: c }); }
    for (const c of this.host.trams()) { B.push({ x: c.x, z: c.z, h: c.h, v: c.speed, length: c.length, width: 2.5 }); own.push(null); }
    for (const v of vehicles.vehicles) {
      if (!v.carSpec || !(v.wasDriven || v.occupied) || run.rolling.some((q) => q.v === v)) continue;
      B.push({ x: v.pos.x, z: v.pos.z, h: v.heading, v: v.speed, length: v.carSpec.length, width: v.carSpec.width }); own.push({ v });
    }
    for (const p of ctx.peds.list) { B.push({ x: p.x, z: p.z, h: 0, v: 0, length: 0.7, width: 0.7, person: true }); own.push(null); }
  }

  private drive(run: Run, tr: RaceTrack): void {
    const w = this.host.surface(), base = this.bodies.length;
    for (const q of run.rolling) { this.bodies.push({ x: q.x, z: q.z, h: q.v.heading, v: q.r.v, length: q.v.carSpec!.length, width: q.v.carSpec!.width }); this.owners.push({ v: q.v }); }
    run.rolling.forEach((q, i) => {
      const r = q.r, self = this.bodies[base + i], keep = self.x;
      self.x = 1e9; // sám sobě nepřekáží
      const obstacles = obstaclesFor(tr, r.s, q.x, q.z, this.bodies);
      self.x = keep;
      const ev = driveRival(r, tr, { dt: STEP, obstacles, surface: w, redAhead: this.redAhead(run, tr, r.s), rnd: run.rnd });
      const at = tr.at(r.s, r.lat);
      q.x = at.x; q.z = at.z;
      if (ev && r.struck) this.damage(q, at.h);
    });
    this.bodies.length = this.owners.length = base;
  }

  /** plechy obou aut; do hráčova vozu se počítá jen poškození, ne jeho vina */
  private damage(q: Rolling, h: number): void {
    const hit = q.r.struck!, { vehicles } = this.host, v = q.v;
    q.r.struck = null;
    // dráha: podél = (sin h, cos h), vpravo = (−cos h, sin h)
    const nx = Math.sin(h) * hit.along - Math.cos(h) * hit.lat, nz = Math.cos(h) * hit.along + Math.sin(h) * hit.lat, n = Math.hypot(nx, nz) || 1;
    vehicles.damageTrafficCar({ damage: v.damage, spec: v.carSpec!, x: v.pos.x, y: v.pos.y, z: v.pos.z, h: v.heading }, hit.speed, nx / n, nz / n);
    v.model.setDamage?.();
    const other = hit.who === null ? null : this.owners[hit.who];
    if (!other) return;
    if ('car' in other) vehicles.damageTrafficCar(other.car, hit.speed, -nx / n, -nz / n);
    else if (other.v === vehicles.current) {
      this.rammed = true;
      try { vehicles.impact(other.v, hit.speed, 0, -nx / n, -nz / n); } finally { this.rammed = false; }
    }
  }

  private redAhead(run: Run, tr: RaceTrack, s: number): number {
    let best = Infinity;
    const lap = tr.closed ? tr.length : Infinity;
    tr.signals.forEach((q, i) => {
      let d = q.s - (lap === Infinity ? s : s % lap);
      if (d < 0 && lap !== Infinity) d += lap;
      if (d > 0 && d < 80 && d < best && run.signal.get(i)?.()) best = d;
    });
    return best;
  }

  /** zapíše polohu do vozidla; když ho mezitím odstrčil náraz hráče, soupeř pokračuje odtamtud */
  private put(q: Rolling, tr: RaceTrack): void {
    const v = q.v, r = q.r, moved = Math.hypot(v.pos.x - v.home.x, v.pos.z - v.home.z);
    if (moved > 0.03 && r.s < tr.total) {
      const p = tr.project(v.pos.x + q.x - v.home.x, v.pos.z + q.z - v.home.z, r.s, 20);
      if (p.dist < 9) { r.s = p.s; r.lat = p.lat; r.v *= 0.92; }
    }
    const at = tr.at(r.s, r.lat);
    q.x = at.x; q.z = at.z;
    v.pos.set(at.x, this.ground(at.x, at.z, v.pos.y + 1), at.z);
    v.heading = at.h + clamp(-r.latV / Math.max(6, r.v), -0.2, 0.2);
    v.speed = r.v;
    v.braking = r.accel < -1.5;
    v.home.x = at.x; v.home.z = at.z;
  }

  private leave(dt: number): void {
    const p = this.host.ctx.player.pos;
    for (let i = this.leaving.length - 1; i >= 0; i--) {
      const q = this.leaving[i];
      q.v.speed = 0;
      if (Math.hypot(q.v.pos.x - p.x, q.v.pos.z - p.z) < LEFT_R && dt >= 0) continue;
      this.host.vehicles.removeVehicle(q.v);
      this.leaving.splice(i, 1);
    }
  }

  private settle(end: RaceEnd): void {
    const run = this.run!, { ctx, maps } = this.host, d = run.deal, me = run.st.racers.find((r) => r.id === ME)!;
    run.settled = true;
    run.car.controlsLocked = false;
    const place = placeOf(run.st, ME), time = me.done ?? 0;
    this.report(end === 'finished' ? 'finish' : 'abandon');
    const r = settleRace(this.host.book, { kind: d.kind, routeId: d.route.id, tier: d.tier, end, place, field: d.field, time, escaped: end === 'finished' && run.pursued && this.host.law().status() === 'clear' });
    this.host.book = r.book;
    if (r.prize) ctx.economy.earn(r.prize, t('nightRace.prizeLog'));
    const shown = raceTime(time);
    const text = end === 'police' ? t('nightRace.policeMsg') : end === 'out' ? t('nightRace.outMsg') : place === 1 ? t('nightRace.won', { time: shown }) : t('nightRace.lost', { place, field: d.field, time: shown });
    ctx.hud.notify(text + (r.record && end === 'finished' ? ` ${t('nightRace.record')}` : ''), r.prize ? 'good' : 'bad', 8000);
    maps.setMissionPoint('nightRace', null);
    this.marker.hide();
    ctx.save();
  }

  /** cíl na mapě a světlice u dalšího bodu */
  private point(): void {
    const run = this.run!, tr = run.deal.track, me = run.st.racers.find((r) => r.id === ME)!, cp = checkpointAt(tr, me.next), last = me.next === checkpointCount(tr) - 1;
    this.host.maps.setMissionPoint('nightRace', { x: cp.x, z: cp.z, keep: true, get label() { return t(last ? 'nightRace.finish' : 'nightRace.next'); } });
    const i = tr.index(cp.s);
    // výška se hledá po trati od hráče, jinak by značka pod mostem stála na mostovce
    let y = run.car.pos.y;
    for (let s = me.s; s < cp.s; s += 4) { const q = tr.at(s); y = this.ground(q.x, q.z, y + 1.5); }
    this.marker.showGate(cp.x, this.ground(cp.x, cp.z, y + 1.5), cp.z, tr.at(cp.s).h, tr.right[i] + 1.4, last);
  }

  // ---- HUD ----
  panel(): string | null {
    const p = this.host.ctx.player.pos;
    if (this.deal) {
      const d = this.deal, q = gridSlot(d.track, 0, d.field), at = d.track.at(q.s, q.lat), dist = Math.hypot(at.x - p.x, at.z - p.z);
      return dist < 12 ? t(this.host.busy() ? 'nightRace.busyHere' : 'nightRace.stopHere') : t('nightRace.toStart', { distance: fmtDist(dist), time: raceTime(d.left, false) });
    }
    const run = this.run;
    if (!run || run.settled) return null;
    if (run.st.phase === 'countdown') return t('nightRace.countdown', { n: Math.max(1, Math.ceil(-run.st.t)) });
    const tr = run.deal.track, me = run.st.racers.find((r) => r.id === ME)!, cp = checkpointAt(tr, me.next);
    const dx = cp.x - p.x, dz = cp.z - p.z, turn = -angleDiff(run.car.heading, Math.atan2(dx, dz));
    const arrow = ARROWS[((Math.round(turn / (Math.PI / 4)) % 8) + 8) % 8];
    const line = t('nightRace.hud', { place: placeOf(run.st, ME), field: run.deal.field, time: raceTime(run.st.t, false), arrow, distance: fmtDist(Math.hypot(dx, dz)) });
    return line + (tr.laps > 1 ? `\n${t('nightRace.hudLap', { lap: lapOf(tr, me), laps: tr.laps })}` : '') + (me.off > 3 ? `\n${t('nightRace.off')}` : '');
  }

  dispose(): void {
    if (this.run) this.run.car.controlsLocked = false;
    for (const q of this.rolling()) this.host.vehicles.removeVehicle(q.v);
    this.run = null; this.deal = null; this.waiting.length = this.leaving.length = 0;
    this.host.maps.setMissionPoint('nightRace', null);
    this.clearMeet();
    this.marker.dispose();
  }
}

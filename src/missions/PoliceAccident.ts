import type { InstancedMesh } from 'three';
import { footSegs } from '../city/StreetFurniture';
import type { GameCtx } from '../core/ctx';
import { fmtDist, t, type TKey } from '../i18n';
import { newYearZone } from '../attractions/newYearZone';
import { generatePerson } from '../people/generator';
import { STATE } from '../people/rig';
import type { Pedestrians } from '../city/Pedestrians';
import type { PeopleRenderer } from '../people/PeopleRenderer';
import type { Traffic } from '../roads/Traffic';
import type { RoadGraph } from '../roads/RoadGraph';
import type { Maps } from '../ui/Maps';
import { recordCarImpact } from '../vehicles/carDamage';
import { Vehicle, type VehicleManager } from '../vehicles/Vehicles';
import { accidentCase, accidentLayout, accidentStars, toWorld, type AccidentCase, type AccidentLayout, type AccidentStep } from './accidentLogic';
import { disposeCones, makeCones, placeCones } from './cones';
import { pickIncident, type IncidentSite } from './incidentSites';
import type { Point } from './MissionRunner';
import type { DispatchRadio } from './radio';
import type { OrderPanel } from './RoadMissions';

const OWNER = 'police-accident';
const RANGE = { min: 300, max: 1800 };
const SITE_TRIES = 6;
/** Odkud se scéna staví (načtená zem i zástavba) a kdy se opuštěné vozy uklidí (m). */
const BUILD = 160, AWAY = 110;
const REACH = 1.9;
/** Jak dlouho se čeká, než vůz najde mezeru v provozu (s). */
const LEAVE_WAIT = 25;

interface Accident {
  site: IncidentSite & { heading: number };
  kind: AccidentCase;
  layout: AccidentLayout;
  seed: number;
  step: AccidentStep;
  built: boolean;
  cars: Vehicle[];
  drivers: number[];
  cones: number;
  heard: Set<number>;
  photos: number;
  mistakes: number;
  covered: boolean;
  wait: number;
  open: (() => void) | null;
}

/** Hlídka zajistí lehkou nehodu: kužely, řidiči, dokumentace, uvolnění silnice. Nikdo není zraněný. */
export class PoliceAccident {
  private job: Accident | null = null;
  private left: Vehicle[] = [];
  private cones: InstancedMesh | null = null;
  private sequence = 0;
  private crouch = 0;

  constructor(private readonly ctx: GameCtx, private readonly traffic: Traffic, private readonly peds: Pedestrians, private readonly people: PeopleRenderer,
    private readonly maps: Maps, private readonly fleet: VehicleManager, private readonly graph: () => RoadGraph | null, private readonly radio: DispatchRadio,
    private readonly patrol: () => Vehicle | null, private readonly done: (stars: number) => string) {}

  get busy(): boolean { return !!this.job; }
  /** Stav pro testy. */
  get state(): Accident | null { return this.job; }
  seedNext(seed: number): void { this.sequence = seed - 1; }

  dispatch(): boolean {
    const g = this.graph();
    if (!g || this.job) return false;
    this.removeLeft();
    let site: IncidentSite | null = null, seed = 0;
    for (let i = 0; i < SITE_TRIES && !site; i++) {
      const s = pickIncident(g, this.ctx.cityPos, seed = ++this.sequence, RANGE, q => newYearZone(this.ctx.time, q));
      if (s && s.width >= 5.5) site = s;
    }
    if (!site) return false;
    // Vozy stojí v pravém pruhu směru, kterým se tu smí jet.
    const forward = g.allowed(site.edge, true, 'car'), both = forward && g.allowed(site.edge, false, 'car');
    const heading = site.heading + (forward ? 0 : Math.PI);
    const job: Accident = this.job = { site: { ...site, heading }, kind: accidentCase(seed), layout: accidentLayout(both ? site.width / 4 : 0, site.width / 2), seed,
      step: 'drive', built: false, cars: [], drivers: [], cones: 0, heard: new Set(), photos: 0, mistakes: 0, covered: false, wait: 0, open: null };
    const zone = toWorld(job.layout.zone, job.site);
    this.traffic.addIncident({ owner: OWNER, x: zone.x, z: zone.z, heading, length: job.layout.zone.length, width: job.layout.zone.width, blocks: 'lane' });
    this.guide(site, 'police.accident.marker');
    this.radio.send(() => t('police.accident.dispatch', { street: job.site.street }));
    return true;
  }

  private guide(at: Point, key: TKey): void {
    this.maps.setMissionPoint(OWNER, { x: at.x, z: at.z, keep: true, get label() { return t(key); } });
  }

  private world(p: Point): Point { return toWorld(p, this.job!.site); }

  private build(a: Accident): void {
    a.built = true;
    const { ctx } = this, h = a.site.heading, rand = a.seed * 7919;
    const bodies = ['sedan', 'hatchback'] as const, colors = ['#5d7f95', '#a8433a'];
    a.cars = a.layout.cars.map((p, i) => {
      const w = this.world(p), v = new Vehicle('car', w.x, w.z, h, colors[i], true, bodies[i]);
      v.queueOnly = true;
      // Lehký náraz: předek zadního a zadek předního vozu.
      const way = i ? 1 : -1;
      recordCarImpact(v.damage, v.carSpec!, 7, way * Math.sin(h), way * Math.cos(h), h);
      v.damage.hazards = true;
      v.model.setDamage?.();
      this.fleet.addVehicle(v, ctx.collision.streetAt(w.x, w.z).y);
      return v;
    });
    const y = ctx.collision.streetAt(a.site.x, a.site.z).y;
    this.block(a.cars);
    const dress = this.peds.dress ?? { temp: 15 };
    a.drivers = a.layout.drivers.map((p, i) => {
      const w = this.world(p), s = ctx.collision.resolve(w.x, w.z, 0.4, y, 1.8), car = a.cars[i].pos;
      return this.people.add(generatePerson(rand + i, dress, 'adult'), s.x, ctx.collision.streetAt(s.x, s.z).y, s.z, Math.atan2(car.x - s.x, car.z - s.z), STATE.WAIT);
    });
    a.open = this.peds.watchScene({ x: a.site.x, y, z: a.site.z, radius: 4 });
    this.cones = makeCones(a.layout.cones.length, 'accident-cones');
    ctx.scene.add(this.cones);
  }

  private showCones(n: number): void {
    placeCones(this.cones!, this.job!.layout.cones.slice(0, n).map(p => this.world(p)), (x, z) => this.ctx.collision.streetAt(x, z).y);
  }

  /** Vozy, které nenašly místo v provozu, zmizí až z dohledu; do té doby je auta objíždějí a chodci obcházejí, i po konci služby. */
  sweep(): void {
    const { ctx } = this, p = ctx.cityPos;
    if (this.left.length && ctx.outdoors && this.left.every(v => Math.hypot(p.x - v.pos.x, p.z - v.pos.z) > AWAY)) this.removeLeft();
  }

  private block(cars: readonly Vehicle[]): void {
    const { collision } = this.ctx;
    collision.removeTile(OWNER);
    if (cars.length) collision.addSegs(OWNER, cars.flatMap(v => {
      const y = collision.streetAt(v.pos.x, v.pos.z).y;
      return footSegs(v.pos.x, v.pos.z, v.heading, v.carSpec!.width / 2, v.carSpec!.length / 2, y - 0.6, y + 1.6);
    }));
  }

  update(dt: number): void {
    this.crouch = Math.max(0, this.crouch - dt);
    const a = this.job, { ctx } = this;
    if (!a) { this.sweep(); return; }
    if (!ctx.outdoors) return;
    const p = ctx.cityPos, d = Math.hypot(p.x - a.site.x, p.z - a.site.z);
    if (!a.built && d < BUILD && ctx.world.travelReady(a.site.x, a.site.z, 40)) {
      ctx.world.prepareSite?.(a.site.x, a.site.z);
      this.build(a);
    }
    ctx.player.workPose = this.crouch > 0 && ctx.canTravel ? 'kneel' : null;
    if (!a.built) return;
    if (a.step === 'drive') {
      if (d < 30 && ctx.canTravel) this.enter(a, 'cones');
      return;
    }
    if (a.step === 'leave') { this.drivers(a, dt); return; }
    if (!ctx.canTravel || ctx.input.uiOpen) return;
    const offer = (at: Point, reach: number, key: TKey, action: () => void) => {
      const dist = Math.hypot(p.x - at.x, p.z - at.z);
      if (dist < reach) ctx.offerInteraction({ key: 'KeyE', dist, priority: true, label: t(key), action });
    };
    if (a.step === 'cones') offer(this.world(a.layout.cones[a.cones]), REACH, 'police.accident.cone', () => {
      this.showCones(++a.cones);
      this.crouch = 0.9;
      if (a.cones === a.layout.cones.length) this.enter(a, 'drivers'); else this.enter(a, 'cones');
    });
    else if (a.step === 'drivers') {
      a.layout.drivers.forEach((q, i) => offer(this.world(q), 2.4, 'police.speak', () => this.speak(a, i)));
    } else if (a.step === 'photos') offer(this.world(a.layout.photos[a.photos]), REACH, 'police.accident.photo', () => {
      a.photos++;
      if (a.photos === a.layout.photos.length) { ctx.hud.notify(t('police.accident.documented'), 'good', 5000); this.enter(a, 'leave'); } else this.enter(a, 'photos');
    });
    else if (a.step === 'collect') offer(this.world(a.layout.cones[a.cones - 1]), REACH, 'police.accident.collect', () => {
      this.showCones(--a.cones);
      this.crouch = 0.9;
      if (a.cones) this.enter(a, 'collect'); else this.finish(a);
    });
  }

  private enter(a: Accident, step: AccidentStep): void {
    if (step === 'cones' && a.step === 'drive') {
      // Hlídkový vůz se zapnutými majáky kryje místo zezadu.
      const v = this.patrol();
      a.covered = !!v?.beacons && Math.hypot(v.pos.x - a.site.x, v.pos.z - a.site.z) < 60;
      this.ctx.hud.notify(t(a.covered ? 'police.accident.secure' : 'police.accident.noBeacons'), 'info', 6500);
    }
    a.step = step;
    const at = step === 'cones' ? a.layout.cones[a.cones] : step === 'drivers' ? a.layout.drivers[a.heard.has(0) ? 1 : 0]
      : step === 'photos' ? a.layout.photos[a.photos] : step === 'collect' ? a.layout.cones[a.cones - 1] : null;
    if (at) this.guide(this.world(at), `police.accident.step.${step}` as TKey);
    else this.guide(a.site, `police.accident.step.${step}` as TKey);
  }

  /** Doklady, dechová zkouška a výpověď jednoho řidiče; po obou následuje rozhodnutí. */
  private speak(a: Accident, i: number): void {
    const who = i ? 'rear' : 'front', drunk = a.kind.id === 'alcohol' && who === 'rear';
    const html = `<p>${t(`police.accident.${a.kind.id}.${who}` as TKey)}</p><p>${t('police.valid')} ${t(drunk ? 'police.find.alcohol' : 'police.negative')}</p>`;
    this.ctx.hud.dialog(t(`police.accident.driver.${who}` as TKey), html, [{ label: t('police.accident.noted'), action: () => {
      if (this.job !== a || a.step !== 'drivers') return;
      a.heard.add(i);
      if (a.heard.size === 2) this.fault(a); else this.enter(a, 'drivers');
    } }]);
  }

  private fault(a: Accident): void {
    const choose = (who: 'front' | 'rear') => () => {
      if (this.job !== a) return;
      if (who !== a.kind.fault) { a.mistakes++; this.ctx.hud.notify(t(`police.accident.${a.kind.id}.why` as TKey), 'info', 7000); }
      this.measure(a);
    };
    this.ctx.hud.dialog(t('police.accident.title'), `<p>${t('police.accident.fault')}</p>`,
      [{ label: t('police.accident.driver.front'), action: choose('front') }, { label: t('police.accident.driver.rear'), action: choose('rear') }]);
  }

  private measure(a: Accident): void {
    const choose = (m: AccidentCase['measure']) => () => {
      if (this.job !== a || a.step !== 'drivers') return;
      if (m !== a.kind.measure) { a.mistakes++; this.ctx.hud.notify(t(a.kind.measure === 'report' ? 'police.notOnSpot' : 'police.tooMuch'), 'info', 7000); }
      this.enter(a, 'photos');
    };
    this.ctx.hud.dialog(t('police.accident.title'), `<p>${t('police.accident.measure')}</p>`,
      [{ label: t('police.fine'), action: choose('fine') }, { label: t('police.report'), action: choose('report') }]);
  }

  /** Řidiči nastoupí a vozy se po jednom zařadí do provozu; kdo pil, toho vůz odveze kolega z hlídky. */
  private drivers(a: Accident, dt: number): void {
    for (const id of a.drivers) this.people.remove(id);
    a.drivers = [];
    a.wait += dt;
    const v = a.cars[0];
    if (v && a.wait > 2) {
      const moved = this.driveOff(a, v);
      if (moved || a.wait > LEAVE_WAIT) {
        a.cars.shift();
        a.wait = 0;
        if (moved) this.fleet.removeVehicle(v); else this.left.push(v);
        this.block([...a.cars, ...this.left]);
      }
    }
    if (a.cars.length) return;
    this.enter(a, 'collect');
    this.ctx.hud.notify(t('police.accident.leaving'), 'info', 5500);
  }

  private driveOff(a: Accident, v: Vehicle): boolean {
    const g = this.graph(), h = a.site.heading, body = v.carSpec!.body;
    if (!g) return false;
    for (const ahead of [120, 220, 60]) {
      const to = { x: v.pos.x + ahead * Math.sin(h), z: v.pos.z + ahead * Math.cos(h) };
      const d = this.traffic.dispatch({ owner: OWNER, body, from: { x: v.pos.x, z: v.pos.z }, to });
      if (!d) continue;
      if (Math.cos(d.car.h - h) < 0.7 || Math.hypot(d.car.x - v.pos.x, d.car.z - v.pos.z) > 6) { this.traffic.dismissCar(d); continue; }
      d.car.color.set(v.paint);
      Object.assign(d.car.damage, v.damage, { hazards: false });
      this.traffic.releaseCar(d);
      return true;
    }
    return false;
  }

  private finish(a: Accident): void {
    this.clear();
    const result = this.done(accidentStars(a.mistakes, a.covered));
    this.ctx.hud.notify(t('police.accident.done') + result, 'good', 6000);
  }

  /** Uklidí značení i svědky; zbylé vozy a jejich překážku v provozu odklidí až `sweep`. */
  clear(): void {
    const a = this.job;
    if (!a) return;
    this.job = null;
    this.crouch = 0;
    this.ctx.player.workPose = null;
    this.maps.setMissionPoint(OWNER, null);
    a.open?.();
    for (const id of a.drivers) this.people.remove(id);
    this.left.push(...a.cars);
    if (!this.left.length) this.removeLeft();
    if (this.cones) {
      disposeCones(this.cones);
      this.cones = null;
    }
  }

  private removeLeft(): void {
    this.traffic.releaseOwner(OWNER);
    this.ctx.collision.removeTile(OWNER);
    for (const v of this.left) this.fleet.removeVehicle(v);
    this.left = [];
  }

  panel(): OrderPanel | null {
    const a = this.job;
    if (!a) return null;
    const p = this.ctx.cityPos, step = t(`police.accident.step.${a.step}` as TKey);
    const count = a.step === 'cones' ? `${a.cones}/${a.layout.cones.length}` : a.step === 'drivers' ? `${a.heard.size}/2`
      : a.step === 'photos' ? `${a.photos}/${a.layout.photos.length}` : null;
    return { title: t('police.accident.title'), hold: null, holdKey: '', step: count ? `${step} · ${count}` : step,
      details: `${a.site.street} · ${fmtDist(Math.hypot(a.site.x - p.x, a.site.z - p.z))}` };
  }
}

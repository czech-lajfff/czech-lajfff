import { roadSurface } from '../missions/roadSurface';
import type * as THREE from 'three';
import { newYearZone } from '../attractions/newYearZone';
import type { GameCtx } from '../core/ctx';
import type { RoadGraph, EdgePos } from '../roads/RoadGraph';
import { Vehicle, type VehicleManager } from '../vehicles/Vehicles';
import sitesByDistrict from './wasteSites.json';
import { HOLESOVICE_WASTE_ACCESS, HOLESOVICE_WASTE_DEPOT } from './holesoviceWaste';
import { towardRoad, wasteAccessPoints } from './wasteAccess';
import { formatKc, distance2D } from '../core/util';
import type { Waypoint } from './Activities';
import type { Maps } from '../ui/Maps';
import { holdKeyLabel, type OrderPanel, type RoadMissions, type ServiceJob } from '../missions/RoadMissions';
import type { Point } from '../missions/MissionRunner';
import { fmtDist, fmtNum, t } from '../i18n';
import { collectionBin, binLift, binSpot, disposeCollectionBin, HopperModel, PANEL_Z } from './wasteModels';
import { HOPPER_OVERHANG, hungBin, LIFT_Z, WasteLoad, wasteLoad } from './wasteLoad';
import { binEmptied, binLiftPose, BIN_TIP_SECONDS, collectionKind, wasteRoute, HOURLY_RATE, SHIFT_SECONDS, hourlyPay, reviewWasteShift, tramBlockedByWasteTruck, type BinLiftMotion, type WasteStop, type WasteTramBody } from './wasteLogic';
import { wageLine } from './wage';
import { beside, pushesBin, WasteCrew, WasteMate } from './wasteCrew';
import type { DressWeather } from '../people/generator';
import type { Rating } from '../missions/MissionRunner';

class CollectionTruck extends Vehicle {
  override get label() {
    return t('waste.truck');
  }
}
const PHASES = ['drive', 'pickup', 'roll', 'tip', 'return'] as const;
/** nádoba před tělem: její madlo je 0,35 m za středem ve výšce 0,9 m */
const BIN_AHEAD = 0.8;
const BIN_GRIP = { leftHand: [0.22, 0.92, 0.45], rightHand: [-0.22, 0.92, 0.45] } as const;
type Phase = typeof PHASES[number];
interface Shift {
  truck: Vehicle;
  /** závozníci, když hráč jen řídí */
  crew: WasteCrew | null;
  /** kolega u ovládání, když nádoby obsluhuje hráč */
  mate: WasteMate | null;
  /** kruh na zemi u místa nádoby */
  spot: ReturnType<typeof binSpot>;
  lift: ReturnType<typeof binLift>;
  /** násypka s lisem za karoserií a odpad v ní */
  hopper: HopperModel;
  load: WasteLoad;
  /** nádoba právě obsluhovaného stanoviště */
  bin: ReturnType<typeof collectionBin>;
  /** nádoby celé trasy; stojí na místě před svozem i po něm */
  bins: ReturnType<typeof collectionBin>[];
  route: WasteStop<EdgePos>[];
  index: number;
  phase: Phase;
  tipMotion: BinLiftMotion | null;
  dumpPlayed: boolean;
  hopperStale?: boolean;
  elapsed: number;
  real: boolean;
  emptied: number;
  tramBlockedSeconds: number;
  tramCheckIn: number;
  tramBlockedNow: boolean;
  reversingScratches: number;
  reverseScrapeEpisode: boolean;
  /** poslední nádoba je vrácená, posádka nastupuje */
  last?: boolean;
}

export class WasteJob implements ServiceJob {
  readonly kind = 'waste';
  get active(): boolean { return !!this.shift; }
  get title(): string { return t('waste.title'); }
  /** krok uložení: fáze jednoho stanoviště */
  get step(): number { return this.shift ? PHASES.indexOf(this.shift.phase) : 0; }
  readonly id = 'waste';
  readonly icon = '♻️';
  get label() {
    return t('waste.title');
  }
  shift: Shift | null = null;
  onCompleted?: () => void;
  /** loader = hráč řídí i obsluhuje nádoby, driver = nádoby obsluhuje posádka */
  role: 'loader' | 'driver' = 'loader';
  district: keyof typeof sitesByDistrict = 'oldTown';
  private waypoint: Waypoint | null = null;
  constructor(
    private ctx: GameCtx,
    private vehicles: VehicleManager,
    private graph: () => RoadGraph | null,
    private maps: Pick<Maps, 'setMissionPoint'>,
    private jobs: Pick<RoadMissions, 'refuseSecond'>,
    private trams: () => readonly WasteTramBody[],
    private record: (rating: Rating) => void,
    private dress: () => DressWeather,
  ) {
    vehicles.onImpact.push((vehicle) => {
      const shift = this.shift;
      if (!shift || vehicle !== shift.truck || shift.truck.speed >= -0.5 || shift.reverseScrapeEpisode) return;
      shift.reverseScrapeEpisode = true;
      shift.reversingScratches++;
    });
  }

  private get nearVerifiedDepot(): boolean {
    return distance2D(this.ctx.player.pos, HOLESOVICE_WASTE_DEPOT) <= 75;
  }

  open(): [string, string] {
    const s = this.shift;
    const button = (action: 'short' | 'real' | 'end') =>
      `<button data-a="ap:waste:${action}">${t(`waste.${action}`, { rate: formatKc(HOURLY_RATE) })}</button>`;
    if (s) {
      const progress = t('waste.stop', { n: s.index + 1, total: s.route.length });
      const wage = s.real ? t('waste.wage', { min: fmtNum(Math.floor(s.elapsed / 60)), pay: formatKc(s.index ? hourlyPay(s.elapsed) : 0) }) : '';
      return [this.label, `<p>${progress} · ${t(`waste.${s.phase}`)}</p><p>${wage}</p>${button('end')}`];
    }
    const areas = (Object.keys(sitesByDistrict) as (keyof typeof sitesByDistrict)[]).map(k => {
      const active = this.district === k;
      return `<button aria-pressed="${active}" data-a="ap:waste:area:${k}">${active ? '✓ ' : ''}${t(`waste.${k}`)}</button>`;
    }).join(' ');
    const today = t('waste.today', { kind: t(`waste.${collectionKind(this.ctx.time.day)}`) });
    const verified = this.district === 'holesovice'
      ? `<p><button data-a="ap:waste:verified">${t('waste.verified')}</button></p>`
      : '';
    const roles = (['loader', 'driver'] as const).map(r =>
      `<button aria-pressed="${this.role === r}" data-a="ap:waste:role:${r}">${this.role === r ? '✓ ' : ''}${t(`waste.role.${r}`)}</button>`).join(' ');
    return [this.label, `<p>${t(this.role === 'driver' ? 'waste.introDriver' : 'waste.intro')}</p><p>${roles}</p>${areas}<p>${today} ${t('waste.calendar')}</p>${button('short')}${button('real')}${verified}`];
  }

  panel(): OrderPanel | null {
    const s = this.shift, at = this.waypoint;
    if (!s || !at) return null;
    const p = this.ctx.cityPos, tipping = s.phase === 'tip' && s.tipMotion?.phase === 'cycle';
    return { title: this.title, hold: tipping ? Math.floor(100 * s.tipMotion!.elapsed / BIN_TIP_SECONDS) : null, holdKey: holdKeyLabel(this.ctx.input),
      step: t('mission.step', { step: s.index + 1, total: s.route.length, place: t(s.crew ? this.crewText(s) : s.phase === 'drive' ? 'waste.stopName' : `waste.${s.phase}`) }),
      details: `${fmtDist(distance2D(p, at))} · ${t(`waste.${collectionKind(this.ctx.time.day)}`)}` };
  }

  act(action: string) {
    if (!this.shift && (action === 'ap:waste:role:loader' || action === 'ap:waste:role:driver')) {
      this.role = action === 'ap:waste:role:driver' ? 'driver' : 'loader';
      return this.open();
    }
    const area = action.slice('ap:waste:area:'.length);
    if (
      !this.shift &&
      action.startsWith('ap:waste:area:') &&
      Object.prototype.hasOwnProperty.call(sitesByDistrict, area)
    ) {
      this.district = area as keyof typeof sitesByDistrict;
      return this.open();
    }
    if (['ap:waste:verified', 'ap:waste:short', 'ap:waste:real'].includes(action) && !this.shift && this.jobs.refuseSecond(this)) return this.open();
    if (action === 'ap:waste:verified') {
      if (!this.shift && !this.start(false, true)) this.ctx.hud.notify(t(this.nearVerifiedDepot ? 'waste.unavailable' : 'waste.verifiedStart'), 'bad');
      return this.open();
    }
    if (!['ap:waste:end', 'ap:waste:short', 'ap:waste:real'].includes(action)) return;
    if (action === 'ap:waste:end') {
      if (this.shift && this.vehicles.current === this.shift.truck) this.ctx.hud.notify(t('waste.exit'));
      else this.finish();
    } else if (!this.shift && !this.start(action === 'ap:waste:real'))
      this.ctx.hud.notify(t('waste.unavailable'), 'bad');
    return this.open();
  }
  start(real: boolean, verified = false) {
    const g = this.graph(),
      p = this.ctx.player.pos;
    if (this.shift || !this.ctx.canTravel || !g || newYearZone(this.ctx.time, p, 280)) return false;
    const holesovice = this.district === 'holesovice';
    if (verified && (!holesovice || !this.nearVerifiedDepot)) return false;
    const snap = ({ x, z }: Point, way?: number) => g.nearest(
      x, z, 'car', way === undefined ? 32 : 2,
      way === undefined ? undefined : (e) => g.d.ways.id[g.d.edges.way[e]] === way,
    );
    const depot = verified
      ? snap(HOLESOVICE_WASTE_DEPOT, HOLESOVICE_WASTE_DEPOT.way)
      : g.nearest(p.x, p.z, 'car', 100);
    if (!depot || newYearZone(this.ctx.time, depot, 280)) return false;
    const points = wasteAccessPoints(sitesByDistrict[this.district], holesovice ? HOLESOVICE_WASTE_ACCESS : []);
    const sites: WasteStop<EdgePos>[] = [];
    for (const { id, foot, drive: approach, way } of points) {
      if (verified && (way === undefined || !g.nearest(foot.x, foot.z, 'foot', 8))) continue;
      const drive = snap(approach, way);
      if (drive && !newYearZone(this.ctx.time, drive, 280)) sites.push({ id, ...(way === undefined ? towardRoad(foot, approach, drive) : foot), drive });
    }
    const route = wasteRoute(depot, sites, real ? sites.length : 3, (a, b) => g.route(a, b, 'car')?.length ?? Infinity);
    if (!route.length || (verified && route.length !== 3)) return false;
    const at = g.pointAt(depot.edge, depot.s);
    const truck = new CollectionTruck('van', at.x, at.z, at.h, '#dc842f', true, 'wasteTruck');
    const tail = -truck.carSpec!.length / 2;
    const lift = binLift(tail + LIFT_Z), hopper = new HopperModel(tail);
    truck.model.root.add(lift, hopper.root);
    truck.paid = true;
    Object.assign(truck.spec, { maxSpeed: 17, reverse: 3 });
    this.vehicles.addVehicle(truck, roadSurface(this.ctx.collision, g, depot.edge, at).y);
    const kind = collectionKind(this.ctx.time.day);
    const bins = route.map(stop => {
      const bin = collectionBin(kind);
      bin.visible = false; // výšku i viditelnost určí až update, kdy je okolí stanoviště načtené
      bin.position.set(stop.x, 0, stop.z);
      this.ctx.scene.add(bin);
      return bin;
    });
    const seed = Math.round(at.x * 7 + at.z * 13) >>> 0;
    const ground = (x: number, z: number) => this.ctx.collision.feetAt(x, z, truck.pos.y);
    const free = (x: number, z: number) => this.ctx.collision.resolve(x, z, 0.28, this.ctx.collision.groundAt(x, z, truck.pos.y).y, 1.8);
    const crew = this.role === 'driver' ? new WasteCrew(this.ctx.scene, this.dress(), seed, ground, free) : null;
    const mate = crew ? null : new WasteMate(this.ctx.scene, this.dress(), seed, ground, free), spot = binSpot();
    this.ctx.scene.add(spot);
    this.shift = { truck, crew, mate, spot, bin: bins[0], bins, lift, hopper, load: new WasteLoad([], tail), route, index: 0, phase: 'drive', tipMotion: null, dumpPlayed: false, elapsed: 0, real,
      emptied: 0, tramBlockedSeconds: 0, tramCheckIn: 0, tramBlockedNow: false, reversingScratches: 0, reverseScrapeEpisode: false };
    this.guide(truck.pos, 'truck');
    this.placeBin();
    this.ctx.hud.notify(t(crew ? 'waste.driveCrew' : 'waste.drive'));
    return true;
  }
  private guide(at: Point, key: 'truck' | 'roll' | 'return' | 'stopName' | 'pickup') {
    this.waypoint = {
      x: at.x,
      z: at.z,
      keep: true,
      // Pěšky u vozu vede kruh na zemi; trasa po silnici by na pár metrech jen mátla.
      near: key === 'truck' || key === 'stopName' ? undefined : 25,
      get label() {
        return t(`waste.${key}`);
      },
    };
    this.maps.setMissionPoint(this.id, this.waypoint);
  }
  private stopHeight(at: WasteStop<EdgePos>) {
    const graph = this.graph();
    return graph ? roadSurface(this.ctx.collision, graph, at.drive.edge, at).y : this.ctx.collision.streetAt(at.x, at.z).y;
  }
  private placeBin() {
    const s = this.shift!,
      at = s.route[s.index];
    s.bin = s.bins[s.index];
    s.tipMotion = null;
    s.dumpPlayed = false;
    s.bin.position.set(at.x, this.ctx.collision.feetAt(at.x, at.z, this.stopHeight(at)), at.z);
    s.bin.rotation.set(0, 0, 0);
    s.bin.lid.rotation.x = 0;
    s.lift.rotation.x = 0;
    s.load.release();
  }
  /** Osa vyklápěče na hraně násypky ve světě. */
  private rearOf(v: Vehicle) {
    const z = -v.carSpec!.length / 2 + LIFT_Z;
    return { x: v.pos.x + z * Math.sin(v.heading), z: v.pos.z + z * Math.cos(v.heading) };
  }
  /** Nádoba je zavěšená a čeká na zdvih. */
  private hookBin(s: Shift) {
    s.phase = 'tip';
    s.tipMotion = { phase: 'cycle', elapsed: 0 };
    s.load.hang(() => wasteLoad(collectionKind(this.ctx.time.day), Math.round(s.route[s.index].x * 13 + s.route[s.index].z * 7) >>> 0));
    // Co už při minulém zdvihu spadlo, znovu nezazní.
    s.dumpPlayed = this.mostFell(s);
  }
  private allFell(s: Shift): boolean { return s.load.fallen > 0 && s.load.fallen === s.load.pieces.length; }
  private mostFell(s: Shift): boolean { return s.load.fallen > s.load.pieces.length / 3; }
  /** Lis a padající odpad běží i po odnesení nádoby. */
  private updateHopper(dt: number) {
    const s = this.shift;
    if (!s) return;
    const near = this.ctx.outdoors && distance2D(this.ctx.player.pos, s.truck.pos) < 140;
    s.hopper.root.visible = near;
    const busy = s.load.packing !== null || s.phase === 'tip' && !this.binWaiting;
    // Překreslí se jen při pohybu, a ještě jednou po dojetí lisu nebo odnesení nádoby.
    if ((s.load.update(dt) || busy || s.hopperStale) && near) s.hopper.sync(s.load);
    s.hopperStale = busy || !near;
  }
  /** Nádoba visí v dolní poloze a zdvih ještě nezačal. */
  private get binWaiting() {
    const m = this.shift?.tipMotion;
    return m?.phase === 'cycle' && m.elapsed === 0;
  }
  private updateTip(dt: number, held: boolean) {
    const s = this.shift;
    if (!s || s.phase !== 'tip') return;
    const current = s.tipMotion ?? { phase: 'cycle' as const, elapsed: 0 };
    let motion: BinLiftMotion;
    if (current.phase === 'cycle' && !held) {
      motion = { phase: 'lower', startAngle: binLiftPose(current).binAngle, elapsed: Math.max(0, dt),
        emptied: binEmptied(current.elapsed) };
    } else if (current.phase === 'cycle') {
      const elapsed = current.elapsed + Math.max(0, dt);
      motion = { phase: 'cycle', elapsed: elapsed >= BIN_TIP_SECONDS - 1e-9 ? BIN_TIP_SECONDS : elapsed };
    } else {
      motion = { ...current, elapsed: current.elapsed + Math.max(0, dt) };
    }
    s.tipMotion = motion;

    s.load.tip(motion);
    // Zvuk zazní, když do násypky dopadne větší část obsahu.
    if (!s.dumpPlayed && this.mostFell(s)) {
      s.dumpPlayed = true;
      this.ctx.audio.dumpWaste(this.rearOf(s.truck), this.ctx.player.pos);
    }

    const v = s.truck, root = v.model.root;
    const pose = binLiftPose(motion), at = hungBin(pose.binAngle, -v.carSpec!.length / 2);
    root.updateMatrix();
    s.bin.position.set(0, at.y, at.z).applyMatrix4(root.matrix); // s vozem ve svahu se kloní i vyklápěč
    s.lift.rotation.x = pose.crossbarAngle;
    s.bin.rotation.set(pose.binAngle, 0, 0, 'YXZ');
    s.bin.quaternion.premultiply(root.quaternion);
    s.bin.lid.rotation.x = pose.lidAngle;

    const complete = motion.phase === 'cycle'
      ? motion.elapsed >= BIN_TIP_SECONDS
      : pose.binAngle <= 0;
    if (complete) {
      // Nádoba se do rukou vrací až v nulovém úhlu; poslední poloha ještě patří závěsu.
      s.tipMotion = null;
      // Poslední kusy mohou vypadnout až při spouštění, proto se obsah hodnotí na konci.
      if (motion.phase === 'cycle' || motion.emptied || this.allFell(s)) {
        s.emptied++;
        s.load.release();
        s.load.pack();
        s.phase = 'return';
        this.guide(s.route[s.index], 'return');
      } else {
        // Nevysypaná nádoba zůstane zavěšená a čeká na další podržení E.
        s.tipMotion = { phase: 'cycle', elapsed: 0 };
      }
    }
  }
  private finish(completed = false) {
    const s = this.shift;
    if (!s) return;
    // Po poslední nádobě ukazuje index pořád na poslední stanoviště, vrácená se počítá při každém konci směny.
    if (s.last) s.index++;
    this.shift = null;
    this.ctx.audio.stopWasteHydraulics();
    this.gripBin();
    s.crew?.dispose();
    s.mate?.dispose();
    s.spot.removeFromParent(); s.spot.geometry.dispose(); (s.spot.material as THREE.Material).dispose();
    s.hopper.dispose();
    for (const bin of s.bins) { bin.removeFromParent(); disposeCollectionBin(bin); }
    this.vehicles.removeVehicle(s.truck);
    this.maps.setMissionPoint(this.id, null);
    this.waypoint = null;
    const pay = s.real ? (s.index ? hourlyPay(s.elapsed) : 0) : 45 * s.index;
    if (pay) this.ctx.economy.earn(pay, this.label);
    // Směna ukončená bez jediné vysypané nádoby se nehodnotí ani nezapisuje do kariéry.
    if (!s.emptied) { this.ctx.hud.notify(t('waste.finished', { n: s.index })); return; }
    const review = reviewWasteShift({ planned: s.route.length, emptied: s.emptied, returned: s.index,
      tramBlockedSeconds: s.tramBlockedSeconds, reversingScratches: s.reversingScratches, elapsedSeconds: s.elapsed,
      deadlineSeconds: s.real ? SHIFT_SECONDS : Infinity });
    this.record({ stars: review.stars, pay, tip: 0 });
    const result = `<p><b>${t('waste.review.rating', { stars: review.stars })}</b> · ${t('waste.review.pay', { pay: s.real && pay ? wageLine(Math.min(s.elapsed, SHIFT_SECONDS), HOURLY_RATE, pay) : formatKc(pay) })}</p>` +
      `<ul><li>${t('waste.review.bins', { returned: fmtNum(review.returned), planned: fmtNum(review.planned) })}</li>` +
      `<li>${t('waste.review.missed', { n: fmtNum(review.missed) })}</li>` +
      `<li>${t('waste.review.unreturned', { n: fmtNum(review.unreturned) })}</li>` +
      `<li>${t('waste.review.tram', { seconds: fmtNum(Math.round(review.tramBlockedSeconds)) })}</li>` +
      `<li>${t('waste.review.scratches', { n: fmtNum(review.reversingScratches) })}</li>` +
      `<li>${t('waste.review.elapsed', { minutes: fmtNum(s.elapsed / 60, 1, 1) })} · ${t(s.real
        ? (review.onTime ? 'waste.review.timeMet' : 'waste.review.timeMissed') : 'waste.review.noDeadline')}</li></ul>`;
    this.ctx.hud.dialog(t('waste.review.title'), result, []);
    if (completed) this.onCompleted?.();
    this.ctx.hud.notify(t('waste.finished', { n: s.index }));
  }
  /** Nádobu veze hráč; s posádkou nikdy. */
  private get pushing(): boolean { return !!this.shift && pushesBin(!!this.shift.crew, this.shift.phase); }
  private gripBin() {
    const { player } = this.ctx;
    player.workPose = this.pushing ? 'push' : null;
    player.avatar.setWork(this.pushing ? BIN_GRIP : null);
  }
  private updateHydraulicSound() {
    const s = this.shift, motion = s?.tipMotion;
    const lifting = s?.phase === 'tip' && !!motion && (motion.phase === 'lower' || motion.elapsed > 0);
    if (!s || !lifting && s.load.packing === null) {
      this.ctx.audio.stopWasteHydraulics();
      return;
    }
    const hold = lifting && motion!.phase === 'cycle' && motion!.elapsed >= 4 && motion!.elapsed < 6;
    this.ctx.audio.wasteHydraulics(this.rearOf(s.truck), this.ctx.player.pos, hold ? 0.18 : 0.8);
  }

  update(dt: number, work = dt) {
    const pushed = this.pushing;
    try { this.updateShift(dt, work); }
    finally { this.updateHopper(dt); this.updateMate(dt); this.updateSpot(); this.updateHydraulicSound(); }
    if (pushed !== this.pushing) this.gripBin();
  }

  /** Ovládací skříňka, místo před ní a dveře spolujezdce. */
  private stations(v: Vehicle) {
    const spec = v.carSpec!, half = spec.length / 2, truck = { x: v.pos.x, z: v.pos.z, heading: v.heading, length: spec.length, width: spec.width };
    return { truck, half, box: beside(truck, -spec.width / 2, PANEL_Z - half), panel: beside(truck, -spec.width / 2 - 0.45, PANEL_Z - half), door: beside(truck, -spec.width / 2 - 0.55, half - 1.3) };
  }

  /** Kolega obsluhuje vyklápěč, dokud hráč pracuje s nádobou; s lisem v chodu se vrací do kabiny. */
  private updateMate(dt: number) {
    const s = this.shift, mate = s?.mate;
    if (!s || !mate) return;
    const v = s.truck;
    if (!this.ctx.outdoors || Math.abs(v.speed) > 1 || distance2D(this.ctx.player.pos, v.pos) > 100) { mate.recall(); return; }
    const { truck, box, panel, door } = this.stations(v);
    const wanted = this.vehicles.current !== v && (s.phase === 'pickup' || s.phase === 'roll' || s.phase === 'tip' || s.phase === 'return' && (s.load.packing ?? 99) < 6);
    mate.update(dt, wanted, panel, box, door, truck, s.phase === 'tip' && !this.binWaiting);
  }

  /** Kruh ukazuje, kde nádobu vzít a kam ji vrátit. */
  private updateSpot() {
    const s = this.shift;
    if (!s) return;
    const at = s.route[s.index], shown = !s.crew && (s.phase === 'pickup' || s.phase === 'return') && this.ctx.canTravel && this.vehicles.current !== s.truck
      && distance2D(this.ctx.player.pos, at) < 40;
    s.spot.visible = shown;
    if (shown) s.spot.position.set(at.x, this.stopHeight(at) + 0.09, at.z);
  }

  private crewText(s: Shift) {
    if (!s.crew!.aboard) return `waste.crew.${s.crew!.task as 'out' | 'roll' | 'tip' | 'return' | 'in'}` as const;
    return s.phase === 'drive' ? 'waste.stopName' as const : 'waste.crew.out' as const;
  }

  /** Směna řidiče: hráč zastaví u stanoviště, posádka nádobu vyveze, vyklopí, vrátí a nastoupí. */
  private updateCrew(dt: number, s: Shift, crew: WasteCrew) {
    const v = s.truck, stop = s.route[s.index], over = s.last || (s.real && s.elapsed >= SHIFT_SECONDS);
    const { truck, half, box, panel, door } = this.stations(v);
    const parked = Math.abs(v.speed) < 0.4, near = distance2D(v.pos, stop.drive) < 15;
    // V budově platí jiné souřadnice a daleko není načtené okolí: posádka počká.
    if (!this.ctx.outdoors || distance2D(this.ctx.player.pos, v.pos) > 100) return;
    if (crew.aboard) {
      if (over && parked) {
        if (this.vehicles.current === v) this.vehicles.tryExit();
        if (this.vehicles.current === v) return;
        this.finish(s.last);
        return;
      }
      if (this.waypoint?.x !== stop.drive.x || this.waypoint?.z !== stop.drive.z) this.guide(stop.drive, 'stopName');
      s.phase = 'drive';
      if (!parked || !near) return;
      s.phase = 'pickup';
      crew.begin(door);
      return;
    }
    if (!parked) {
      // Řidič odjel posádce: rozdělaná nádoba zůstane nevysypaná na stanovišti a čeká na nový příjezd.
      if (Math.abs(v.speed) > 1.5) {
        if (crew.task !== 'in') { this.placeBin(); s.phase = 'drive'; }
        crew.recall();
        this.ctx.hud.notify(t('waste.crew.left'), 'bad');
      }
      return;
    }
    const rear = beside(truck, 0, -half - HOPPER_OVERHANG - 1.3), d = distance2D(rear, stop) || 1;
    // Závozník má nádobu vždy mezi sebou a cílem.
    const byBin = (side: 1 | -1) => ({ x: stop.x + side * (rear.x - stop.x) / d * BIN_AHEAD, z: stop.z + side * (rear.z - stop.z) / d * BIN_AHEAD });
    const goal = crew.task === 'out' ? byBin(-1) : crew.task === 'roll' ? rear : crew.task === 'return' ? byBin(1) : beside(truck, 1.1, -half - HOPPER_OVERHANG - 1.7);
    const done = crew.update(dt, goal, panel, box, door, truck, BIN_GRIP);
    if (crew.task === 'roll' || crew.task === 'return') {
      const b = crew.bin(BIN_AHEAD);
      s.bin.position.set(b.x, this.ctx.collision.feetAt(b.x, b.z, v.pos.y), b.z);
      s.bin.rotation.set(0, b.heading, 0, 'YXZ');
      s.bin.lid.rotation.x = 0;
      s.lift.rotation.x = 0;
    }
    if (crew.task === 'tip') {
      this.updateTip(dt, true);
      if (s.phase === 'return') crew.task = 'return';
    } else if (done) {
      if (crew.task === 'out') { crew.task = 'roll'; s.phase = 'roll'; }
      else if (crew.task === 'roll') { crew.task = 'tip'; this.hookBin(s); }
      else if (crew.task === 'return') {
        this.placeBin();
        crew.task = 'in';
        s.phase = 'drive';
        // Poslední stanoviště uzavře směnu, až je posádka zpět ve voze.
        if (++s.index < s.route.length) this.placeBin();
        else s.index--, s.last = true;
      } else {
        crew.recall();
        if (!s.last) this.ctx.hud.notify(t('waste.crew.ready'));
      }
    }
  }

  private updateShift(dt: number, work: number) {
    const s = this.shift;
    if (!s) return;
    const ctx = this.ctx,
      p = ctx.player,
      v = s.truck,
      at = s.route[s.index];
    const rear = this.rearOf(v);
    if (newYearZone(ctx.time, v.pos, 280)) {
      if (this.vehicles.current === v) { v.speed = 0; this.vehicles.tryExit(); }
      this.finish();
      return;
    }
    if (!v.model.root.parent) { this.finish(); return; } // vůz se potopil
    if (ctx.outdoors && (this.vehicles.current === v || (ctx.canTravel && distance2D(p.pos, v.pos) < 100)))
      s.elapsed += work;
    if (v.speed >= -0.1) s.reverseScrapeEpisode = false;
    const step = Math.max(0, dt);
    if (ctx.outdoors && Math.abs(v.speed) < 0.3) {
      if (s.tramCheckIn <= 0) {
        s.tramBlockedNow = tramBlockedByWasteTruck({ x: v.pos.x, y: v.pos.y, z: v.pos.z, heading: v.heading,
          length: v.carSpec!.length, width: v.carSpec!.width }, this.trams(), v.speed);
        s.tramCheckIn = 0.25;
      }
      s.tramCheckIn = Math.max(0, s.tramCheckIn - step);
      if (s.tramBlockedNow) s.tramBlockedSeconds += step;
    } else {
      s.tramBlockedNow = false;
      s.tramCheckIn = 0;
    }
    if (s.real && s.elapsed >= SHIFT_SECONDS && this.vehicles.current !== v) {
      this.finish();
      return;
    }
    const foot = ctx.canTravel,
      stopped = Math.abs(v.speed) < 0.4 && distance2D(v.pos, at.drive) < 15;
    for (const [i, bin] of s.bins.entries()) {
      const shown = ctx.outdoors && distance2D(p.pos, bin.position) < 110 && !newYearZone(ctx.time, bin.position, 280);
      if (shown && !bin.visible && i !== s.index) bin.position.y = ctx.collision.feetAt(bin.position.x, bin.position.z, this.stopHeight(s.route[i]));
      bin.visible = shown;
    }
    if (s.crew) { this.updateCrew(dt, s, s.crew); return; }
    if (this.vehicles.current === v) {
      if (s.phase === 'tip' && !this.binWaiting) {
        this.updateTip(dt, false);
        return;
      }
      if (s.phase !== 'drive' && s.phase !== 'pickup') {
        s.phase = 'drive';
        this.placeBin();
      }
      if (this.waypoint?.x !== at.drive.x || this.waypoint?.z !== at.drive.z) this.guide(at.drive, 'stopName');
      s.phase = stopped ? 'pickup' : 'drive';
      return;
    }
    if (!foot || !stopped || Math.abs(p.pos.y - v.pos.y) > 5 || distance2D(p.pos, v.pos) > 65) {
      // Při jízdě jiným vozem, vstupu do interiéru nebo změně režimu se nádoba nepřenese.
      if (s.phase === 'tip' && !this.binWaiting) {
        this.updateTip(dt, false);
      } else if (s.phase !== 'drive' && s.phase !== 'pickup') {
        s.phase = 'pickup';
        this.placeBin();
        this.guide(at, 'pickup');
      }
      return;
    }
    const prompt = (key: 'tip' | 'pickup' | 'hook' | 'return', action: () => void) =>
      ctx.offerInteraction({ key: 'KeyE', label: t(`waste.${key}`), dist: 0, action });
    if (s.phase === 'pickup' && this.waypoint?.x !== at.x) this.guide(at, 'pickup');
    if (s.phase === 'pickup' && distance2D(p.pos, at) < 2.6)
      prompt('pickup', () => {
        s.phase = 'roll';
        this.guide(rear, 'roll');
      });
    if (s.phase === 'roll' || s.phase === 'return') {
      s.bin.position.set(p.pos.x + BIN_AHEAD * Math.sin(p.heading), p.viewPos.y, p.pos.z + BIN_AHEAD * Math.cos(p.heading));
      s.bin.rotation.set(0, p.heading, 0, 'YXZ');
      s.bin.lid.rotation.x = 0;
      s.lift.rotation.x = 0;
      if (s.phase === 'roll' && distance2D(p.pos, rear) < 1.9)
        prompt('hook', () => {
          this.hookBin(s);
          this.updateTip(0, true);
        });
      if (s.phase === 'return' && distance2D(p.pos, at) < 2.2)
        prompt('return', () => {
          this.placeBin(); // vysypaná nádoba zůstane stát na svém místě
          if (++s.index === s.route.length) {
            this.finish(true);
            return;
          }
          s.phase = 'drive';
          this.placeBin();
          this.guide(s.route[s.index].drive, 'stopName');
          ctx.hud.notify(t('waste.drive'));
        });
    }
    if (s.phase === 'tip') {
      if (distance2D(p.pos, rear) < 2.2) prompt('tip', () => {});
      const held = !ctx.input.uiOpen && distance2D(p.pos, rear) < 2.2 && ctx.input.isDown('KeyE');
      if (held || !this.binWaiting) this.updateTip(dt, held);
    }
  }
}

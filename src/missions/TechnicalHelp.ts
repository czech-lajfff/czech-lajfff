import { DoubleSide, FrontSide, Mesh, MeshBasicMaterial, MeshDepthMaterial, MeshStandardMaterial, RGBADepthPacking, type BufferGeometry } from 'three';
import { ultraMode } from '../render/ultraMode';
import { shadowDepth } from '../world/colorBatch';
import { applyLampLight } from '../world/lampLight';
import { dayOfYear } from '../world/seasons';
import { applySnow } from '../world/surfaceWeather';
import { fmtDist } from '../i18n';
import { newYearZone } from '../attractions/newYearZone';
import type { GameCtx } from '../core/ctx';
import type { RoadSystem } from '../roads/RoadSystem';
import type { Weather } from '../city/Weather';
import type { VehicleManager } from '../vehicles/Vehicles';
import type { Waypoint } from '../activities/Activities';
import type { PhoneApp } from '../ui/Phone';
import { t } from '../i18n';
import { MissionRunner as runner, type Mission, type Mode } from './MissionRunner';
import type { Job, JobDetail, JobScene } from './technical/types';
import { FIRE_HOURLY_RATE, fireRating, MAX_PAID_SECONDS } from './fireRating';
import { wageLine } from '../activities/wage';
import { pickIncident } from './incidentSites';
import { holdKeyLabel, type OrderPanel, type RoadMissions, type ServiceJob } from './RoadMissions';

const jobs = Object.values(import.meta.glob<{ job: Job }>('./technical/*.job.ts', { eager: true })).map(m => m.job);

/** Místo události je v docházkové až krátké jízdní vzdálenosti; hráč se dopraví sám. */
const RANGE = { min: 150, max: 1500 };
/** dosah práce rukama a dohled u běžícího čerpadla (m) */
const REACH = 3, WATCH = 30;
/** nejvýš tolik míst, když ulicí zrovna projíždí auto a nejde uzavřít */
const SITE_TRIES = 4;

/** Oboustranné listy by se bez odsazení hloubky pruhovaly vlastním stínem. */
const thinDepth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, polygonOffset: true, polygonOffsetFactor: 3, polygonOffsetUnits: 8 });

/** Rub listu svítí jako líc: listy prosvítají, bez toho by zespodu zčernaly a na sněhu zůstaly bez bílé. */
function litBothSides(material: MeshStandardMaterial): void {
  const before = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    // three normálu na rubu otočí uvnitř tohoto kusu, druhé otočení ji vrátí
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal *= faceDirection;');
    before.call(material, shader, renderer);
  };
  material.customProgramCacheKey = () => key + '|thin';
}

export class TechnicalHelp implements PhoneApp, ServiceJob {
  id = 'technicalHelp';
  icon = '🛠️';
  get label() { return t('phone.app.technical'); }
  readonly kind = 'technical';
  private call?: { job: Job; mission: Mission; prop: Mesh; shade?: Mesh<BufferGeometry, MeshBasicMaterial>; scene?: JobScene; detail?: JobDetail; build?: (step: number, width: number, day: number) => JobDetail; leaveUltra?: () => void; openScene: () => void; target: Waypoint; width: number; edge: number; street: string; elapsed: number };
  private holding = false;
  private sequence = 0;

  get active(): boolean { return !!this.call; }
  get title(): string { return t('tech.app'); }
  get step(): number { return this.call?.mission.step ?? 0; }

  /** Další výjezd pro testy s pevným semínkem. */
  seedNext(seed: number): void { this.sequence = seed - 1; }

  constructor(private ctx: GameCtx, private roads: RoadSystem, private weather: Weather,
    private jobs: Pick<RoadMissions, 'refuseSecond' | 'record'>, private clearStreet: () => void, private vehicles?: VehicleManager) {}

  open(): [string, string] {
    const a = this.call;
    return [this.label, a ? `<p>${t('tech.at', { job: t(a.job.name), street: a.street })}</p><p>${t(a.job.steps[a.mission.step].label)}</p><button data-a="technical:cancel">${t('tech.cancel')}</button>` :
      jobs.map(j => `<p>${t(j.name)}</p>` + (j.available(this.weather)
        ? `<button data-a="technical:${j.id}">${t('tech.accept')}</button>`
        : t(j.unavailable))).join('')];
  }

  act(action: string) {
    if (!action.startsWith('technical:')) return;
    if (action === 'technical:cancel') this.finish();
    else {
      const job = jobs.find(j => action === 'technical:' + j.id);
      if (job && !this.active && !this.jobs.refuseSecond(this) && !(this.ctx.canTravel && job.available(this.weather) && this.start(job)))
        this.ctx.hud.notify(t('tech.unavailable'));
    }
    return this.open();
  }

  private start(job: Job): boolean {
    const g = this.roads.graph;
    if (!g) return false;
    // Uzávěra je v provozu jen jedna; tu po požáru auta tím uvolní.
    this.clearStreet();
    let site = null;
    for (let i = 0; i < SITE_TRIES && !site; i++) {
      const s = pickIncident(g, this.ctx.cityPos, ++this.sequence, RANGE, q => newYearZone(this.ctx.time, q));
      // Práce na chodníku nesmí stát v průjezdu tramvaje.
      if (s && job.sidewalk) {
        const o = s.width / 2 + 2.4;
        if ((this.ctx.world.tramClear?.railDistance(s.x + o * Math.cos(s.heading), s.z - o * Math.sin(s.heading)) ?? Infinity) < 2.6) continue;
      }
      // Nevkládat překážku ani na hranu, na kterou už některé auto plánuje vjet.
      if (s && (!job.blocksRoad || this.roads.traffic.tryCloseEdge(s.edge))) site = s;
    }
    if (!site) return false;
    const { x, z, heading: h, edge, width, street } = site, offset = job.sidewalk ? width / 2 + 2.4 : 0;
    const target = { x: x + offset * Math.cos(h), z: z - offset * Math.sin(h), label: t(job.name), keep: true };
    const mission = runner.accept(runner.offer({ id: job.id, kind: 'fire', base: 0, limit: 900 + site.meters + 2 * job.steps.reduce((sum, s) => sum + s.seconds, 0),
      objectives: job.steps.map(s => ({ kind: 'interactHold', at: { ...target, radius: s.runs ? WATCH : REACH }, seconds: s.seconds, keep: true })) }), { kind: 'foot' });
    const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: job.thin ? DoubleSide : FrontSide });
    applyLampLight(material, 'object');
    applySnow(material);
    if (job.thin) litBothSides(material);
    const prop = new Mesh(job.geometry(0, width, dayOfYear(this.ctx.time.date)), material);
    // YXZ: natočení ulice zůstává v rotation.y i na svahu
    prop.rotation.set(0, h, 0, 'YXZ');
    if (job.lies) {
      const { across, along } = job.lies, s = Math.sin(h), c = Math.cos(h), at = (u: number, v: number) => this.ctx.collision.standAt(target.x + u * c + v * s, target.z - u * s + v * c);
      prop.rotation.x = -Math.atan((at(0, along) - at(0, -along)) / (2 * along));
      prop.rotation.z = Math.atan((at(across, 0) - at(-across, 0)) / (2 * across));
    }
    prop.position.set(target.x, this.ctx.collision.standAt(target.x, target.z) + 0.07, target.z);
    const shade = job.shade && new Mesh(job.shade(0, width), new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }));
    if (shade) {
      // Dítě běžného modelu: v Ultra zmizí s ním.
      shade.name = 'contact-shade';
      // až přes piliny, které leží pod kmenem
      shade.renderOrder = 1;
      prop.add(shade);
      prop.castShadow = prop.receiveShadow = true;
      prop.customDepthMaterial = job.thin ? thinDepth : shadowDepth.mesh;
    }
    this.ctx.scene.add(prop);
    const waypoint = { ...target, get label() { return t('tech.at', { job: t(job.name), street }); } };
    this.roads.deps.maps.setMissionPoint(this.id, waypoint);
    const scene = this.vehicles && job.scene?.(this.ctx, this.weather, { x: target.x, z: target.z, heading: h, width }, this.vehicles, this.sequence);
    const openScene = this.ctx.peds.watchScene({ x: target.x, y: prop.position.y, z: target.z, radius: job.blocksRoad ? width / 2 + 1.5 : 3 });
    this.call = { job, mission, prop, shade, scene, openScene, target: waypoint, width, edge, street, elapsed: 0 };
    if (job.ultra) {
      const a = this.call;
      a.leaveUltra = ultraMode.register({ name: job.id, part: job.ultra.part, load: job.ultra.load,
        apply: build => { a.build = build; this.dress(a); }, remove: () => { a.build = undefined; this.dress(a); } });
    }
    this.ctx.player.avatar.setDuty('firefighter');
    this.ctx.hud.notify(t('tech.at', { job: t(job.name), street }), 'info', 7000);
    return true;
  }

  /** V Ultra místo běžné geometrie podrobný model kroku. */
  private dress(a: NonNullable<TechnicalHelp['call']>): void {
    a.detail?.dispose();
    a.detail = a.build?.(a.mission.step, a.width, dayOfYear(this.ctx.time.date));
    a.prop.visible = !a.detail;
    if (!a.detail) return;
    a.detail.object.position.copy(a.prop.position);
    a.detail.object.rotation.copy(a.prop.rotation);
    this.ctx.scene.add(a.detail.object);
  }

  panel(): OrderPanel | null {
    const a = this.call;
    if (!a) return null;
    const p = this.ctx.cityPos, d = Math.hypot(p.x - a.target.x, p.z - a.target.z), step = a.job.steps[a.mission.step];
    return { title: this.title, hold: null, holdKey: holdKeyLabel(this.ctx.input),
      step: t('mission.step', { step: a.mission.step + 1, total: a.job.steps.length, place: d > REACH && !this.holding ? a.street : t(step.label) }),
      details: this.holding ? t('tech.progress', { pct: Math.floor(100 * a.mission.progress / step.seconds), min: Math.ceil((step.seconds - a.mission.progress) / 60) })
        : `${fmtDist(d)} · ${t(a.job.name)}` };
  }

  private finish() {
    const a = this.call;
    if (!a) return;
    a.scene?.dispose();
    a.openScene();
    a.leaveUltra?.();
    a.prop.removeFromParent();
    a.prop.geometry.dispose();
    (a.prop.material as MeshStandardMaterial).dispose();
    a.shade?.geometry.dispose();
    a.shade?.material.dispose();
    if (a.job.blocksRoad) this.roads.traffic.reopenEdge(a.edge);
    this.roads.deps.maps.setMissionPoint(this.id, null);
    this.call = undefined;
    this.holding = false;
    this.ctx.player.workPose = null;
    this.ctx.player.avatar.setDuty(null);
  }

  /** `worked` = kolik ušly hodiny (`time.step`): mzda a odpočet práce */
  update(dt: number, worked = dt) {
    const a = this.call;
    if (!a) return;
    a.scene?.update(dt);
    const p = this.ctx.cityPos;
    const work = a.job.steps[a.mission.step], d = Math.hypot(p.x - a.target.x, p.z - a.target.z);
    const near = this.ctx.canTravel && d <= REACH;
    // Práce po stisku pokračuje sama, dokud ji hráč nepřeruší nebo neodejde; hotový díl zůstává.
    this.holding &&= work.runs ? this.ctx.outdoors && d <= WATCH : near;
    const byHand = this.holding && !work.runs;
    this.ctx.player.workPose = byHand ? 'tool' : null;
    if (byHand) this.ctx.player.heading = Math.atan2(a.target.x - p.x, a.target.z - p.z);
    const before = a.mission;
    // V budově, metru nebo MHD výjezd jen čeká: práce stojí a čas se nepočítá.
    if (!this.ctx.outdoors || (this.ctx.player.mode !== 'foot' && this.ctx.player.mode !== 'vehicle')) { this.holding = false; this.ctx.player.workPose = null; return; }
    a.elapsed += worked;
    const mode: Mode = this.ctx.player.mode === 'vehicle' ? { kind: 'vehicle', id: 'travel' } : { kind: 'foot' };
    a.mission = runner.advance(before, { mode, dt, work: worked, position: p, holding: this.holding });
    if (a.mission.state !== 'active') {
      if (a.mission.state === 'done') {
        const rating = fireRating({ seconds: a.elapsed, driveSeconds: 0, meters: 0, water: 0, impacts: 0 });
        this.jobs.record('fire', rating);
        if (rating.pay > 0) this.ctx.economy.earn(rating.pay, `${t(a.job.name)} · ${wageLine(Math.min(a.elapsed, MAX_PAID_SECONDS), FIRE_HOURLY_RATE, rating.pay)}`);
        this.ctx.hud.notify(t('fire.rating', { stars: rating.stars }), 'good');
      } else this.ctx.hud.notify(t('tech.ended'));
      this.finish();
      return;
    }
    if (before.step !== a.mission.step) {
      this.holding = false;
      a.prop.geometry.dispose();
      a.prop.geometry = a.job.geometry(a.mission.step, a.width, dayOfYear(this.ctx.time.date));
      a.prop.updateMorphTargets();
      if (a.shade && a.job.shade) { a.shade.geometry.dispose(); a.shade.geometry = a.job.shade(a.mission.step, a.width); }
      this.dress(a);
      a.scene?.step(a.mission.step);
    }
    if (a.prop.morphTargetInfluences?.length)
      a.prop.morphTargetInfluences[0] = a.mission.progress / a.job.steps[a.mission.step].seconds;
    if (near && !this.ctx.input.uiOpen) this.ctx.offerInteraction({ key: 'KeyE', dist: 0, label: t(this.holding ? 'tech.pause' : a.job.steps[a.mission.step].label),
      action: () => { this.holding = !this.holding; } });
  }
}

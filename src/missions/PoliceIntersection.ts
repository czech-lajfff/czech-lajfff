import type { GameCtx } from '../core/ctx';
import { fmtNum, t } from '../i18n';
import type { Ped, Pedestrians } from '../city/Pedestrians';
import { Avatar } from '../player/Avatar';
import type { Traffic, SignalJunctionTarget } from '../roads/Traffic';
import { PARK, policeControlsCrossing, policeVehicleMayProceed, type PoliceGesture, type PolicePreviousFlow, type PoliceTrafficControl } from '../roads/trafficLogic';
import type { AiCar } from '../roads/trafficStore';
import type { Transit, RoadBody } from '../transit/Transit';
import type { Maps } from '../ui/Maps';
import { DispatchRadio } from './radio';
import { rateIntersectionFlow } from './policeIntersectionLogic';

const OWNER = 'police-intersection';
type StableGesture = Exclude<PoliceGesture, 'caution'>;
interface ColleagueControl {
  avatar: Avatar;
  control: PoliceTrafficControl;
  baseHeading: number;
  next: StableGesture;
  pending: { gesture: StableGesture; heading: number } | null;
}

/** One scripted duty at a signal-controlled junction, using the live road graph, avatar and traffic simulation. */
export class PoliceIntersection {
  private assignment: SignalJunctionTarget | null = null;
  private control: PoliceTrafficControl | null = null;
  private colleague: ColleagueControl | null = null;
  private pending: { gesture: StableGesture; heading: number } | null = null;
  private baseHeading = 0;
  private revision = 0;
  private elapsed = 0;
  /** odpracovaný čas podle hodin; `elapsed` jde krokem simulace jako měřený provoz */
  private worked = 0;
  private passages = 0;
  private waitingSeconds = 0;
  private initialConflicts = 0;
  private readonly approaches: AiCar[] = [];
  private readonly carsInZone = new Set<number>();
  private readonly transitInZone = new Set<string>();
  private readonly pedestriansCrossing = new Set<Ped>();
  private readonly crossingNow = new Set<Ped>();
  private transitSampleAt = -Infinity;
  private transitSnapshot: RoadBody[] = [];
  private readonly radio: DispatchRadio;
  private cameraBefore: { yaw: number; pitch: number; distance: number; firstPerson: boolean } | null = null;
  private panelLang = '';
  private panelSecond = -1;

  constructor(
    private ctx: GameCtx,
    private traffic: Traffic,
    private transit: Transit,
    private peds: Pedestrians,
    private maps: Maps,
    /** výplata a hvězdy za odřízený čas; v placené službě se platí jen celá služba */
    private settle: (stars: number, seconds: number) => string,
  ) {
    this.radio = new DispatchRadio(ctx);
  }

  get busy(): boolean { return !!this.assignment || !!this.control; }
  get active(): boolean { return !!this.control; }

  /** Assign the nearest suitable signal-controlled junction and mark it on the map. */
  dispatch(): void {
    if (!this.ctx.outdoors || this.busy) return;
    if (this.maps.missionPoint) { this.ctx.hud.notify(t('police.search.busy')); return; }
    const p = this.ctx.player.pos;
    const target = this.traffic.nearestSignalizedJunction(p.x, p.z);
    if (!target) { this.ctx.hud.notify(t('police.intersection.none')); return; }
    this.assignment = target;
    this.maps.setMissionPoint(OWNER, {
      x: target.x, z: target.z, keep: true,
      get label() { return t('police.intersection.marker'); },
    });
    this.startColleague(target);
    this.radio.send(() => t('police.intersection.dispatch'));
  }

  update(dt: number): void {
    if (this.colleague) this.updateColleague(dt);
    if (!this.control) {
      const target = this.assignment;
      if (!target) return;
      if (!this.ctx.outdoors) { this.clearAssignment(); return; }
      // Ke křižovatce se smí dojet služebním vozem, převzít ji jde jen pěšky.
      if (!this.ctx.canTravel || this.ctx.input.uiOpen) return;
      const p = this.ctx.player.pos;
      const distance = Math.hypot(p.x - target.x, p.z - target.z);
      if (distance < 5.5) this.ctx.offerInteraction({
        key: 'KeyE', dist: distance, label: t('police.intersection.take'), action: () => this.start(target),
      });
      return;
    }

    const active = this.control;
    if (!active) return;
    if (!this.ctx.input.uiOpen) {
      if (this.ctx.input.pressed('Digit1')) this.command('stop');
      else if (this.ctx.input.pressed('Digit2')) this.command('caution');
      else if (this.ctx.input.pressed('Digit3')) this.command('go');
      else if (this.ctx.input.pressed('ArrowLeft')) this.turn(-1);
      else if (this.ctx.input.pressed('ArrowRight')) this.turn(1);
    }

    this.elapsed += Math.max(0, dt);
    this.worked += this.ctx.time.step;
    this.sampleFlow(dt);
    if (this.pending && this.areaClear(active)) this.applyPending();
    const current = this.control;
    if (!current) return;
    this.ctx.player.heading = current.heading;
    this.ctx.player.sync();
    this.ctx.player.avatar.animate(dt, 0, current.gesture === 'caution' ? 'policeCaution' : current.gesture === 'go' ? 'policeGo' : 'policeStop');
    this.refreshPanel();
  }

  /** In the fixed signal-failure scenario, a visible colleague directs traffic until relieved. */
  private startColleague(target: SignalJunctionTarget): void {
    this.removeColleague();
    const avatar = new Avatar();
    avatar.setTrafficUniform(true);
    avatar.root.position.set(target.x, this.ctx.collision.groundAt(target.x, target.z, 1e9).y, target.z);
    avatar.root.rotation.y = target.heading;
    this.ctx.scene.add(avatar.root);
    const headings = this.traffic.previousGreenHeadings(target);
    const control: PoliceTrafficControl = {
      ...target, gesture: 'caution', heading: target.heading,
      previous: headings.length ? { kind: 'signals', greenHeadings: headings } : null,
      revision: ++this.revision,
    };
    avatar.animate(0, 0, 'policeCaution');
    this.colleague = { avatar, control, baseHeading: target.heading, next: 'stop', pending: null };
    this.traffic.manualControl = control;
  }

  private updateColleague(dt: number): void {
    const colleague = this.colleague;
    if (!colleague) return;
    let control = colleague.control;
    if (control.gesture === 'caution') {
      if (this.areaClear(control)) {
        const pending = colleague.pending ?? { gesture: colleague.next, heading: colleague.baseHeading };
        colleague.control = { ...control, gesture: pending.gesture, heading: pending.heading, previous: null, revision: ++this.revision };
        colleague.pending = null;
        if (!colleague.pending) colleague.next = pending.gesture === 'stop' ? 'go' : 'stop';
        control = colleague.control;
      }
    } else if (this.colleagueHasQueue(control)) {
      const next = colleague.next;
      colleague.pending = { gesture: next, heading: this.normalise(colleague.baseHeading + (next === 'go' ? Math.PI / 2 : 0)) };
      colleague.next = control.gesture;
      colleague.control = { ...control, gesture: 'caution', previous: { kind: 'officer', heading: control.heading, gesture: control.gesture }, revision: ++this.revision };
      control = colleague.control;
    }
    this.traffic.manualControl = control;
    colleague.avatar.root.rotation.y = control.heading;
    colleague.avatar.animate(dt, 0, control.gesture === 'caution' ? 'policeCaution' : control.gesture === 'go' ? 'policeGo' : 'policeStop');
  }

  private colleagueHasQueue(control: PoliceTrafficControl): boolean {
    for (const node of control.nodes) {
      const n = this.traffic.fillApproaching(node, 45, this.approaches);
      for (let i = 0; i < n; i++) {
        const car = this.approaches[i];
        if (car.v < 0.35 && car.wait >= 8 && !policeVehicleMayProceed(control, car.h, Infinity, car.v)) return true;
      }
    }
    return false;
  }

  private removeColleague(): void {
    const colleague = this.colleague;
    if (!colleague) return;
    if (this.traffic.manualControl === colleague.control) this.traffic.manualControl = null;
    colleague.avatar.dispose();
    this.colleague = null;
  }

  /** Cancel an assignment or end control without recording a rating. */
  cancel(): void {
    this.release(false);
  }

  private start(target: SignalJunctionTarget): void {
    if (this.assignment !== target || !this.ctx.canTravel || !this.ctx.outdoors) return;
    const colleague = this.colleague;
    const previousSignals = colleague ? [] : this.traffic.previousGreenHeadings(target);
    const previous: PolicePreviousFlow | null = colleague
      ? colleague.control.gesture === 'caution' ? colleague.control.previous
        : { kind: 'officer', heading: colleague.control.heading, gesture: colleague.control.gesture }
      : previousSignals.length ? { kind: 'signals', greenHeadings: previousSignals } : null;
    this.removeColleague();
    const p = this.ctx.player;
    this.cameraBefore = { yaw: this.ctx.rig.yaw, pitch: this.ctx.rig.pitch, distance: this.ctx.rig.targetDistance, firstPerson: this.ctx.rig.firstPerson };
    this.baseHeading = target.heading;
    p.spawn(target.x, target.z, this.baseHeading);
    p.mode = 'cutscene';
    p.setVisible(true);
    p.avatar.setTrafficUniform(true);
    this.ctx.rig.firstPerson = false;
    this.ctx.rig.yaw = this.baseHeading + Math.PI;
    this.ctx.rig.pitch = 0.2;
    this.ctx.rig.targetDistance = 10;
    this.ctx.rig.target.copy(p.pos);
    this.ctx.rig.snap();
    this.assignment = null;
    this.maps.setMissionPoint(OWNER, null);
    this.elapsed = this.worked = 0; this.passages = 0; this.waitingSeconds = 0;
    this.carsInZone.clear(); this.transitInZone.clear(); this.pedestriansCrossing.clear();
    this.initialConflicts = this.conflicts();
    this.control = {
      ...target, gesture: 'caution', heading: this.baseHeading, previous, revision: ++this.revision,
    };
    this.pending = null;
    this.traffic.manualControl = this.control;
    this.panelSecond = -1;
    this.refreshPanel(true);
  }

  private command(gesture: PoliceGesture): void {
    const control = this.control;
    if (!control) return;
    if (gesture === 'caution') {
      if (control.gesture !== 'caution') {
        const previous: PolicePreviousFlow = { kind: 'officer', heading: control.heading, gesture: control.gesture };
        this.replaceControl({ ...control, gesture: 'caution', previous, revision: ++this.revision });
      }
      this.pending = null;
      this.refreshPanel(true);
      return;
    }

    const heading = this.normalise(this.baseHeading + (gesture === 'go' ? Math.PI / 2 : 0));
    if (control.gesture === gesture && Math.abs(this.angleDifference(control.heading, heading)) < 0.02) return;
    if (control.gesture !== 'caution') {
      const previous: PolicePreviousFlow = { kind: 'officer', heading: control.heading, gesture: control.gesture };
      this.replaceControl({ ...control, gesture: 'caution', previous, revision: ++this.revision });
    }
    this.pending = { gesture, heading };
    if (this.control && this.areaClear(this.control)) this.applyPending();
    this.refreshPanel(true);
  }

  private turn(direction: -1 | 1): void {
    let control = this.control;
    if (!control) return;
    if (control.gesture !== 'caution') {
      const previous: PolicePreviousFlow = { kind: 'officer', heading: control.heading, gesture: control.gesture };
      control = { ...control, gesture: 'caution', previous, revision: ++this.revision };
      this.replaceControl(control);
    }
    this.baseHeading = this.normalise(this.baseHeading + direction * Math.PI / 2);
    const heading = this.baseHeading;
    this.replaceControl({ ...control, heading, revision: ++this.revision });
    if (this.pending) this.pending = { gesture: this.pending.gesture, heading: this.normalise(heading + (this.pending.gesture === 'go' ? Math.PI / 2 : 0)) };
    this.refreshPanel(true);
  }

  private applyPending(): void {
    const control = this.control, pending = this.pending;
    if (!control || !pending) return;
    this.pending = null;
    this.replaceControl({ ...control, gesture: pending.gesture, heading: pending.heading, previous: null, revision: ++this.revision });
    this.ctx.player.heading = pending.heading;
    this.ctx.player.sync();
    this.refreshPanel(true);
  }

  private replaceControl(control: PoliceTrafficControl): void {
    this.control = control;
    this.traffic.manualControl = control;
    this.ctx.player.heading = control.heading;
    this.ctx.player.sync();
  }

  private areaClear(control: PoliceTrafficControl): boolean {
    if (!this.traffic.junctionClear(control)) return false;
    return !this.peds.list.some(p => p.xing?.walking && policeControlsCrossing(control, p.xing.c.node, p.xing.c.ctrl, p.xing.c.x, p.xing.c.z));
  }

  private sampleFlow(dt: number): void {
    const control = this.control;
    if (!control || dt <= 0) return;
    for (const node of control.nodes) {
      const n = this.traffic.fillApproaching(node, 45, this.approaches);
      for (let i = 0; i < n; i++) {
        const car = this.approaches[i];
        if (car.v < 0.35 && car.wait > 0 && car.park === PARK.none) this.waitingSeconds += dt;
      }
    }

    for (const car of this.traffic.cars) {
      const inside = Math.hypot(car.x - control.x, car.z - control.z) - car.len / 2 <= control.radius;
      if (inside) this.carsInZone.add(car.id);
      else if (this.carsInZone.delete(car.id)) this.passages++;
    }
    if (this.elapsed - this.transitSampleAt >= 0.2) {
      this.transitSnapshot = this.transit.roadBodies();
      this.transitSampleAt = this.elapsed;
    }
    for (const body of this.transitSnapshot) {
      const inside = Math.hypot(body.x - control.x, body.z - control.z) - body.length / 2 <= control.radius;
      if (inside) this.transitInZone.add(body.id);
      else if (this.transitInZone.delete(body.id)) this.passages++;
    }
    this.crossingNow.clear();
    for (const ped of this.peds.list) {
      const crossing = ped.xing;
      if (!crossing || !policeControlsCrossing(control, crossing.c.node, crossing.c.ctrl, crossing.c.x, crossing.c.z)) continue;
      if (crossing.walking) {
        this.crossingNow.add(ped);
        this.pedestriansCrossing.add(ped);
      } else {
        this.waitingSeconds += dt;
      }
    }
    for (const ped of this.pedestriansCrossing) {
      if (!this.crossingNow.has(ped)) { this.pedestriansCrossing.delete(ped); this.passages++; }
    }
  }

  private conflicts(): number {
    return this.traffic.stats.crashes + this.peds.stats.pedHits + this.peds.stats.tramHits + this.peds.stats.crossingHits;
  }

  private refreshPanel(force = false): void {
    const control = this.control;
    if (!control) return;
    const lang = t('police.intersection.title');
    const second = Math.floor(this.elapsed);
    if (!force && lang === this.panelLang && second === this.panelSecond) return;
    this.panelLang = lang; this.panelSecond = second;
    const score = rateIntersectionFlow({ passages: this.passages, waitingSeconds: this.waitingSeconds, elapsedSeconds: this.elapsed, conflicts: this.conflicts() - this.initialConflicts });
    const state = control.gesture;
    const statusKey = `police.intersection.state.${state}` as const;
    this.ctx.hud.setPoliceControlPanel({
      title: lang,
      status: t(statusKey),
      detail: t(this.pending ? 'police.intersection.clearing' : 'police.intersection.flow', {
        passages: fmtNum(this.passages), wait: fmtNum(Math.round(score.averageWait)), score: fmtNum(score.score),
      }),
      hint: t('police.intersection.controls'),
      buttons: [
        { id: 'stop', label: t('police.intersection.stop'), shortcut: '1', pressed: state === 'stop' },
        { id: 'caution', label: t('police.intersection.caution'), shortcut: '2', pressed: state === 'caution' },
        { id: 'go', label: t('police.intersection.go'), shortcut: '3', pressed: state === 'go', disabled: !!this.pending },
        { id: 'turnLeft', label: t('police.intersection.turnLeft'), shortcut: '←' },
        { id: 'turnRight', label: t('police.intersection.turnRight'), shortcut: '→' },
        { id: 'finish', label: t('police.intersection.finish'), secondary: true },
      ],
      action: id => {
        if (id === 'stop' || id === 'caution' || id === 'go') this.command(id);
        else if (id === 'turnLeft') this.turn(-1);
        else if (id === 'turnRight') this.turn(1);
        else if (id === 'finish') this.finish();
      },
    });
  }

  private finish(): void {
    const conflicts = Math.max(0, this.conflicts() - this.initialConflicts);
    const rating = rateIntersectionFlow({ passages: this.passages, waitingSeconds: this.waitingSeconds, elapsedSeconds: this.elapsed, conflicts });
    this.release(false);
    const result = this.settle(rating.stars, this.worked);
    this.ctx.hud.notify(t('police.intersection.result', {
      score: fmtNum(rating.score), passages: fmtNum(Math.round(this.passages)), wait: fmtNum(Math.round(rating.averageWait)),
    }) + result, rating.score >= 70 ? 'good' : 'info', 7000);
  }

  private release(_cancelled: boolean): void {
    const wasActive = !!this.control;
    this.traffic.manualControl = null;
    this.control = null; this.pending = null;
    this.clearAssignment();
    this.ctx.hud.setPoliceControlPanel(null);
    if (wasActive) {
      this.ctx.player.mode = 'foot';
      this.ctx.player.setVisible(true);
      this.ctx.player.avatar.setTrafficUniform(false);
      this.ctx.player.sync();
      if (this.cameraBefore) {
        this.ctx.rig.yaw = this.cameraBefore.yaw;
        this.ctx.rig.pitch = this.cameraBefore.pitch;
        this.ctx.rig.targetDistance = this.cameraBefore.distance;
        this.ctx.rig.firstPerson = this.cameraBefore.firstPerson;
        this.ctx.rig.target.copy(this.ctx.player.pos);
        this.ctx.rig.snap();
      }
      this.cameraBefore = null;
    }
    this.carsInZone.clear(); this.transitInZone.clear(); this.pedestriansCrossing.clear();
  }

  private clearAssignment(): void {
    this.removeColleague();
    this.assignment = null;
    this.maps.setMissionPoint(OWNER, null);
  }

  private normalise(angle: number): number {
    while (angle > Math.PI) angle -= Math.PI * 2;
    while (angle <= -Math.PI) angle += Math.PI * 2;
    return angle;
  }

  private angleDifference(a: number, b: number): number {
    let d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d <= -Math.PI) d += Math.PI * 2;
    return d;
  }
}

import type { GameCtx } from '../core/ctx';
import { modeRules } from '../core/gameMode';
import type { Interiors, InteriorBuilder } from '../interiors/Interiors';
import { fmtNum, t, type TKey } from '../i18n';
import { Avatar } from '../player/Avatar';
import {
  acceptUrnaExercise,
  advanceUrnaExercise,
  arriveAtUrnaHandover,
  cancelUrnaExercise,
  canReturnWithUrnaVolunteer,
  checkUrnaExerciseRoom,
  completeUrnaHandover,
  newUrnaExerciseState,
  returnWithUrnaVolunteer,
  type UrnaExerciseRoom,
  type UrnaExerciseState,
} from './urnaExercise';
import { UrnaBriefingApp } from './UrnaBriefingApp';
import { urnaTrainingInterior } from './urnaTrainingInterior';

const INTERIOR = 'urna-training';

/** Nenásilné, neuložené cvičení: kapesní model, návrat na původní místo a běžné předání. */
export class UrnaExerciseJob {
  readonly app: UrnaBriefingApp;
  private current: UrnaExerciseState = newUrnaExerciseState();
  private figure: Avatar | null = null;
  private volunteerReady = false;
  private closing = false;
  private exitFailed = false;
  private origin = { x: 0, z: 0 };
  private originHeading = 0;
  private builder: InteriorBuilder | null = null;
  private exitInterior: ((to?: { x: number; z: number; heading: number }) => Promise<void>) | null = null;
  private previousResult: number | null = null;

  constructor(
    private readonly ctx: GameCtx,
    private readonly interiors: Interiors,
    private readonly deps: { busy: () => boolean; closePhone: () => void },
  ) {
    this.app = new UrnaBriefingApp(ctx, {
      canAccept: () => this.canAccept(),
      accept: () => this.accept(),
      status: () => this.statusMessage(),
      canCancel: () => this.canCancel(),
      cancel: () => this.cancel(),
    });
  }

  get state(): UrnaExerciseState { return this.current; }
  get active(): boolean {
    return this.current.phase === 'inside' || this.current.phase === 'returning' || this.current.phase === 'handover';
  }
  get volunteerAtHandover(): boolean { return this.volunteerReady; }
  get lastResultSeconds(): number | null { return this.previousResult; }

  private canAccept(): boolean {
    const p = this.ctx.player;
    return modeRules[this.ctx.gameMode].urna && this.ctx.canTravel && p.mode === 'foot' &&
      !p.swimming && !p.skating && !p.godMode && !this.active && !this.interiors.busy && !this.deps.busy();
  }

  private accept(): boolean {
    if (!this.canAccept()) {
      this.ctx.hud.notify(t('urna.unavailable'), 'info');
      return false;
    }
    const next = acceptUrnaExercise(this.current, this.ctx.gameMode);
    if (next === this.current) return false;

    this.current = next;
    this.previousResult = null;
    this.volunteerReady = false;
    this.closing = false;
    this.exitFailed = false;
    this.figure = null;
    this.origin = { x: this.ctx.player.pos.x, z: this.ctx.player.pos.z };
    this.originHeading = this.ctx.player.heading;

    const builder: InteriorBuilder = (_name, exit) => {
      this.exitInterior = exit;
      return urnaTrainingInterior({
        isChecked: room => this.current.checked.includes(room),
        inspect: room => this.inspect(room),
        canReturnWithVolunteer: ready => canReturnWithUrnaVolunteer(this.current, ready),
        returnWithVolunteer: ready => this.returnWithVolunteer(ready),
        cancel: () => this.cancel(),
        onFigure: figure => { this.figure = figure; },
        onVolunteerAtHandover: () => { this.volunteerReady = true; },
        keepVolunteerForReturn: () => this.current.phase === 'returning',
      });
    };
    this.builder = builder;
    this.interiors.custom.set(INTERIOR, builder);
    this.deps.closePhone();
    this.ctx.hud.notify(t('urna.started'), 'info', 5000);
    this.interiors.enter(INTERIOR, t('urna.interior'), this.origin.x, this.origin.z, 195, undefined,
      { exitHeading: this.originHeading });
    return true;
  }

  private inspect(room: UrnaExerciseRoom): void {
    this.current = checkUrnaExerciseRoom(this.current, room);
  }

  private returnWithVolunteer(ready: boolean): void {
    if (this.closing) return;
    const previous = this.current;
    const next = returnWithUrnaVolunteer(previous, ready);
    if (next === previous) return;
    this.current = next;
    this.closing = true;
    void this.exitFromInterior(true, previous);
  }

  /** Únik před dokončením je vždy bezpečný a bez sankce; venkovní předání lze zrušit i z telefonu. */
  cancel(): void {
    if (this.closing || !this.canCancel()) return;
    const previous = this.current;
    this.current = cancelUrnaExercise(previous);
    this.deps.closePhone();
    if (this.interiors.current?.type === INTERIOR) {
      this.closing = true;
      void this.exitFromInterior(false, previous);
      return;
    }
    this.resetCancelled();
  }

  private resetCancelled(): void {
    this.exitFailed = false;
    this.cleanupVolunteer();
    this.clearBuilder();
    this.app.reset();
    this.current = newUrnaExerciseState();
    this.ctx.hud.notify(t('urna.cancelled'), 'info');
  }

  private canCancel(): boolean {
    return this.current.phase === 'inside' || this.current.phase === 'returning' || this.current.phase === 'handover'
      || (this.exitFailed && this.interiors.current?.type === INTERIOR);
  }

  private async exitFromInterior(keepVolunteer: boolean, previous: UrnaExerciseState = this.current): Promise<void> {
    const exit = this.exitInterior;
    if (!exit) {
      this.closing = false;
      this.cleanupVolunteer();
      this.clearBuilder();
      this.app.reset();
      this.current = newUrnaExerciseState();
      this.ctx.hud.notify(t('urna.cancelled'), 'info');
      return;
    }
    try {
      await exit();
      if (this.interiors.current?.type === INTERIOR) {
        // Dveře ven zůstaly zablokované (Interiors.leave vrátilo bez odchodu): zachováme stav i východ pro další pokus.
        this.closing = false;
        this.exitFailed = true;
        if (previous.phase === 'inside') this.current = previous;
        return;
      }
      this.exitFailed = false;
      this.exitInterior = null;
      this.clearBuilder();
      this.closing = false;
      if (keepVolunteer && this.current.phase === 'returning' && this.placeVolunteerOutside()) {
        this.current = arriveAtUrnaHandover(this.current);
        this.ctx.hud.notify(t('urna.outdoorHandover'), 'info', 6000);
        return;
      }
      this.cleanupVolunteer();
      this.app.reset();
      this.current = newUrnaExerciseState();
      this.ctx.hud.notify(t('urna.cancelled'), 'info');
    } catch {
      this.closing = false;
      if (this.interiors.current?.type === INTERIOR) {
        this.exitFailed = true;
        if (previous.phase === 'inside') this.current = previous;
        return;
      }
      this.ctx.hud.notify(t('urna.cancelled'), 'info');
    }
  }

  private placeVolunteerOutside(): boolean {
    const figure = this.figure;
    if (!figure) return false;
    const view = this.ctx.rig.yaw;
    const rx = Math.cos(view), rz = -Math.sin(view), fx = Math.sin(view), fz = Math.cos(view);
    const offsets = [
      [rx, rz], [-rx, -rz], [fx, fz], [-fx, -fz],
    ] as const;
    for (const radius of [1.45, 1.7, 1.95, 2.15]) {
      for (const [dx, dz] of offsets) {
        const x = this.origin.x + dx * radius, z = this.origin.z + dz * radius;
        const ground = this.ctx.collision.groundAt(x, z, this.ctx.player.pos.y);
        if (ground.water) continue;
        const free = this.ctx.collision.resolve(x, z, 0.34, ground.y);
        if (Math.hypot(free.x - this.origin.x, free.z - this.origin.z) > 2.5) continue;
        const at = this.ctx.collision.groundAt(free.x, free.z, ground.y);
        if (at.water) continue;
        figure.root.position.set(free.x, at.y, free.z);
        figure.root.rotation.y = Math.atan2(this.origin.x - free.x, this.origin.z - free.z);
        this.ctx.scene.add(figure.root);
        return true;
      }
    }
    return false;
  }

  update(dt: number): void {
    if (this.current.phase === 'inside' && !this.closing) {
      if (this.interiors.current?.type === INTERIOR) this.current = advanceUrnaExercise(this.current, dt);
      else if (!this.interiors.busy) { this.resetCancelled(); return; }
    } else if (this.current.phase === 'idle' && !this.closing && !this.exitFailed && this.interiors.current?.type === INTERIOR && this.exitInterior) {
      // Cvičení bylo zrušeno ještě během vstupu; nově otevřený pokoj hned opustíme.
      this.closing = true;
      void this.exitFromInterior(false);
      return;
    }
    if (this.current.phase !== 'handover' || !this.figure || !this.ctx.outdoors) return;
    this.figure.animate(dt, 0, 'ground');
    const dist = Math.hypot(this.ctx.player.pos.x - this.figure.root.position.x, this.ctx.player.pos.z - this.figure.root.position.z);
    if (!this.ctx.canTravel || dist > 2.2) return;
    this.ctx.offerInteraction({
      key: 'KeyE', dist, label: t('urna.handover'),
      action: () => this.completeHandover(),
    });
  }

  private completeHandover(): void {
    const figure = this.figure;
    const present = !!figure && this.ctx.canTravel && Math.hypot(
      this.ctx.player.pos.x - figure.root.position.x, this.ctx.player.pos.z - figure.root.position.z,
    ) <= 2.2;
    const next = completeUrnaHandover(this.current, present);
    if (next === this.current) return;
    this.current = next;
    this.previousResult = Math.round(next.elapsedSeconds);
    this.cleanupVolunteer();
    this.clearBuilder();
    this.app.reset();
    this.ctx.hud.dialog(t('urna.resultTitle'), `<p>${t('urna.result', { seconds: fmtNum(this.previousResult) })}</p>
      <p>${t('urna.safeResult')}</p>`, []);
    this.current = newUrnaExerciseState();
  }

  private cleanupVolunteer(): void {
    this.figure?.dispose();
    this.figure = null;
    this.volunteerReady = false;
  }

  private clearBuilder(): void {
    if (this.builder && this.interiors.custom.get(INTERIOR) === this.builder) this.interiors.custom.delete(INTERIOR);
    this.builder = null;
  }

  private statusMessage(): TKey | null {
    if (this.current.phase === 'inside') return 'urna.status.inside';
    if (this.current.phase === 'returning') return 'urna.status.returning';
    if (this.current.phase === 'handover') return 'urna.status.handover';
    return null;
  }

  panel(): string | null {
    if (this.current.phase === 'inside') {
      const done = this.current.checked.length;
      if (done < 2) return t('urna.hud.inspect', { done, total: 2 });
      return t(this.volunteerReady ? 'urna.hud.return' : 'urna.hud.wait');
    }
    if (this.current.phase === 'returning') return t('urna.hud.returning');
    if (this.current.phase === 'handover') return t('urna.hud.handover');
    return null;
  }
}

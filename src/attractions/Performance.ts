import type { Scene } from 'three';
import type { GameCtx } from '../core/ctx';
import { fmtNum, t, type TKey } from '../i18n';
import { showState, type Programme } from './performanceLogic';

export interface PerformanceSeat { x: number; z: number; y: number; pitch: number; heading?: number }

const CUES: Record<Programme, readonly TKey[]> = {
  theatre: ['show.act1', 'show.break', 'show.act2', 'show.break', 'show.act3', 'show.bow'],
  planetarium: ['show.sky1', 'show.sky2', 'show.sky3', 'show.sky4'],
  concert: ['show.concert.part1', 'show.concert.break', 'show.concert.part2', 'show.concert.applause'],
};

export class Performance {
  private leaving = false;
  private exitFailed = false;
  private session: {
    scene: Scene; programme: Programme; start: number; cue: number;
    draw: (frame: ReturnType<typeof showState>) => void;
    dispose?: () => void;
  } | null = null;

  constructor(private readonly ctx: GameCtx, private readonly exit: () => Promise<void>) {}

  get active(): boolean { return this.session !== null; }

  start(scene: Scene, programme: Programme, seat: PerformanceSeat, draw: (frame: ReturnType<typeof showState>) => void, dispose?: () => void, startsAt = this.ctx.time.abs): void {
    const { ctx } = this;
    if (this.active || ctx.outdoors || ctx.player.mode !== 'foot') return;
    this.session = { scene, programme, start: startsAt, cue: -1, draw, dispose };
    ctx.player.pos.set(seat.x, seat.y, seat.z);
    ctx.player.vel.set(0, 0, 0);
    ctx.player.heading = seat.heading ?? Math.PI;
    ctx.player.mode = 'cutscene';
    ctx.player.avatar.animate(1, 0, 'sit');
    ctx.player.sync();
    ctx.rig.setMode(4, ctx.player.avatar.height * .44, false);
    ctx.rig.firstPerson = true;
    ctx.rig.yaw = ctx.player.heading;
    ctx.rig.pitch = seat.pitch;
    ctx.rig.target.copy(ctx.player.pos);
    ctx.rig.snap();
  }

  update(scene: Scene, dt: number): void {
    const s = this.session;
    if (!s || s.scene !== scene || this.leaving) return;
    const { ctx } = this;
    const frame = showState(s.programme, s.start, ctx.time.abs);
    if (!frame.remaining) {
      if (!this.exitFailed) this.leave(true);
      else ctx.offerInteraction({ key: 'KeyE', dist: -1, label: t('show.leave', { min: 0 }), action: () => this.leave(true) });
      return;
    }
    ctx.player.avatar.animate(dt, 0, 'sit');
    s.draw(frame);
    const cue = frame.waiting ? -2 : frame.cue;
    if (cue !== s.cue) {
      s.cue = cue;
      ctx.hud.notify(t(frame.waiting ? 'show.waiting' : CUES[s.programme][cue]), 'info', 8500);
    }
    ctx.offerInteraction({
      key: 'KeyE', dist: -1,
      label: t('show.leave', { min: fmtNum(Math.ceil(frame.remaining / 60)) }),
      action: () => this.leave(false),
    });
  }

  clear(): void { this.session?.dispose?.(); this.session = null; this.leaving = false; this.exitFailed = false; }

  private leave(finished: boolean): void {
    if (!this.session || this.leaving) return;
    this.leaving = true;
    // Do návratu ven sedadlo drží; druhý požadavek při zatmívání nic neudělá.
    if (this.ctx.hud.dialogOpen) this.ctx.hud.closeDialog();
    void this.exit().then(() => {
      if (this.session) {
        // exit() zůstal uvnitř (zablokované dveře ven): uvolníme opakovaný pokus a nehlásíme konec.
        this.leaving = false;
        if (finished) this.exitFailed = true;
        return;
      }
      this.ctx.hud.notify(t(finished ? 'show.finished' : 'show.left'), 'info', 5000);
    }, () => {
      this.leaving = false;
      if (finished && this.session) this.exitFailed = true;
    });
  }
}

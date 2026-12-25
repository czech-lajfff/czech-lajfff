import type { GameCtx } from '../core/ctx';
import { t } from '../i18n';
import { nearestEmsHospital } from '../missions/emsDispatch';
import { waitForTravel } from '../world/waitForTravel';

/** Vytvoří převoz řízený simulovaným časem hry. */
export function createFallTransport(ctx: GameCtx, missionBusy: () => boolean): FallTransport {
  return new FallTransport(ctx, missionBusy);
}

/** Po těžkém dopadu hráč chvíli zůstane na místě, poté následuje neodkladný převoz. */
export class FallTransport {
  private pending: { x: number; z: number; left: number } | null = null;
  private travelling = false;
  constructor(private ctx: GameCtx, private missionBusy: () => boolean) {}

  request(): void {
    if (this.travelling || this.pending || !this.ctx.canTravel || this.ctx.player.heroTrial || this.missionBusy()) return;
    const { x, z } = this.ctx.player.pos;
    this.pending = { x, z, left: 3 };
    this.ctx.hud.notify(t('fallRescue.called'));
  }

  update(dt: number): void {
    const pending = this.pending;
    if (!pending) return;
    const p = this.ctx.player;
    if (!this.ctx.canTravel || this.ctx.player.heroTrial || this.missionBusy() || Math.hypot(p.pos.x - pending.x, p.pos.z - pending.z) > 2) {
      this.pending = null;
      return;
    }
    pending.left -= dt;
    if (pending.left > 0) return;
    this.pending = null;
    this.travelling = true;
    const hospital = nearestEmsHospital(p.pos.x, p.pos.z);
    const departure = { x: p.pos.x, y: p.pos.y, z: p.pos.z, heading: p.heading, bore: p.bore };
    void this.ctx.fade(async () => {
      if (!this.ctx.outdoors || p.mode !== 'foot' || p.heroTrial || this.missionBusy()) return;
      const x = hospital.x + 6, z = hospital.z + 6;
      const release = this.ctx.world.pinFocus(x, z);
      try {
        await waitForTravel(this.ctx.world, x, z, 80);
      } finally { release(); }
      if (!this.ctx.world.travelReady(x, z, 80) || !this.ctx.outdoors || p.mode !== 'foot' || p.heroTrial || this.missionBusy()) {
        this.ctx.hud.notify(t('fallRescue.failed'), 'bad'); return;
      }
      const spot = this.ctx.collision.freeSpot(x, z, 0.4, 80);
      if (!spot) { this.ctx.hud.notify(t('fallRescue.failed'), 'bad'); return; }
      try { p.spawn(spot.x, spot.z); }
      catch (error) { p.spawn(departure.x, departure.z, departure.heading, departure.y, departure.bore); throw error; }
      this.ctx.rig.target.copy(p.pos); this.ctx.rig.snap();
      // Neodkladná péče a její přeprava jsou hrazeny z veřejného pojištění:
      // https://www.vzp.cz/poskytovatele/informace-pro-praxi/poradna/hrazena-preprava-pacientu-v-rezimu-tzv-neodkladne-pece
      this.ctx.hud.notify(t('fall.hospital'), 'good');
    }).catch(error => { console.error('fall rescue failed:', error); this.ctx.hud.notify(t('fallRescue.failed'), 'bad'); })
      .finally(() => { this.travelling = false; });
  }
}

import type { Waypoint } from '../activities/Activities';
import type { GameCtx } from '../core/ctx';
import { t } from '../i18n';
import { advanceCulturalWalk, KAMPA_WALK_STOPS } from './culturalWalkLogic';

export class CulturalWalk {
  private next = 0;
  private waypoint: Waypoint | null = null;

  constructor(
    private ctx: GameCtx,
    private nav: { getWaypoint(): Waypoint | null; setWaypoint(w: Waypoint | null): void },
  ) {}

  guide(): void {
    if (this.next === KAMPA_WALK_STOPS.length) this.next = 0;
    this.markStop();
  }

  private markStop(): void {
    const stop = KAMPA_WALK_STOPS[this.next];
    this.waypoint = { x: stop.x, z: stop.z, walk: true, keep: true, get label() { return t(`guide.kampa.name.${stop.id}`); } };
    this.nav.setWaypoint(this.waypoint);
  }

  pause(): void {
    if (this.waypoint && this.nav.getWaypoint() === this.waypoint) this.nav.setWaypoint(null);
    this.waypoint = null;
  }

  update(onFoot: boolean): void {
    if (!this.waypoint || this.nav.getWaypoint() !== this.waypoint) return;
    const next = advanceCulturalWalk(this.next, this.ctx.player.pos, onFoot);
    if (next === this.next) return;
    const { id } = KAMPA_WALK_STOPS[this.next];
    this.ctx.hud.notify(t(`guide.kampa.text.${id}`), 'info', 9000);
    this.next = next;
    if (next === KAMPA_WALK_STOPS.length) this.pause();
    else this.markStop();
  }

  page(): string {
    const finished = this.next === KAMPA_WALK_STOPS.length;
    const progress = finished ? t('guide.kampa.done') : t('guide.kampa.progress', { n: this.next, total: KAMPA_WALK_STOPS.length });
    const action = this.waypoint && this.nav.getWaypoint() === this.waypoint ? 'pause' : 'go';
    const control = t(action === 'pause' ? 'guide.kampa.pause' : finished ? 'guide.kampa.repeat' : 'guide.kampa.go');
    const stops = KAMPA_WALK_STOPS.map(({ id, source }) => {
      const name = t(`guide.kampa.name.${id}`);
      return `<li><details><summary>${name}</summary><p>${t(`guide.kampa.text.${id}`)}</p>
        ${id === 'channel' ? `<p>${t('guide.kampa.photo')}</p>` : ''}
        <a href="${source}" target="_blank" rel="noopener noreferrer">${t('guide.kampa.source', { name })}</a></details></li>`;
    }).join('');
    return `<section><h3>${t('guide.kampa.title')}</h3><p>${progress}</p>
      <button data-a="guide-kampa-${action}">${control}</button><ol>${stops}</ol></section>`;
  }
}

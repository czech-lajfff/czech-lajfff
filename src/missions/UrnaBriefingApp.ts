import type { GameCtx } from '../core/ctx';
import { t, type TKey } from '../i18n';
import type { PhoneApp } from '../ui/Phone';
import {
  confirmUrnaBriefing,
  newUrnaBriefing,
  reviewUrnaArea,
  URNA_BRIEFING_AREAS,
  type UrnaBriefingArea,
  type UrnaBriefingState,
} from './urnaBriefing';

export interface UrnaBriefingActions {
  canAccept(): boolean;
  accept(): boolean;
  status(): TKey | null;
  canCancel(): boolean;
  cancel(): void;
}

const areaLabels: Record<UrnaBriefingArea, TKey> = {
  entry: 'urna.area.entry',
  roomA: 'urna.area.roomA',
  corridor: 'urna.area.corridor',
  roomB: 'urna.area.roomB',
  exit: 'urna.area.exit',
  handover: 'urna.area.handover',
};

const areaDescriptions: Record<UrnaBriefingArea, TKey> = {
  entry: 'urna.area.entryDetail',
  roomA: 'urna.area.roomADetail',
  corridor: 'urna.area.corridorDetail',
  roomB: 'urna.area.roomBDetail',
  exit: 'urna.area.exitDetail',
  handover: 'urna.area.handoverDetail',
};

/** Fiktivní příprava na nenásilné cvičení; skutečné budovy ani postupy nezobrazuje. */
export class UrnaBriefingApp implements PhoneApp {
  readonly id = 'urna-briefing';
  readonly icon = '🗂️';
  private state: UrnaBriefingState = newUrnaBriefing();

  constructor(private readonly ctx: GameCtx, private readonly actions: UrnaBriefingActions) {}

  /** Další cvičení začíná novým plánem; průběh mise se z telefonu neukládá. */
  reset(): void { this.state = newUrnaBriefing(); }

  get label(): string { return t('phone.app.urna'); }

  open(): [string, string] { return this.page(); }

  act(action: string, value?: string): [string, string] | undefined {
    if (action === 'urna:area' && value) this.state = reviewUrnaArea(this.state, value);
    else if (action === 'urna:confirm' && this.canConfirm()) {
      const next = confirmUrnaBriefing(this.state);
      if (next !== this.state) {
        if (this.actions.accept()) this.state = next;
        else this.ctx.hud.notify(t('urna.unavailable'), 'info');
      }
    }
    else if (action === 'urna:cancel' && this.state.confirmed && this.actions.canCancel()) this.actions.cancel();
    else return;
    return this.page();
  }

  private canConfirm(): boolean {
    return this.ctx.canTravel && this.ctx.player.mode === 'foot' && this.actions.canAccept();
  }

  private page(): [string, string] {
    const reviewed = new Set(this.state.reviewed);
    const area = (id: UrnaBriefingArea, cls: string) => {
      const done = reviewed.has(id);
      return `<button class="urna-space ${cls}${done ? ' is-reviewed' : ''}" data-a="urna:area" data-v="${id}" aria-pressed="${done}">
        <span>${t(areaLabels[id])}</span>${done ? `<small>${t('urna.reviewed')}</small>` : ''}</button>`;
    };
    const details = URNA_BRIEFING_AREAS.filter(id => reviewed.has(id)).map(id =>
      `<li><b>${t(areaLabels[id])}</b> — ${t(areaDescriptions[id])}</li>`).join('');
    const canConfirm = this.state.reviewed.length === URNA_BRIEFING_AREAS.length && this.canConfirm() && !this.state.confirmed;
    const progress = t('urna.progress', { done: this.state.reviewed.length, total: URNA_BRIEFING_AREAS.length });
    const confirmText = this.state.confirmed ? t('urna.confirmed') : t('urna.confirm');
    const accessNote = !this.canConfirm() && !this.state.confirmed ? `<p class="urna-muted">${t(
      !this.ctx.canTravel || this.ctx.player.mode !== 'foot' ? 'urna.outdoorsOnly' : 'urna.unavailable')}
    </p>` : '';
    const missionStatus = this.state.confirmed ? this.actions.status() : null;
    const completion = this.state.confirmed && !missionStatus ? `<p class="urna-complete" role="status">${t('urna.done')}</p>` : '';
    const cancel = missionStatus && this.actions.canCancel()
      ? `<p class="urna-complete" role="status">${t(missionStatus)}</p><button data-a="urna:cancel">${t('urna.cancel')}</button>` : '';

    return [this.label, `<article class="urna-briefing">
      <p class="urna-disclaimer">${t('urna.fiction')}</p>
      <p>${t('urna.intro')}</p>
      <h3>${t('urna.plan')}</h3>
      <p class="urna-muted">${t('urna.planNote')}</p>
      <div class="urna-floorplan" role="group" aria-label="${t('urna.plan')}" aria-describedby="urna-progress">
        ${area('roomA', 'urna-room-a')}${area('corridor', 'urna-corridor')}${area('roomB', 'urna-room-b')}
        ${area('entry', 'urna-entry')}${area('exit', 'urna-exit')}${area('handover', 'urna-handover')}
      </div>
      <p id="urna-progress" class="urna-progress" role="status">${progress}</p>
      ${details ? `<ul class="urna-details">${details}</ul>` : `<p class="urna-muted">${t('urna.selectHint')}</p>`}
      <button data-a="urna:confirm" ${canConfirm ? '' : 'disabled'}>${confirmText}</button>
      ${accessNote}${cancel}${completion}
      <p class="urna-muted">${t('urna.noEffects')}</p>
    </article>`];
  }
}

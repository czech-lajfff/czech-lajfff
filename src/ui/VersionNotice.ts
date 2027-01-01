import { reloadPage } from '../core/reloadPage';
import { t } from '../i18n';
import { FAILURE_CHECK_MS, saveAndReload, VERSION_CHECK_MS, VersionCheck } from './versionCheck';

type Placement = {
  parent: HTMLElement;
  pause: boolean;
  canSave: boolean;
  afterTransit?: 'versionNotice.afterTram' | 'versionNotice.afterTransit';
};
interface VersionNoticeOptions {
  clientCommit: string;
  placement(): Placement | null;
  save(): boolean;
  intervalMs?: number;
  afterFailure?: boolean;
}

export class VersionNotice {
  private readonly check: VersionCheck;
  private readonly interval: number;
  private lastRead = -Infinity;
  private urgent: boolean;
  private timer = 0;
  private refreshing = 0;
  private request?: AbortController;
  private suspended = false;
  private available: string | null = null;
  private dismissed: string | null = null;
  private failure: 'save-failed' | 'reload-failed' | null = null;
  private reloading = false;
  private slot?: HTMLElement;
  private title?: HTMLElement;
  private description?: HTMLElement;
  private saveButton?: HTMLButtonElement;
  private laterButton?: HTMLButtonElement;
  private status?: HTMLElement;

  constructor(private readonly options: VersionNoticeOptions) {
    this.check = new VersionCheck(options.clientCommit);
    this.interval = options.intervalMs ?? VERSION_CHECK_MS;
    this.urgent = options.afterFailure ?? false;
    document.addEventListener('visibilitychange', this.visibility);
    this.visibility();
  }

  setSuspended(suspended: boolean): void {
    this.suspended = suspended;
    if (suspended) this.request?.abort();
    this.visibility();
  }

  checkAfterFailure(): void {
    this.urgent = true;
    void this.poll();
  }

  private visibility = (): void => {
    clearTimeout(this.timer);
    this.stopWatchingPlacement();
    this.refresh();
    if (this.suspended || document.hidden) return;
    this.watchPlacement();
    void this.poll();
  };

  private watchPlacement(): void {
    if (this.available && !this.refreshing) this.refreshing = window.setInterval(() => this.refresh(), 500);
  }

  private stopWatchingPlacement(): void {
    window.clearInterval(this.refreshing);
    this.refreshing = 0;
  }

  private async poll(): Promise<void> {
    if (this.request || this.suspended || document.hidden) return;
    clearTimeout(this.timer);
    const afterFailure = this.urgent;
    const now = performance.now();
    const remaining = (afterFailure ? FAILURE_CHECK_MS : this.interval) - (now - this.lastRead);
    if (remaining > 0) {
      this.timer = window.setTimeout(() => { void this.poll(); }, remaining);
      return;
    }
    this.lastRead = now;
    this.urgent = false;
    const request = this.request = new AbortController();
    let data: unknown = null;
    try {
      const response = await fetch(new URL('version.json', document.baseURI), {
        cache: 'no-store', signal: AbortSignal.any([request.signal, AbortSignal.timeout(8000)]),
      });
      if (response.ok) data = await response.json();
    } catch { /* Při nedostupné síti se hráči nic nehlásí. */ }
    this.request = undefined;
    if (request.signal.aborted) {
      this.lastRead = -Infinity;
      this.urgent ||= afterFailure;
      if (!this.suspended && !document.hidden) void this.poll();
      return;
    }
    if (this.suspended || document.hidden) return;
    const confirmed = afterFailure ? this.check.afterFailure(data) : this.check.observe(data);
    if (confirmed !== undefined && confirmed !== this.available) {
      this.available = confirmed;
      this.failure = null;
      if (confirmed === null) {
        this.dismissed = null;
        this.stopWatchingPlacement();
      }
      this.refresh();
      this.watchPlacement();
    }
    void this.poll();
  }

  private create(): HTMLElement {
    const slot = document.createElement('div');
    slot.id = 'version-update';
    const card = document.createElement('section');
    card.className = 'version-notice';
    card.setAttribute('aria-labelledby', 'version-update-title');
    this.title = document.createElement('strong');
    this.title.id = 'version-update-title';
    this.description = document.createElement('p');
    this.description.className = 'version-notice-description';
    this.status = document.createElement('p');
    this.status.setAttribute('role', 'status');
    const buttons = document.createElement('div');
    buttons.className = 'version-notice-actions';
    this.saveButton = document.createElement('button');
    this.saveButton.type = 'button';
    this.saveButton.className = 'primary';
    this.saveButton.dataset.versionAction = 'reload';
    this.saveButton.onclick = async () => {
      if (this.reloading) return;
      if (!this.options.placement()?.canSave) { this.refresh(); return; }
      this.failure = null;
      this.reloading = true;
      this.refresh();
      const result = await saveAndReload(this.options.save, reloadPage);
      if (result === 'reloading') return;
      this.reloading = false;
      this.failure = result;
      this.refresh();
    };
    this.laterButton = document.createElement('button');
    this.laterButton.type = 'button';
    this.laterButton.className = 'secondary';
    this.laterButton.dataset.versionAction = 'later';
    this.laterButton.onclick = () => { this.dismissed = this.available; this.refresh(); };
    buttons.append(this.saveButton, this.laterButton);
    card.append(this.title, this.description, buttons, this.status);
    slot.append(card);
    const fit = new ResizeObserver(() => {
      const room = getComputedStyle(slot).getPropertyValue('--version-fit').trim();
      if (slot.parentElement?.id === 'hud' && room === '1') {
        slot.parentElement.style.setProperty('--version-card-h', `${card.offsetHeight}px`);
      }
      this.fitInHud(slot, card);
    });
    fit.observe(slot);
    fit.observe(card);
    return slot;
  }

  private fitInHud(slot: HTMLElement, card: HTMLElement): void {
    if (slot.parentElement?.id !== 'hud' || getComputedStyle(slot).getPropertyValue('--version-fit').trim() !== '1') return;
    const room = slot.clientHeight;
    slot.dataset.fit = 'full';
    if (card.getBoundingClientRect().height <= room) return;
    slot.dataset.fit = 'compact';
    if (card.getBoundingClientRect().height > room) slot.dataset.fit = 'hidden';
  }

  private refresh(): void {
    const spot = !document.hidden && this.available ? this.options.placement() : null;
    if (!spot || (!spot.pause && this.dismissed === this.available)) {
      this.slot?.remove();
      return;
    }
    const slot = this.slot ??= this.create();
    const text = (element: HTMLElement, value: string) => {
      if (element.textContent !== value) element.textContent = value;
    };
    text(this.title!, t('versionNotice.title'));
    const description = spot.canSave ? 'versionNotice.saveFirst' : spot.afterTransit ?? 'versionNotice.manual';
    text(this.description!, t(description));
    text(this.saveButton!, t('versionNotice.reload'));
    text(this.laterButton!, t('versionNotice.later'));
    text(this.status!, this.failure === 'save-failed' ? t('versionNotice.failed')
      : this.failure === 'reload-failed' ? t('versionNotice.reloadFailed') : '');
    this.saveButton!.disabled = this.reloading;
    if (this.saveButton!.hidden === spot.canSave) this.saveButton!.hidden = !spot.canSave;
    const later = !spot.pause || this.dismissed !== this.available;
    if (this.laterButton!.hidden === later) this.laterButton!.hidden = !later;
    if (slot.parentElement !== spot.parent) {
      if (spot.pause) {
        const anchor = spot.parent.querySelector('[data-act="settings"]');
        if (anchor) anchor.before(slot);
        else spot.parent.append(slot);
      }
      else spot.parent.append(slot);
    }
  }
}

import { t } from '../i18n';
import { saveAndReload, VERSION_CHECK_MS, VersionCheck } from './versionCheck';

type Placement = { parent: HTMLElement; pause: boolean; canSave: boolean };
interface VersionNoticeOptions {
  clientCommit: string;
  placement(): Placement | null;
  save(): boolean;
  intervalMs?: number;
}

export class VersionNotice {
  private readonly check: VersionCheck;
  private readonly interval: number;
  private lastRead = -Infinity;
  private timer = 0;
  private refreshing = 0;
  private reading = false;
  private available: string | null = null;
  private dismissed: string | null = null;
  private failed = false;
  private slot?: HTMLElement;
  private title?: HTMLElement;
  private description?: HTMLElement;
  private saveButton?: HTMLButtonElement;
  private laterButton?: HTMLButtonElement;
  private status?: HTMLElement;

  constructor(private readonly options: VersionNoticeOptions) {
    this.check = new VersionCheck(options.clientCommit);
    this.interval = options.intervalMs ?? VERSION_CHECK_MS;
    document.addEventListener('visibilitychange', this.visibility);
    this.visibility();
  }

  private visibility = (): void => {
    clearTimeout(this.timer);
    this.stopWatchingPlacement();
    this.refresh();
    if (document.hidden) return;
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
    if (this.reading || document.hidden) return;
    const remaining = this.interval - (performance.now() - this.lastRead);
    if (remaining > 0) {
      this.timer = window.setTimeout(() => { void this.poll(); }, remaining);
      return;
    }
    this.lastRead = performance.now();
    this.reading = true;
    let data: unknown = null;
    try {
      const response = await fetch(new URL('version.json', document.baseURI), {
        cache: 'no-store', signal: AbortSignal.timeout(8000),
      });
      if (response.ok) data = await response.json();
    } catch { /* Při nedostupné síti se hráči nic nehlásí. */ }
    this.reading = false;
    if (document.hidden) return;
    const confirmed = this.check.observe(data);
    if (confirmed !== undefined && confirmed !== this.available) {
      this.available = confirmed;
      this.failed = false;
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
    this.status = document.createElement('p');
    this.status.setAttribute('role', 'status');
    const buttons = document.createElement('div');
    buttons.className = 'version-notice-actions';
    this.saveButton = document.createElement('button');
    this.saveButton.type = 'button';
    this.saveButton.className = 'primary';
    this.saveButton.dataset.versionAction = 'reload';
    this.saveButton.onclick = () => {
      if (!this.options.placement()?.canSave) { this.refresh(); return; }
      this.failed = !saveAndReload(this.options.save, () => location.reload());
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
    return slot;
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
    text(this.description!, t(spot.canSave ? 'versionNotice.saveFirst' : 'versionNotice.manual'));
    text(this.saveButton!, t('versionNotice.reload'));
    text(this.laterButton!, t('versionNotice.later'));
    text(this.status!, this.failed ? t('versionNotice.failed') : '');
    if (this.saveButton!.hidden === spot.canSave) this.saveButton!.hidden = !spot.canSave;
    const later = !spot.pause || this.dismissed !== this.available;
    if (this.laterButton!.hidden === later) this.laterButton!.hidden = !later;
    if (slot.parentElement !== spot.parent) {
      if (spot.pause) spot.parent.querySelector('[data-act="settings"]')?.before(slot);
      else spot.parent.append(slot);
    }
  }
}

// Aplikace telefonu pro společnou procházku (#1226): odkaz pro přátele, kdo je ve skupině, a pro správce odebrání a nový odkaz.
import type { PhoneApp } from '../ui/Phone';
import { escapeHtml } from '../ui/phoneHome';
import { tt } from './strings';

export interface GroupView {
  online: boolean;
  owner: boolean;
  /** odkaz pro přátele; null u krátkého kódu a bez spojení */
  link: string | null;
  people: { id: number; name: string; where: string }[];
}
export interface GroupActions {
  view(): GroupView;
  /** nový odkaz, s číslem člověka ho zároveň odebere */
  renew(remove?: number): void;
  copy(text: string): Promise<void>;
  /** opustí dočasnou relaci a otevře poslední uložený postup */
  goSolo(): void;
}

export class GroupApp implements PhoneApp {
  readonly id = 'spolu';
  readonly icon = '👥';
  readonly first = true;
  /** otevřená obrazovka: překresluje se, když se skupina změní */
  shown = false;
  private note = '';
  private asking: number | null = null;

  constructor(private readonly group: GroupActions, private readonly redraw: () => void) {}

  get label(): string { return tt('title'); }

  open(): [string, string] {
    this.shown = true;
    this.note = '';
    this.asking = null;
    return this.screen();
  }
  refresh(): [string, string] { return this.screen(); }
  close(): void { this.shown = false; }

  act(a: string, v?: string): [string, string] | void {
    if (a === 'spolu-solo') { this.group.goSolo(); return this.screen(); }
    if (a === 'spolu-copy') {
      const { link } = this.group.view();
      if (link) void this.group.copy(link).then(() => this.say(tt('copied')), () => this.say(tt('copyFailed')));
      return this.screen();
    }
    if (a === 'spolu-ask') this.asking = Number(v);
    else if (a === 'spolu-keep') this.asking = null;
    else if (a === 'spolu-remove' || a === 'spolu-renew') {
      this.group.renew(a === 'spolu-remove' ? Number(v) : undefined);
      this.asking = null;
      this.note = tt('renewed');
    } else return undefined;
    return this.screen();
  }

  private say(note: string): void {
    this.note = note;
    if (this.shown) this.redraw();
  }

  private screen(): [string, string] {
    const { online, owner, link, people } = this.group.view(), title = tt('title');
    const button = (a: string, text: string, v?: number, danger = false) =>
      `<button data-a="${a}"${v === undefined ? '' : ` data-v="${v}"`}${danger ? ' class="danger"' : ''}>${text}</button>`;
    if (!online) return [title, `<div class="phone-text">${tt('offline')} ${tt('solo')}</div><div class="row phone-confirm">${
      button('spolu-solo', tt('goSolo'))}</div><p>${tt('goSoloHint')}</p>`];
    const asked = owner ? people.find((p) => p.id === this.asking) : undefined;
    if (asked) {
      return [title, `<p>${tt('removeAsk', { name: escapeHtml(asked.name) })}</p><div class="row phone-confirm">${
        button('spolu-keep', tt('keep'))}${button('spolu-remove', tt('remove'), asked.id, true)}</div>`];
    }
    const rows = people.map((p) => `<div class="row"><span>${escapeHtml(p.name)}<br><small>${escapeHtml(p.where)}</small></span>${
      owner ? button('spolu-ask', tt('remove'), p.id) : ''}</div>`).join('');
    const invite = link
      ? `<div class="phone-text">${tt('linkHint')}</div><div class="row phone-confirm">${button('spolu-copy', tt('copy'))}${owner ? button('spolu-renew', tt('renew')) : ''}</div>`
      : `<div class="phone-text">${tt('localOnly')}</div>`;
    return [title, `${rows || `<p>${tt('alone')}</p>`}${invite}<p role="status">${escapeHtml(this.note)}</p>`];
  }
}

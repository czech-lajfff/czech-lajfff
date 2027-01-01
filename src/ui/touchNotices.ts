const obstacles = [
  '#touch button', '.touch-stick-base', '#hud-mission', '#first-start',
  '#hud-now', '#hud-vitals', '#hud-prompt.show', '#nav-panel:not(.hidden)',
  '#mini-frame', '#hud-ride', '#hud-speedometer', '#hud-exercise', '#hud-sport',
  '#hud-run', '#hud-auto', '#hud-basketball', '#hud-police-control', '#hud-wanted',
  '#hud-fight', '#stream-status', '#version-update', '#perf-prompt', '#ride-bar',
  '#bird-hud', '#drone-hud', '#flight-hud', '#flood-panel', '#god-panel-button', '.hero-hud',
].join(', ');

type Rect = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;

export function updateNoticeOverflow(text: HTMLElement): void {
  const end = text.scrollHeight - text.clientHeight;
  text.toggleAttribute('data-scrollable', end > 1);
  text.toggleAttribute('data-more-below', end - text.scrollTop > 1);
  if (end > 1) {
    if (text.tabIndex !== 0) text.tabIndex = 0;
  } else text.removeAttribute('tabindex');
}

/** Najde volný obdélník vymezený hranami viditelných panelů a ovládání. */
function freeSpace(blocked: Rect[], screen: Rect): Rect | undefined {
  const edges = [...new Set([screen.top, screen.bottom, ...blocked.flatMap(b => [b.top, b.bottom])])].sort((a, b) => a - b);
  const spans = [...blocked.sort((a, b) => a.left - b.left), screen];
  const maxHeight = Math.min(132, (screen.bottom - screen.top) * .3);
  const center = (screen.left + screen.right) / 2;
  let best: Rect | undefined, bestScore = -Infinity;
  for (const top of edges) {
    for (const edge of edges) {
      const bottom = Math.min(edge, top + maxHeight);
      if (bottom - top < 48) continue;
      let left = screen.left;
      for (const span of spans) {
        if (span !== screen && (span.top >= bottom || span.bottom <= top)) continue;
        const right = span === screen ? screen.right : span.left;
        const width = Math.min(300, right - left);
        if (width >= 132) {
          const x = Math.max(left, Math.min(center - width / 2, right - width));
          const score = width * (bottom - top) - 24 * Math.abs(top - (screen.top + 84)) - 12 * Math.abs(x + width / 2 - center);
          if (score > bestScore) { best = { left: x, right: x + width, top, bottom }; bestScore = score; }
        }
        left = Math.max(left, span.right);
      }
      if (edge >= top + maxHeight) break;
    }
  }
  return best;
}

export class TouchNotices {
  private observing = false;
  private observer?: ResizeObserver;
  private frame = 0;

  constructor(private readonly box: HTMLElement) {}

  update(compact: boolean): void {
    // Rada k první jízdě už má vlastní polohu nad páčkou.
    const active = compact && !!this.box.firstElementChild
      && !this.box.firstElementChild.matches('[data-source="car-controls"]');
    if (active === this.observing) {
      if (active) this.schedule();
      return;
    }
    this.observing = active;
    this.box.toggleAttribute('data-touch-layout', active);
    if (active) {
      this.observer ??= new ResizeObserver(() => this.schedule());
      this.box.setAttribute('data-touch-unplaced', '');
      window.addEventListener('resize', this.schedule);
      this.schedule();
    } else {
      this.observer?.disconnect();
      window.removeEventListener('resize', this.schedule);
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.box.removeAttribute('data-touch-unplaced');
      for (const name of ['--notice-x', '--notice-y', '--notice-width', '--notice-height']) this.box.style.removeProperty(name);
      for (const text of this.box.querySelectorAll('[data-scrollable]')) {
        text.removeAttribute('data-scrollable');
        text.removeAttribute('data-more-below');
        text.removeAttribute('tabindex');
      }
    }
  }

  private schedule = (): void => {
    if (this.frame || !this.observing) return;
    this.frame = requestAnimationFrame(() => { this.frame = 0; this.place(); });
  };

  private place(): void {
    const screen = { left: 8, right: innerWidth - 8, top: 8, bottom: innerHeight - 8 };
    const blocked: Rect[] = [];
    for (const el of document.querySelectorAll(obstacles)) {
      this.observer?.observe(el, { box: 'border-box' });
      if (!el.checkVisibility({ visibilityProperty: true }) || el.matches('#hud-mission:empty')) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const rect = {
        left: Math.max(screen.left, Math.floor(r.left) - 5), right: Math.min(screen.right, Math.ceil(r.right) + 5),
        top: Math.max(screen.top, Math.floor(r.top) - 5), bottom: Math.min(screen.bottom, Math.ceil(r.bottom) + 5),
      };
      if (rect.left < rect.right && rect.top < rect.bottom) blocked.push(rect);
    }
    const box = freeSpace(blocked, screen);
    this.box.toggleAttribute('data-touch-unplaced', !box);
    if (!box) return;
    const set = (name: string, value: number) => {
      const px = `${value}px`;
      if (this.box.style.getPropertyValue(name) !== px) this.box.style.setProperty(name, px);
    };
    set('--notice-x', box.left);
    set('--notice-y', box.top);
    set('--notice-width', box.right - box.left);
    set('--notice-height', box.bottom - box.top);
    const text = this.box.firstElementChild?.lastElementChild;
    if (text instanceof HTMLElement) updateNoticeOverflow(text);
  }
}

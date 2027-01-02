const obstacles = [
  '#touch button', '.touch-stick-base', '#hud-mission', '#first-start',
  '#hud-now', '#hud-vitals', '#hud-prompt.show', '#nav-panel:not(.hidden)',
  '#mini-frame', '#minimap', '#hud-place', '#hud-help', '#hud-captions:not([hidden])', '#hud-ride', '#hud-speedometer', '#hud-exercise', '#hud-sport',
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

/** Delší než dva řádky: s klávesnicí se takové oznámení ukazuje samo. */
export function tallNotice(notice: Element): boolean {
  const text = notice.lastElementChild;
  return !!text && text.scrollHeight > 2.5 * parseFloat(getComputedStyle(text).lineHeight);
}

/**
 * Místo pro celé oznámení: napřed obvyklých 300 px, pak každá šířka, jakou mezi překážkami skutečně je
 * (nejvýš 420 px, od širších s méně řádky). `heightAt` vrací výšku oznámení při dané šířce;
 * bez místa počká ve frontě a nestárne.
 */
export function wholeSpace(blocked: Rect[], screen: Rect, heightAt: (width: number) => number): Rect | undefined {
  const lefts = [screen.left, ...blocked.map(b => b.right)], rights = [screen.right, ...blocked.map(b => b.left)];
  const strips = lefts.flatMap(left => rights.map(right => Math.min(420, right - left))).filter(width => width >= 132);
  for (const width of new Set([Math.min(300, screen.right - screen.left), ...strips.sort((a, b) => b - a)])) {
    // bez místa ani pro jeden řádek se výška neměří
    if (!freeSpace([...blocked], screen, 48, width, width)) continue;
    const box = freeSpace([...blocked], screen, Math.max(48, heightAt(width)), width, width);
    if (box) return box;
  }
  return undefined;
}

/** Najde volný obdélník vymezený hranami viditelných panelů a ovládání. */
export function freeSpace(blocked: Rect[], screen: Rect, minHeight = 48, minWidth = 132, maxWidth = 300): Rect | undefined {
  const edges = [...new Set([screen.top, screen.bottom, ...blocked.flatMap(b => [b.top, b.bottom])])].sort((a, b) => a - b);
  const spans = [...blocked.sort((a, b) => a.left - b.left), screen];
  const maxHeight = Math.max(minHeight, Math.min(132, (screen.bottom - screen.top) * .3));
  const center = (screen.left + screen.right) / 2;
  let best: Rect | undefined, bestScore = -Infinity;
  for (const top of edges) {
    for (const edge of edges) {
      const bottom = Math.min(edge, top + maxHeight);
      if (bottom - top < minHeight) continue;
      let left = screen.left;
      for (const span of spans) {
        if (span !== screen && (span.top >= bottom || span.bottom <= top)) continue;
        const right = span === screen ? screen.right : span.left;
        const width = Math.min(maxWidth, right - left);
        if (width >= minWidth) {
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

  /** S klávesnicí text posouvat nejde, takže se nezkracuje: místo musí pojmout celé první oznámení. */
  private wholeNoticeSpace(blocked: Rect[], screen: Rect): Rect | undefined {
    const first = this.box.firstElementChild;
    if (!(first instanceof HTMLElement)) return freeSpace(blocked, screen);
    // výška z minulého umístění by měření zmáčkla
    this.box.style.setProperty('--notice-height', `${screen.bottom - screen.top}px`);
    return wholeSpace(blocked, screen, width => {
      this.box.style.setProperty('--notice-width', `${width}px`);
      return first.offsetHeight;
    });
  }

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
    const box = document.body.classList.contains('touch') ? freeSpace(blocked, screen) : this.wholeNoticeSpace(blocked, screen);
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
    // posouvat prstem jde jen na dotyku, s klávesnicí se místo hledá pro celý text
    if (text instanceof HTMLElement && document.body.classList.contains('touch')) updateNoticeOverflow(text);
  }
}

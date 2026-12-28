// Editor postavy hráče (C3b #68, #1603): záložky postava, obličej, vlasy, oblečení a doplňky s náhledem skutečné postavy.
// Dostupný z úvodní obrazovky i z pauzy. Každá změna se hned promítne do hráče a uloží (Game: nastavení, při uložení hry
// i save); zpět, znovu a návrat k podobě z otevření drží `LookHistory`. Nabídne se jen to, co jde k tělu a ke zbytku oblečení.
import {
  BOTTOM_COLORS, CAREER_UNIFORMS, DEFAULT_LOOK, HAIR_COLORS, hairFor, hexCss, lookPalette, PLAYER_BODIES, randomLook, sameLook, sanitizeLook, SENIOR_HAIR, SHOE_COLORS, SKIN_TONES,
  TOP_COLORS, withBody, type CareerUniform, type PlayerLook,
} from '../player/playerLook';
import {
  BAG_COLORS, BAGS, BEARDS, bottomsFor, EYE_COLORS, footwearFor, FRONTS, GLASSES, headsFor, KNIT_COLORS, outfitOf, patternsFor, SOCK_COLORS, SOCKS,
  bareHead, STRAW_COLORS, topColorsFor, TOPS, UNDER_COLORS, UNDERS, withBottom, withPieces, changeTop, type Bottom, type HiddenBottom, type PlayerPieces, type Top,
} from '../player/playerWear';
import { OUTFITS, saveOutfit, wearOutfit, type OutfitId, type Outfits } from '../player/outfits';
import { LookHistory } from '../player/lookHistory';
import { heightCm, readTraits, traitFits, traitRange, withTrait, type Trait } from '../player/playerTraits';
import { fmtNum, t, type TKey } from '../i18n';
import { irisColor } from '../people/iris';
import { lightPlayer, ultraPeople } from '../people/ultra/ultraFlag';
import { focusFirst } from './a11y';
import { iconSvg, type IconName } from './icons';
import { overlay } from './Menus';
import { LookPreview } from './LookPreview';
import type { LookFocus } from './lookView';
import { CAREER_UNIFORM_RANK, careerUniformUnlocked, personalClothes, reconcileCareerUniform, wearCareerUniform,
  type UniformRanks } from '../player/careerUniforms';

const uniformLabels: Readonly<Record<CareerUniform, TKey>> = {
  'tram-summer': 'look.uniform.tramSummer', 'tram-winter': 'look.uniform.tramWinter',
  'ems-duty': 'look.uniform.ems', 'police-duty': 'look.uniform.police',
};

const TABS = ['body', 'face', 'hair', 'clothes', 'extras'] as const;
type Tab = (typeof TABS)[number];
const TAB_FOCUS: Record<Tab, LookFocus> = { body: 'body', face: 'face', hair: 'hair', clothes: 'body', extras: 'head' };

/** jedna volba editoru; `key` je zároveň `data-k` v DOM */
interface Row {
  key: string;
  label: TKey;
  focus: LookFocus;
  /** jen vzorky barev */
  colors?: boolean;
  options: { value: string; text: string; css?: string }[];
  /** posuvník místo tlačítek: meze a popis hodnoty */
  slider?: { min: number; max: number; text: (l: PlayerLook) => string };
  value: string;
  set: (value: string) => PlayerLook;
}
interface Section { title?: TKey; rows: Row[] }

export class LookMenu {
  private el = overlay('look-menu');
  open = false;
  private onClose: (() => void) | null = null;
  private preview: LookPreview | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private history = new LookHistory(DEFAULT_LOOK);
  private tab: Tab = 'body';
  private waiting = false;
  private stripObserver?: ResizeObserver;
  /** barvu vlasů vybral hráč: změna těla ji nechá */
  private ownHair = false;
  /** sukně nebo kraťasy, které zakryla vyzkoušená bunda */
  private hidden?: HiddenBottom;
  /** poslední poloha posuvníku, která ještě není na postavě: podrobná postava se nestaví při každém pohybu */
  private pending: { row: Row; value: string; timer: number } | null = null;

  constructor(private get: () => PlayerLook, private set: (l: PlayerLook) => void, private careerRanks: () => UniformRanks,
    private wardrobe: { get: () => Outfits | undefined; set: (o: Outfits) => void },
    /** co má postava venku na sobě (v zimě se výchozí vzhled obléká jinak, než ukazuje editor) */
    private worn: () => PlayerLook = get,
    /** prošel poslední zápis do úložiště? */
    private stored: () => boolean = () => true) {
    // klepnutí jinam nesmí předběhnout poslední pohyb posuvníku
    this.el.addEventListener('click', () => this.flush(), true);
  }

  /** `tab` = záložka, na které se otevře (skříň rovnou na oblečení) */
  show(onClose?: () => void, tab?: Tab): void {
    if (this.open) return;
    if (tab) this.tab = tab;
    this.open = true;
    this.onClose = onClose ?? null;
    const ranks = this.careerRanks();
    const current = this.get(), look = reconcileCareerUniform(current, ranks);
    if (look !== current) this.set(look);
    this.history = new LookHistory(look);
    this.hidden = undefined;
    this.ownHair ||= look.hairColor !== DEFAULT_LOOK.hairColor && look.hairColor !== SENIOR_HAIR;
    this.render();
    this.el.classList.remove('hidden');
    focusFirst(this.el);
    this.preview!.focus(TAB_FOCUS[this.tab]);
    this.preview!.start(this.posed(look), ranks);
    // Esc zavře menu dřív, než ho uvidí hra (Input poslouchá na window ve fázi probublávání)
    window.addEventListener('keydown', this.onKey, true);
  }

  close(): void {
    if (!this.open) return;
    this.flush();
    this.open = false;
    window.removeEventListener('keydown', this.onKey, true);
    this.stripObserver?.disconnect();
    this.el.classList.add('hidden');
    // plátno musí ze stránky dřív, než náhled pustí svůj kontext WebGL
    this.el.innerHTML = '';
    this.preview?.stop();
    const cb = this.onClose;
    this.onClose = null;
    cb?.();
  }

  /** po přepnutí jazyka překreslit, je-li otevřené */
  refresh(): void {
    if (!this.open) return;
    this.flush();
    this.preview?.update(this.posed(this.get()), this.careerRanks());
    this.render();
  }

  private onKey = (e: KeyboardEvent): void => {
    const step = (e.ctrlKey || e.metaKey) && !e.altKey ? (e.key.toLowerCase() === 'z' ? (e.shiftKey ? 'redo' : 'undo') : e.key.toLowerCase() === 'y' ? 'redo' : null) : null;
    if (e.code !== 'Escape' && !step) return;
    e.stopPropagation();
    e.preventDefault();
    if (step) this.step(step);
    else this.close();
  };

  /** Podoba do náhledu: při úpravě vlasů je hlava odkrytá, aby byl účes vidět. */
  private posed(l: PlayerLook): PlayerLook { return this.tab === 'hair' ? bareHead(l) : l; }

  private change(l: PlayerLook): void {
    this.flush();
    const before = this.get(), next = sanitizeLook(l);
    if (sameLook(before, next)) return;
    this.history.push(before, next);
    this.wear(next);
  }

  /** pohyb posuvníkem: hodnotu ukáže hned, postavu převlékne po krátké pauze */
  private slide(row: Row, value: string): void {
    if (this.pending) { clearTimeout(this.pending.timer); if (this.pending.row.key !== row.key) this.flush(); }
    this.pending = { row, value, timer: window.setTimeout(() => this.flush(), 140) };
    const out = this.el.querySelector(`[data-out="${row.key}"]`), input = this.el.querySelector(`input[data-k="${row.key}"]`), text = row.slider!.text(row.set(value));
    if (out) out.textContent = text;
    input?.setAttribute('aria-valuetext', text);
  }
  private flush(): void {
    const p = this.pending;
    if (!p) return;
    clearTimeout(p.timer);
    this.pending = null;
    const before = this.get(), next = sanitizeLook(p.row.set(p.value));
    this.history.push(before, next, p.row.key, performance.now());
    this.set(next);
    this.sayStored();
    this.preview?.update(this.posed(next), this.careerRanks());
    this.syncActions();
  }

  /** celá jiná podoba: schovaný spodek patřil té předchozí */
  private replace(l: PlayerLook): void {
    this.hidden = undefined;
    this.change(l);
  }

  private step(way: 'undo' | 'redo'): void {
    this.flush();
    this.hidden = undefined;
    const l = this.history[way](this.get());
    // uložená hodnost se mezitím mohla změnit
    if (l) this.wear(reconcileCareerUniform(l, this.careerRanks()));
  }

  private wear(l: PlayerLook): void {
    this.set(l);
    this.sayStored();
    this.preview?.update(this.posed(l), this.careerRanks());
    this.renderControls();
    this.syncActions();
  }

  private render(): void {
    const icon = (act: string, name: IconName, label: TKey) => `<button type="button" class="secondary look-icon" data-act="${act}" aria-label="${t(label)}" title="${t(label)}">${iconSvg(name)}</button>`;
    this.el.innerHTML = `<div class="menu-panel look-panel" role="dialog" aria-modal="true" aria-label="${t('look.title')}">
      <h2>${t('look.title')}</h2>
      <div class="look-tabs" role="tablist" aria-label="${t('look.tabs')}">
        ${TABS.map((tab) => `<button type="button" role="tab" id="look-tab-${tab}" data-tab="${tab}" aria-controls="look-controls">${t(`look.tab.${tab}`)}</button>`).join('')}
      </div>
      <div class="look-controls" id="look-controls" role="tabpanel"></div>
      <div class="look-preview">
        <p class="look-busy" role="status"></p>
        <p class="look-stored" role="status"></p>
        <div class="look-view">
          ${icon('turn-left', 'turnLeft', 'look.view.left')}${icon('turn-right', 'turnRight', 'look.view.right')}${icon('zoom-in', 'plus', 'look.view.in')}${icon('zoom-out', 'minus', 'look.view.out')}
        </div>
      </div>
      <p class="menu-hint">${t('look.hint')}</p>
      <div class="menu-buttons">
        <span class="look-left">
          <button type="button" class="secondary" data-act="undo">${t('look.undo')}</button>
          <button type="button" class="secondary" data-act="redo">${t('look.redo')}</button>
          <button type="button" class="secondary" data-act="random">${t('look.random')}</button>
          <button type="button" class="secondary" data-act="saved">${t('look.saved')}</button>
        </span>
        <button type="button" data-act="close">${t(document.body.classList.contains('touch') ? 'look.done.touch' : 'look.done')}</button>
      </div>
    </div>`;
    // canvas náhledu přežije překreslení (renderer se nevytváří znovu)
    if (!this.canvas) {
      this.canvas = document.createElement('canvas');
      this.canvas.className = 'look-canvas';
      this.canvas.setAttribute('role', 'img');
    }
    this.canvas.setAttribute('aria-label', t('look.preview'));
    this.el.querySelector('.look-preview')!.prepend(this.canvas);
    this.preview ??= new LookPreview(this.canvas, (on) => this.showBusy(on));
    this.waiting = false;
    const view = this.preview;
    const act: Record<string, () => void> = {
      undo: () => this.step('undo'), redo: () => this.step('redo'),
      random: () => { this.ownHair = true; this.replace(randomLook()); }, saved: () => this.replace(this.history.saved), close: () => this.close(),
      'turn-left': () => view.turnBy(-Math.PI / 4), 'turn-right': () => view.turnBy(Math.PI / 4), 'zoom-in': () => view.zoomBy(0.8), 'zoom-out': () => view.zoomBy(1.25),
    };
    this.el.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) => { b.onclick = act[b.dataset.act!]; });
    this.el.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => { b.onclick = () => this.select(b.dataset.tab as Tab); });
    this.renderControls();
    this.syncActions();
    this.watchStrips();
  }

  /** Na dotyku naznačit pokračování jen na straně, kde opravdu zbývají další volby. */
  private watchStrips(): void {
    this.stripObserver?.disconnect();
    if (!document.body.classList.contains('touch')) return;
    this.stripObserver = new ResizeObserver(entries => {
      const rows = new Set(entries.map(({ target }) =>
        target.closest<HTMLElement>('.look-tabs, .look-left')!));
      for (const row of rows) {
        const active = row.querySelector<HTMLElement>('[aria-selected=true], :focus');
        if (active) this.reveal(active);
        this.fadeEdges(row);
      }
    });
    this.el.querySelectorAll<HTMLElement>('.look-tabs, .look-left').forEach(row => {
      row.onscroll = () => this.fadeEdges(row);
      for (const button of row.querySelectorAll('button')) {
        // Při zvětšení písma se šířka tlačítek mění i v řadě pevné velikosti.
        this.stripObserver!.observe(button);
        button.onfocus = () => { if (button.matches(':focus-visible')) this.reveal(button); };
        button.addEventListener('click', () => this.reveal(button));
      }
      this.stripObserver!.observe(row);
    });
  }

  private fadeEdges(row: HTMLElement): void {
    row.classList.toggle('more-left', row.scrollLeft > 1);
    row.classList.toggle('more-right', row.scrollWidth - row.clientWidth - row.scrollLeft > 1);
  }

  private reveal(button: HTMLElement): void {
    const row = button.parentElement!;
    const box = row.getBoundingClientRect(), item = button.getBoundingClientRect();
    // Posunout jen řadu, nikoli celý editor. Na okraji ponechat místo pro přechod.
    if (item.left < box.left + 16) row.scrollLeft += item.left - box.left - 16;
    else if (item.right > box.right - 16) row.scrollLeft += item.right - box.right + 16;
  }

  /** potvrzení uložené sady: prvek je mimo překreslované volby, aby ho čtečka ohlásila; zmizí s další změnou */
  private say(text: string): void {
    const el = this.el.querySelector('.look-stored');
    if (el) el.textContent = text;
  }

  /** po zápisu: potvrzení, nebo varování, že prohlížeč nic neuložil */
  private sayStored(ok = ''): void { this.say(this.stored() ? ok : t('look.notStored')); }

  private showBusy(on: boolean): void {
    if (on === this.waiting) return;
    this.waiting = on;
    const el = this.el.querySelector('.look-busy');
    if (el) el.textContent = on ? t('look.busy') : '';
  }

  private select(tab: Tab): void {
    this.say('');
    this.flush();
    const l = this.get(), before = this.posed(l);
    this.tab = tab;
    const after = this.posed(l);
    if (!sameLook(before, after)) this.preview?.update(after, this.careerRanks());
    this.preview?.focus(TAB_FOCUS[tab]);
    this.renderControls();
    this.el.querySelector('.look-controls')!.scrollTop = 0;
  }

  /** tlačítka kroků: nedostupné zůstává v pořadí klávesnice, aby se fokus po posledním kroku neztratil */
  private syncActions(): void {
    const off: Record<string, boolean> = { undo: !this.history.canUndo, redo: !this.history.canRedo, saved: sameLook(this.get(), this.history.saved) };
    for (const [act, on] of Object.entries(off)) this.el.querySelector(`[data-act="${act}"]`)?.setAttribute('aria-disabled', String(on));
  }

  private sections(): Section[] {
    // barva očí, kterou postava má bez ruční volby: v nabídce je vždy a je zvýrazněná
    const l = this.get(), o = outfitOf(l), iris = irisColor(lookPalette(l));
    const text = (group: string, v: string) => t(`look.${group}.${v}` as TKey);
    const pick = (key: string, label: TKey, focus: LookFocus, group: string, list: readonly string[], value: string, set: Row['set']): Row => ({ key, label, focus, value, set, options: list.map((v) => ({ value: v, text: text(group, v) })) });
    /** `none` = i volba bez kusu (−1) */
    const tint = (key: string, label: TKey, focus: LookFocus, list: readonly number[], value: number, set: (c: number) => PlayerLook, none = false): Row => {
      // vlastní barva (tričko z obchodu) se přidá jako další vzorek
      const all = value < 0 || list.includes(value) ? list : [...list, value];
      return {
        key, label, focus, colors: true, value: String(value), set: (v) => set(Number(v)),
        options: [...(none ? [{ value: '-1', text: t('look.none') }] : []), ...all.map((c, i) => ({ value: String(c), text: t('look.shade', { name: t(label), n: i + 1, all: all.length }), css: hexCss(c) }))],
      };
    };
    // změna oblečení svlékne stejnokroj, ostatní volby ho nechají
    const own = (f: (l: PlayerLook) => PlayerLook) => f(personalClothes(this.get()));
    const piece = (change: PlayerPieces) => own((p) => withPieces(p, change));
    const slide = (k: Trait, focus: LookFocus, value = (n: number, _l: PlayerLook) => (n > 0 ? '+' : '') + fmtNum(n)): Row[] => {
      if (!traitFits(l, k)) return [];
      const [min, max] = traitRange(k);
      return [{ key: k, label: `look.trait.${k}` as TKey, focus, options: [], value: String(readTraits(l.traits)[k]), set: (v) => ({ ...this.get(), traits: withTrait(this.get().traits, k, Number(v)) }),
        slider: { min, max, text: (n) => value(readTraits(n.traits)[k], n) } }];
    };
    const opt = <T extends string>(v: string) => (v === 'none' ? undefined : v as T);
    switch (this.tab) {
      case 'body': return [{ rows: [pick('body', 'look.body', 'body', 'body', PLAYER_BODIES, l.body, (v) => { this.hidden = undefined; return withBody(this.get(), v, this.ownHair); }), ...slide('stature', 'body', (_n, p) => t('look.cm', { n: fmtNum(heightCm(p)) })), ...slide('build', 'body', (n) => t(n < -3 ? 'look.build.slim' : n > 3 ? 'look.build.strong' : 'look.build.medium'))] }];
      case 'face': return [{ rows: [
        tint('skin', 'look.color.skin', 'face', SKIN_TONES, l.skin, (skin) => ({ ...this.get(), skin })),
        tint('eyes', 'look.color.eyes', 'face', EYE_COLORS.includes(iris) ? EYE_COLORS : [...EYE_COLORS, iris], l.eyes ?? iris, (eyes) => ({ ...this.get(), eyes })),
        ...(hairFor(l.body).includes('shaved') ? [pick('beard', 'look.beard', 'face', 'beard', ['none', ...BEARDS], l.beard ?? 'none', (v) => ({ ...this.get(), beard: opt(v) }))] : []),
        ...slide('age', 'face'),
      ] },
      { title: 'look.section.shape', rows: (['width', 'height', 'jaw', 'chin', 'cheeks'] as const).flatMap((k) => slide(k, 'face')) },
      { title: 'look.section.nose', rows: (['nose', 'noseWidth', 'noseLength'] as const).flatMap((k) => slide(k, 'face')) },
      { title: 'look.section.eyes', rows: (['brows', 'lids', 'lips'] as const).flatMap((k) => slide(k, 'face')) }];
      case 'hair': return [{ rows: [
        pick('hair', 'look.hair', 'hair', 'hair', hairFor(l.body), l.hair, (v) => ({ ...this.get(), hair: v as PlayerLook['hair'] })),
        tint('hairColor', 'look.color.hair', 'hair', HAIR_COLORS, l.hairColor, (hairColor) => { this.ownHair = true; return { ...this.get(), hairColor }; }),
        ...slide('volume', 'hair'), ...slide('recede', 'hair'),
      ] }];
      case 'clothes': {
        const patterns = patternsFor(l), skirt = l.cut === 'skirt', under = o.outer && !o.closed;
        return [
          { title: 'look.section.top', rows: [
            pick('kind', 'look.kind', 'top', 'top', TOPS, o.top, (v) => own((p) => { const next = changeTop(p, v as Top, this.hidden); this.hidden = next.hidden; return next.look; })),
            tint('top', 'look.color', 'top', topColorsFor(l, TOP_COLORS), l.top, (top) => own((p) => ({ ...p, top }))),
            ...(patterns.length ? [pick('pattern', 'look.pattern', 'top', 'pattern', patterns, o.pattern, (v) => piece({ pattern: v as PlayerPieces['pattern'] }))] : []),
            ...(o.outer ? [pick('front', 'look.front', 'top', 'front', FRONTS, o.closed ? 'closed' : 'open', (v) => piece({ front: v as PlayerPieces['front'] }))] : []),
          ] },
          ...(under ? [{ title: 'look.section.under' as TKey, rows: [
            pick('under', 'look.kind', 'top', 'under', UNDERS, o.under.kind, (v) => piece({ under: v as PlayerPieces['under'] })),
            tint('underColor', 'look.color', 'top', UNDER_COLORS, o.under.color, (underColor) => piece({ under: o.under.kind, underColor })),
            ...(o.under.kind === 'turtleneck' ? [] : [pick('underPattern', 'look.pattern', 'top', 'pattern', ['plain', 'stripe', 'check'], o.under.pattern, (v) => piece({ under: o.under.kind, underPattern: v as PlayerPieces['underPattern'] }))]),
          ] }] : []),
          { title: 'look.section.bottom', rows: [
            pick('bottomKind', 'look.kind', 'legs', 'bottom', bottomsFor(l), o.bottom, (v) => own((p) => { this.hidden = undefined; return withBottom(p, v as Bottom); })),
            tint('bottom', 'look.color', 'legs', BOTTOM_COLORS, l.bottom, (bottom) => own((p) => ({ ...p, bottom }))),
            ...(skirt ? [pick('legs', 'look.tights', 'legs', 'tights', ['covered', 'bare'], l.legs, (v) => own((p) => ({ ...p, legs: v as PlayerLook['legs'] })))] : []),
          ] },
          { title: 'look.section.shoes', rows: [
            pick('footwear', 'look.kind', 'feet', 'footwear', footwearFor(l), o.shoes, (v) => piece({ footwear: v as PlayerPieces['footwear'] })),
            tint('shoes', 'look.color', 'feet', SHOE_COLORS, l.shoes, (shoes) => own((p) => ({ ...p, shoes }))),
            ...(o.bare && o.shoes !== 'sandal' ? [pick('sock', 'look.sock', 'feet', 'sock', SOCKS, o.sock, (v) => piece({ sock: v as PlayerPieces['sock'] }))] : []),
            ...(o.bare && o.sock !== 'none' ? [tint('sockColor', 'look.color.sock', 'feet', SOCK_COLORS, o.sockColor, (sockColor) => piece({ sockColor }))] : []),
          ] },
        ];
      }
      case 'extras': return [{ rows: [
        pick('head', 'look.head', 'head', 'head', ['none', ...headsFor(l)], o.head ?? 'none', (v) => piece({ head: v as PlayerPieces['head'], ...(v === 'straw' && o.head !== 'straw' && { headColor: STRAW_COLORS[0] }) })),
        // kapuce má barvu bundy
        ...(o.head && o.head !== 'hood' && o.head !== 'parka' ? [tint('headColor', 'look.color.head', 'head', o.head === 'straw' ? STRAW_COLORS : KNIT_COLORS, o.headColor, (headColor) => piece({ headColor }))] : []),
        pick('glasses', 'look.glasses', 'face', 'glasses', ['none', ...GLASSES], l.glasses ?? 'none', (v) => ({ ...this.get(), glasses: opt(v) })),
        ...(o.outer ? [
          tint('scarf', 'look.scarf', 'head', KNIT_COLORS, o.scarf ?? -1, (scarf) => piece({ scarf }), true),
          tint('gloves', 'look.gloves', 'top', KNIT_COLORS, o.gloves ?? -1, (gloves) => piece({ gloves }), true),
        ] : []),
        pick('bag', 'look.bag', o.bag === 'backpack' ? 'back' : 'top', 'bag', ['none', ...BAGS], o.bag ?? 'none', (v) => piece({ bag: opt(v) })),
        ...(o.bag ? [tint('bagColor', 'look.color.bag', o.bag === 'backpack' ? 'back' : 'top', BAG_COLORS, o.bagColor, (bagColor) => piece({ bagColor }))] : []),
      ] }];
    }
  }

  private renderControls(): void {
    const box = this.el.querySelector<HTMLElement>('.look-controls');
    if (!box) return;
    // fokus drží podle volby, ne podle pořadí: počet voleb se s oblečením mění
    const was = box.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset : null;
    const sections = this.sections(), rows = new Map(sections.flatMap((s) => s.rows.map((r) => [r.key, r] as const)));
    this.el.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === this.tab)));
    box.setAttribute('aria-labelledby', `look-tab-${this.tab}`);
    const slider = (r: Row, s: NonNullable<Row['slider']>) => `<div class="look-row look-slide"><label for="look-s-${r.key}">${t(r.label)}</label>
      <input type="range" id="look-s-${r.key}" data-k="${r.key}" min="${s.min}" max="${s.max}" step="1" value="${r.value}" aria-valuetext="${s.text(this.get())}">
      <output data-out="${r.key}" for="look-s-${r.key}">${s.text(this.get())}</output></div>`;
    const row = (r: Row) => r.slider ? slider(r, r.slider) : `<div class="look-row" role="group" aria-labelledby="look-l-${r.key}">
      <span id="look-l-${r.key}">${t(r.label)}</span>
      <div class="${r.colors ? 'look-swatches' : 'look-chips'}">${r.options.map((o) => {
        const on = o.value === r.value, data = `type="button" data-k="${r.key}" data-v="${o.value}" aria-pressed="${on}"`;
        return o.css ? `<button ${data} class="look-swatch${on ? ' on' : ''}" style="background:${o.css}" aria-label="${o.text}"></button>` : `<button ${data} class="look-chip${on ? ' on' : ''}">${o.text}</button>`;
      }).join('')}</div></div>`;
    // jednoduchá postava kreslí jen střih a barvy: volby zůstávají, ale editor to řekne
    const note = !ultraPeople() && !lightPlayer() && this.tab !== 'body' ? `<p class="menu-hint look-plain">${t('look.ultra')}</p>` : '';
    const winter = (this.tab === 'clothes' || this.tab === 'extras') && !sameLook(this.worn(), this.get()) ? `<p class="menu-hint look-winter">${t('look.winter')}</p>` : '';
    box.innerHTML = note + winter + sections.map((s, i) => `<section${s.title ? ` aria-labelledby="look-h-${i}"><h3 id="look-h-${i}">${t(s.title)}</h3>` : '>'}${s.rows.map(row).join('')}</section>`).join('')
      + (this.tab === 'clothes' ? this.outfits() + this.uniforms() : this.tab === 'face' ? `<button type="button" class="secondary look-default" data-k="plain">${t('look.plain')}</button>` : this.tab === 'body' ? `<button type="button" class="secondary look-default" data-k="default">${t('look.default')}</button>` : '');
    box.querySelectorAll<HTMLButtonElement>('[data-k][data-v]').forEach((b) => {
      const r = rows.get(b.dataset.k!)!;
      b.onclick = () => {
        this.change(r.set(b.dataset.v!));
        // batoh se ukáže zezadu až po výběru, proto záběr podle nové nabídky
        this.preview?.focus(this.sections().flatMap((s) => s.rows).find((q) => q.key === r.key)?.focus ?? r.focus);
      };
    });
    box.querySelectorAll<HTMLInputElement>('input[data-k]').forEach((input) => {
      const r = rows.get(input.dataset.k!)!;
      input.oninput = () => { this.slide(r, input.value); this.preview?.focus(r.focus); };
    });
    const plain = box.querySelector<HTMLButtonElement>('[data-k="plain"]');
    // výška a stavba patří k postavě, rysy je nemění
    if (plain) plain.onclick = () => { const t = readTraits(this.get().traits); this.change({ ...this.get(), traits: withTrait(withTrait(undefined, 'stature', t.stature), 'build', t.build) }); };
    box.querySelectorAll<HTMLButtonElement>('[data-outfit]').forEach((b) => {
      const id = b.dataset.outfit as OutfitId;
      b.onclick = () => { this.replace(wearOutfit(this.get(), id, this.wardrobe.get())); this.preview?.focus('body'); };
    });
    box.querySelectorAll<HTMLButtonElement>('[data-store]').forEach((b) => {
      const id = b.dataset.store as OutfitId;
      b.onclick = () => {
        this.wardrobe.set(saveOutfit(this.wardrobe.get(), id, this.get()));
        this.renderControls();
        this.sayStored(t('look.outfit.stored', { name: t(`look.outfit.${id}`) }));
      };
    });
    const reset = box.querySelector<HTMLButtonElement>('[data-k="default"]');
    if (reset) reset.onclick = () => { this.ownHair = false; this.replace({ ...DEFAULT_LOOK }); };
    box.querySelectorAll<HTMLButtonElement>('[data-uniform]').forEach((button) => {
      button.onclick = () => {
        const id = button.dataset.uniform;
        if (id === 'civilian') this.replace(personalClothes(this.get()));
        else if (CAREER_UNIFORMS.includes(id as CareerUniform) && careerUniformUnlocked(id as CareerUniform, this.careerRanks())) this.replace(wearCareerUniform(this.get(), id as CareerUniform));
        this.preview?.focus('body');
      };
    });
    if (!was) return;
    const same = [...box.querySelectorAll<HTMLElement>('button, input')].filter((b) => (was.uniform ? b.dataset.uniform === was.uniform : was.outfit ? b.dataset.outfit === was.outfit : was.store ? b.dataset.store === was.store : b.dataset.k === was.k));
    (same.find((b) => b.dataset.v === was.v) ?? same.find((b) => b.getAttribute('aria-pressed') === 'true') ?? same[0] ?? box.querySelector<HTMLElement>('button, input'))?.focus({ preventScroll: true });
  }

  /** sady: klepnutí na název obleče, vedlejší tlačítko do sady uloží, co má postava na sobě */
  private outfits(): string {
    const l = this.get(), saved = this.wardrobe.get();
    return `<section aria-labelledby="look-h-sets"><h3 id="look-h-sets">${t('look.outfits')}</h3>
      <div class="look-sets">${OUTFITS.map((id) => {
        const name = t(`look.outfit.${id}`), on = !l.uniform && sameLook(wearOutfit(l, id, saved), l);
        return `<button type="button" class="look-chip${on ? ' on' : ''}" data-outfit="${id}" aria-pressed="${on}">${name}</button>
          <button type="button" class="secondary" data-store="${id}" aria-label="${t('look.outfit.storeTo', { name })}" ${l.uniform ? 'disabled' : ''}>${t('look.outfit.store')}</button>`;
      }).join('')}</div></section>`;
  }

  private uniforms(): string {
    const l = this.get();
    return `<section class="look-uniforms" aria-label="${t('look.uniforms')}">
        <h3>${t('look.uniforms')}</h3>
        <p>${t('look.uniform.hint')}</p>
        <div class="look-uniform-list">
          <button type="button" class="look-uniform-option${l.uniform ? '' : ' on'}" data-uniform="civilian" aria-pressed="${!l.uniform}">${t('look.uniform.civilian')}</button>
          ${CAREER_UNIFORMS.map((uniform) => {
            const unlocked = careerUniformUnlocked(uniform, this.careerRanks()), selected = l.uniform === uniform;
            const lock = unlocked ? '' : t(CAREER_UNIFORM_RANK[uniform] === 2 ? 'look.uniform.lockedII' : 'look.uniform.lockedIII');
            return `<button type="button" class="look-uniform-option${selected ? ' on' : ''}" data-uniform="${uniform}" aria-pressed="${selected}" ${unlocked ? '' : 'disabled'}><span>${t(uniformLabels[uniform])}</span>${lock ? `<small>${lock}</small>` : ''}</button>`;
          }).join('')}
        </div>
      </section>`;
  }
}

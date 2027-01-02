import { keyboardCode, logical, type Bindings } from '../settings/bindings';
import { keyboardPanel } from '../ui/a11y';

export type ControlDevice = 'keyboard' | 'gamepad' | 'touch';
export type InputEdge = 'press' | 'release' | 'cancel';

/** klávesy, které platí i při sledování samostatného života */
const PILOT_KEYS = /^(Escape|Enter|NumpadEnter|KeyM|Equal|Minus|KeyP|KeyV|F3|Digit\d)$/;
/** klávesy, které se drží: chůze a běh */
const WALK_KEYS = /^(Key[WASD]|Arrow(Up|Down|Left|Right)|Shift(Left|Right))$/;

// Klávesnice + myš (pointer lock) + virtuální vstup (dotykové ovládání). Stav "pressed" platí jeden snímek.
export class Input {
  private keyMap: Bindings = {};
  get bindings(): Bindings { return this.keyMap; }
  set bindings(next: Bindings) {
    // Stejná mapa (jiná změna nastavení) nesmí rušit držené klávesy ani nabitý Space.
    if (this.keyMap === next) return;
    if (this.rawHeld('Space')) this.cancel('Space');
    this.down.clear();
    this.keyMap = next;
  }
  boxingClickEnabled?: () => boolean;
  private touchValues = new Map<string, number>();
  private padValues = new Map<string, number>();
  private down = new Set<string>();
  private pressedNow = new Set<string>();
  private edges: { code: string; edge: InputEdge }[] = [];
  /** analogové virtuální klávesy z dotykového ovládání: code → 0..1 */
  private virtual = new Map<string, number>();
  private drag: { x: number; y: number } | null = null;
  mouseDX = 0;
  mouseDY = 0;
  wheel = 0;
  /** na dotyku: prst leží v poli pro rozhlížení, i když se zrovna nehýbe */
  lookHeld = false;
  locked = false;
  private intentionalUnlock = false;
  /** UI (mapa, telefon, dialog) potlačí herní vstup */
  uiOpen = false;
  /** Postavu vede samostatný život: herní klávesy neplatí, zůstává rozhlížení, nabídky a převzetí řízení. */
  pilot = false;
  /** dotykový režim: nežádat o pointer lock */
  touchMode = false;
  /** Poslední zařízení, kterým hráč skutečně zadal herní vstup. */
  controlDevice: ControlDevice = 'keyboard';
  /** volá se při ztrátě pointer locku mimo UI (např. Esc) */
  onLockLost: (() => void) | null = null;

  constructor(private el: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      const modified = e.ctrlKey || e.metaKey || e.altKey;
      if (modified && ['Equal', 'Minus'].includes(keyboardCode(e.code))) return;
      if (!e.repeat) this.markDevice('keyboard');
      const code = logical(this.bindings, keyboardCode(e.code));
      if (modified && (code === 'KeyT' || code === 'F2')) return;
      const panel = keyboardPanel();
      if (panel || this.uiOpen) {
        // Pouze zkratky otevřeného UI, nikdy herní pohyb ani preventDefault.
        if (!e.repeat && (e.code === 'Escape' || (panel?.id === 'dialog' && /^Digit[1-9]$/.test(e.code))
          || (panel?.id === 'phone' && code === 'KeyP') || ((!panel || panel.id === 'bigmap') && code === 'KeyM'))) this.pressedNow.add(code);
        return;
      }
      // Hlášky v pěším HUDu mají skutečná tlačítka. Tab při jízdě dál ovládá zastávky.
      if (!modified && ['Tab', 'Space', 'Enter'].includes(e.code)) {
        const actions = '#stream-status[data-problem] button, #hud > #version-update button';
        if (e.code !== 'Tab' && document.activeElement?.matches(actions)) return;
        if (e.code === 'Tab' && document.querySelector('#hud[data-mode="foot"]:not(.hidden)')) {
          const visible = Array.from(document.querySelectorAll<HTMLButtonElement>(actions))
            .filter(button => !button.disabled && button.checkVisibility({ visibilityProperty: true }));
          const first = visible.at(e.shiftKey ? -1 : 0);
          if (first) {
            if (document.pointerLockElement === this.el) {
              e.preventDefault();
              this.unlock();
              first.focus();
            }
            return;
          }
        }
      }
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (e.repeat) return;
      // Česká + a − jsou na jiných pozicích. Číslice pro dialog a řízení křižovatky zachováme.
      if (!modified && e.key === '+' && !this.bindings.Equal) this.pressedNow.add('Equal');
      if (!modified && e.key === '-' && !this.bindings.Minus) this.pressedNow.add('Minus');
      const before = this.rawHeld(code);
      this.down.add(code);
      this.pressedNow.add(code);
      if (code === 'Space' && !before) this.edges.push({ code, edge: 'press' });
    });
    window.addEventListener('keyup', (e) => {
      const code = logical(this.bindings, keyboardCode(e.code)), before = this.rawHeld(code);
      this.down.delete(code);
      if (code === 'Space' && before && !this.rawHeld(code)) this.edges.push({ code, edge: 'release' });
    });
    // Bez pointer locku (chybějící API nebo zamítnutá žádost) lze kamerou táhnout myší.
    el.addEventListener('mousedown', e => {
      if (e.button !== 0 || this.uiOpen || this.touchMode) return;
      if (this.locked && this.boxingClickEnabled?.()) this.press('KeyF');
      else this.drag = { x: e.clientX, y: e.clientY };
    });
    window.addEventListener('mouseup', e => { if (e.button === 0) this.drag = null; });
    window.addEventListener('blur', () => {
      this.drag = null;
      this.clearHeld();
    });
    el.addEventListener('click', () => {
      if (!this.uiOpen && !this.locked && !this.touchMode) this.lock();
    });
    document.addEventListener('pointerlockchange', () => {
      this.drag = null;
      const was = this.locked;
      this.locked = document.pointerLockElement === el;
      if (was && !this.locked) {
        const intentional = this.intentionalUnlock;
        this.intentionalUnlock = false;
        // Ztráta pointer locku je ztráta vstupu: držené klávesy i analogové osy se uvolní.
        // Při záměrném odemčení (otevřené UI) ale zůstanou už přijaté zkratky aktuálního snímku.
        this.clearHeld(intentional);
        if (!intentional && !this.uiOpen) this.onLockLost?.();
      } else if (!was && !this.locked) {
        // Záměrné uvolnění mohlo doběhnout ještě před událostí o získání locku; příznak nesmí potlačit pozdější skutečnou ztrátu.
        this.intentionalUnlock = false;
      }
    });
    window.addEventListener('mousemove', (e) => {
      if (this.locked) this.look(e.movementX, e.movementY);
      else if (this.drag && (e.buttons & 1) && !this.uiOpen && !this.touchMode) {
        this.look(e.clientX - this.drag.x, e.clientY - this.drag.y);
        this.drag.x = e.clientX; this.drag.y = e.clientY;
      } else this.drag = null;
    });
    window.addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); }, { passive: true });
  }

  markDevice(device: ControlDevice): void { this.controlDevice = device; }

  /** Stisk, který snědl jiný posluchač (přeskočení průletu): klávesa pohybu se drží dál, žádnou akci nespustí.
   *  Opakování znamená, že se drží už z nabídky, to do hry nepatří. Puštění a ztráta okna ji uvolní jako jinou. */
  holdSwallowed(e: Pick<KeyboardEvent, 'code' | 'repeat' | 'ctrlKey' | 'metaKey' | 'altKey'>): void {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const code = logical(this.bindings, keyboardCode(e.code));
    if (!WALK_KEYS.test(code)) return;
    this.markDevice('keyboard');
    this.down.add(code);
  }

  /** hodnota klávesy 0..1 (fyzická klávesa = 1, virtuální analogově) */
  value(code: string): number {
    if (this.uiOpen || this.muted || this.pilot) return 0;
    return this.down.has(code) ? 1 : (this.virtual.get(code) ?? 0);
  }
  private rawHeld(code: string): boolean {
    return this.down.has(code) || (this.touchValues.get(code) ?? 0) > 0.5 || (this.padValues.get(code) ?? 0) > 0.5;
  }
  /** Ztráta fokusu nebo pointer locku uvolní všechny držené zdroje; Space odejde jako zrušené nabití. */
  clearHeld(keepPressed = false): void {
    if (this.rawHeld('Space')) this.edges.push({ code: 'Space', edge: 'cancel' });
    this.down.clear(); this.touchValues.clear(); this.padValues.clear(); this.virtual.clear();
    if (!keepPressed) this.pressedNow.clear();
  }
  /** Přechody držené akce v pořadí; hráč je spotřebuje v pevném simulačním kroku. */
  takeEdges(code: string): InputEdge[] {
    const out: InputEdge[] = [];
    this.edges = this.edges.filter(item => {
      if (item.code !== code) return true;
      out.push(item.edge);
      return false;
    });
    return this.muted ? [] : out;
  }
  /** Nabídka, pauza nebo ztráta zařízení nabití ruší; není to skutečné puštění klávesy. */
  cancel(code: string): void {
    if (this.rawHeld(code)) this.edges.push({ code, edge: 'cancel' });
    this.down.delete(code); this.touchValues.delete(code); this.padValues.delete(code); this.virtual.delete(code);
    this.pressedNow.delete(code);
  }
  /** Něco se právě děje: stisk, držený pohyb nebo zřetelný pohyb pohledu; přeskočí krátký záběr kamery. */
  get active(): boolean {
    return this.pressedNow.size > 0 || Math.abs(this.mouseDX) + Math.abs(this.mouseDY) > 6
      || Math.abs(this.axis('KeyA', 'KeyD')) > 0.3 || Math.abs(this.axis('KeyS', 'KeyW')) > 0.3;
  }
  isDown(code: string): boolean { return this.value(code) > 0.5; }
  /** stisk v tomto snímku (funguje i s otevřeným UI kvůli Esc/M/P) */
  pressed(code: string): boolean { return !this.muted && this.pressedNow.has(code) && (!this.pilot || PILOT_KEYS.test(code)); }
  axis(neg: string, pos: string): number { return this.value(pos) - this.value(neg); }

  // ---------- virtuální zdroj (dotyk) ----------
  /** podrží virtuální klávesu (0 = puštěno) */
  setVirtual(code: string, value: number): void {
    this.updateSource(this.touchValues, this.padValues, code, value);
  }
  setPad(code: string, value: number): void {
    this.updateSource(this.padValues, this.touchValues, code, value);
  }
  clearPad(): void {
    for (const code of this.padValues.keys()) {
      const wasHeld = this.rawHeld(code), touch = this.touchValues.get(code) ?? 0;
      this.padValues.delete(code);
      if (touch) this.virtual.set(code, Math.min(1, touch)); else this.virtual.delete(code);
      if (code === 'Space' && wasHeld && !this.rawHeld(code)) this.edges.push({ code, edge: 'cancel' });
    }
  }
  private updateSource(source: Map<string, number>, other: Map<string, number>, code: string, value: number): void {
    if (value > 0.1) this.markDevice(source === this.touchValues ? 'touch' : 'gamepad');
    const before = this.rawHeld(code);
    if (value > 0) source.set(code, value); else source.delete(code);
    value = Math.max(value, other.get(code) ?? 0);
    if (value > 0) this.virtual.set(code, Math.min(1, value)); else this.virtual.delete(code);
    const after = this.rawHeld(code);
    if (code === 'Space' && before !== after) this.edges.push({ code, edge: after ? 'press' : 'release' });
  }
  /** jednorázový stisk (jako keydown) */
  press(code: string): void { this.pressedNow.add(code); }
  /** pohled kamery (stejné jednotky jako pohyb myši v pixelech) */
  look(dx: number, dy: number): void { this.mouseDX += dx; this.mouseDY += dy; }
  zoom(steps: number): void { this.wheel += steps; }

  lock(): void {
    try {
      const r = this.el.requestPointerLock?.() as unknown;
      if (r instanceof Promise) r.catch(() => { /* zamítnuto (např. bez gesta) */ });
    } catch { /* nepodporováno */ }
  }
  unlock(): void {
    // Otevření nabídky nebo pauzy ruší i roztažené gesto bez pointer locku.
    this.drag = null;
    if (document.pointerLockElement) {
      if (document.pointerLockElement === this.el) this.intentionalUnlock = true;
      document.exitPointerLock();
    }
  }

  /**
   * Vstup do konce snímku převzal jiný řidič (dron): ostatní systémy vidí uvolněné klávesy a stojící myš.
   */
  mute(): void { this.muted = true; this.mouseDX = this.mouseDY = this.wheel = 0; }
  private muted = false;
  /** spotřebuje stisk, aby ho ve stejném snímku nepoužil další systém */
  consume(code: string): boolean { return !this.muted && this.pressedNow.delete(code); }

  discardLook(): void {
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheel = 0;
  }

  endFrame(): void {
    this.muted = false;
    this.pressedNow.clear();
    this.discardLook();
  }
}

// Numerická dvojice sleduje přemapování hlavních kláves.

import type { TouchCarAction } from '../core/ctx';
import { iconSvg, setIconText } from './icons';
import { t, setTouchUi, applyI18n, type TKey } from '../i18n';
import type { Input } from '../core/Input';
import { touchPlayActive, type TouchContext } from './touchLogic';

export type { TouchContext } from './touchLogic';

export interface TouchState {
  ctx: TouchContext;
  /** Space becomes a brake instead of a jump while skating. */
  skating?: boolean;
  /** The run toggle becomes the double-pole action while skiing. */
  skiing?: boolean;
  /** je k dispozici interakce E / F */
  canE: boolean;
  canF: boolean;
  /** držení E teď řídí rozdělanou práci nebo cvičení, i když ho nenabízí výzva */
  holdE?: boolean;
  /** text nabídky místo písmene na tlačítku E / F */
  textE?: string;
  textF?: string;
  carAction?: TouchCarAction;
  /** pilot může ještě zahájit dřívější přistání */
  canLand?: boolean;
  canSkipStop?: boolean;
  /** taxikář má nabídku jízdy, kterou může odmítnout */
  canDecline?: boolean;
  /** míč u hráče, takže lze zahájit nabíjení střely */
  canShoot?: boolean;
  /** foťák zapnutý: 📷 vyfotí, ⏸ (Esc) foťák zavře, proto ukazuje ✕ */
  camera?: boolean;
  /** klávesa V tu přepíná pohled (`canSwitchView`), tlačítko s okem má smysl */
  canView?: boolean;
  /** hráč stojí na sportovišti, kde jde nasednout na BMX */
  bmxSite?: boolean;
  /** `false`: prkno tu nejde použít (interiér, plavání, brusle), tlačítko se schová */
  canBoard?: boolean;
  /** velká mapa je otevřená: páčka i akční tlačítka se schovají a držení se pustí */
  mapOpen?: boolean;
  /** Ve scéně metra bez okna otevře Escape pauzu. */
  metroPause?: boolean;
}

interface Btn { id: string; label: string; /** přeložitelný popisek (jinak `label`: ikona nebo klávesa) */ key?: TKey; /** popis ikony pro čtečku */ aria?: TKey; code: string; hold?: boolean; toggle?: boolean; ctx: TouchContext[]; cls?: string }

// tlačítka: code = klávesa, kterou simulují (Input je jediný zdroj pravdy pro systémy)
const BUTTONS: Btn[] = [
  // pěší pohyb a sport
  { id: 'board', label: '🛹', key: 'skate.board', code: 'KeyB', ctx: ['foot'] },
  { id: 'bmx-mount', label: '🚲', key: 'bmx.touch.mount', code: 'KeyN', ctx: ['foot'] },
  { id: 'jump', label: 'Skok', key: 'touch.jump', code: 'Space', hold: true, ctx: ['foot', 'basketball', 'ball', 'ladder'], cls: 'big' },
  { id: 'tt-hit', label: 'Úder', key: 'sports.tt.hit', code: 'Space', ctx: ['table-tennis'], cls: 'big' },
  { id: 'run', label: 'Běh', key: 'touch.run', code: 'ShiftLeft', toggle: true, ctx: ['foot', 'basketball', 'ball'] },
  { id: 'climb-next', label: 'Další chyt', key: 'climbing.touchNext', code: 'KeyW', ctx: ['climbing'], cls: 'big' },
  { id: 'climb-rest', label: 'Odpočinek', key: 'climbing.touchRest', code: 'KeyS', hold: true, ctx: ['climbing'] },
  { id: 'ladder-slide', label: 'Sjet', key: 'ladder.touchSlide', code: 'ShiftLeft', hold: true, ctx: ['ladder'] },
  { id: 'e', label: 'E', code: 'KeyE', hold: true, ctx: ['ferry', 'foot', 'basketball', 'ball', 'table-tennis', 'vehicle', 'kayak', 'paddleboard', 'rowboat', 'transit', 'tram', 'skydive', 'ladder'], cls: 'act' },
  { id: 'f', label: 'F', code: 'KeyF', ctx: ['ferry', 'foot', 'climbing', 'table-tennis', 'vehicle', 'kayak', 'paddleboard', 'rowboat', 'plane', 'tram', 'skydive', 'ladder'], cls: 'act' },
  { id: 'box-jab', label: 'Jab', key: 'boxing.move.jab', code: 'KeyE', ctx: ['boxing'], cls: 'act' },
  { id: 'box-cross', label: 'Kříž', key: 'boxing.move.cross', code: 'KeyF', ctx: ['boxing'], cls: 'act' },
  { id: 'box-hook', label: 'Hák', key: 'boxing.move.hook', code: 'KeyJ', ctx: ['boxing'], cls: 'act' },
  { id: 'box-uppercut', label: 'Zvedák', key: 'boxing.move.uppercut', code: 'KeyK', ctx: ['boxing'], cls: 'act' },
  { id: 'box-guard', label: 'Kryt', key: 'boxing.move.guard', code: 'KeyG', hold: true, ctx: ['boxing'], cls: 'act' },
  { id: 'box-slip', label: 'Úhyb', key: 'boxing.move.slip', code: 'KeyQ', hold: true, ctx: ['boxing'], cls: 'act' },
  // BMX na veřejném sportovišti: skok, jízda po zadním, pumpování a dva odlišné triky.
  { id: 'bmx-dismount', label: 'N', key: 'bmx.touch.dismount', code: 'KeyN', ctx: ['bmx'] },
  { id: 'bmx-jump', label: 'Skok', key: 'bmx.touch.jump', code: 'Space', ctx: ['bmx'], cls: 'big' },
  { id: 'bmx-wheelie', label: 'Po zadním', key: 'bmx.touch.wheelie', code: 'KeyR', hold: true, ctx: ['bmx'] },
  { id: 'bmx-pump', label: 'Pump', key: 'bmx.touch.pump', code: 'ShiftLeft', hold: true, ctx: ['bmx'] },
  { id: 'bmx-barspin', label: 'Barspin', key: 'bmx.touch.barspin', code: 'KeyX', ctx: ['bmx'] },
  { id: 'bmx-tailwhip', label: 'Tailwhip', key: 'bmx.touch.tailwhip', code: 'KeyQ', ctx: ['bmx'] },
  { id: 'bmx-tabletop', label: 'Tabletop', key: 'bmx.touch.tabletop', code: 'KeyZ', ctx: ['bmx'] },
  // prkno a freestyle koloběžka
  { id: 'board-off', label: 'B', key: 'bmx.touch.dismount', code: 'KeyB', ctx: ['board'] },
  { id: 'board-swap', label: 'R', key: 'skate.touch.swap', code: 'KeyR', ctx: ['board'] },
  { id: 'board-jump', label: 'Skok', key: 'touch.jump', code: 'Space', ctx: ['board'], cls: 'big' },
  { id: 'board-x', label: 'X', key: 'skate.touch.x', code: 'KeyX', ctx: ['board'] },
  { id: 'board-q', label: 'Q', key: 'skate.touch.q', code: 'KeyQ', ctx: ['board'] },
  { id: 'balloonLand', label: 'Přistát', key: 'balloon.landButton', code: 'KeyI', ctx: ['balloon'], cls: 'act' },
  { id: 'shoot', label: '🏀', key: 'basketball.shoot', code: 'KeyF', hold: true, ctx: ['basketball'], cls: 'big' },
  { id: 'kick', label: '⚽', key: 'ball.kick', code: 'KeyF', hold: true, ctx: ['ball'], cls: 'big' },
  // fotoaparát: spoušť v dosahu palce, ostatní tlačítka při focení ustoupí
  { id: 'shutter', label: '📷', aria: 'touch.shutter', code: 'KeyC', ctx: ['foot', 'boxing', 'bmx', 'board', 'transit'], cls: 'big' },
  // vozidlo
  { id: 'gas', label: 'Plyn', key: 'touch.gas', code: 'KeyW', hold: true, ctx: ['vehicle', 'tram'], cls: 'big' },
  { id: 'brake', label: 'Brzda', key: 'touch.brake', code: 'KeyS', hold: true, ctx: ['vehicle', 'tram', 'skydive'] },
  { id: 'paddleStance', label: 'Kleknout / vstát', key: 'touch.paddleStance', code: 'KeyV', ctx: ['paddleboard'] },
  { id: 'paddleFall', label: 'Do vody', key: 'touch.paddleFall', code: 'Space', ctx: ['paddleboard'] },
  { id: 'emergency', label: 'Nouzová brzda', key: 'touch.emergency', code: 'Space', hold: true, ctx: ['tram', 'ferry'] },
  { id: 'handbrake', label: 'Ruční', key: 'touch.handbrake', code: 'Space', hold: true, ctx: ['vehicle'] },
  { id: 'paddle', label: 'Pádluj', key: 'touch.paddle', code: 'KeyW', hold: true, ctx: ['kayak', 'paddleboard', 'rowboat'], cls: 'big' },
  { id: 'backPaddle', label: 'Záběr vzad', key: 'touch.backPaddle', code: 'KeyS', hold: true, ctx: ['kayak', 'paddleboard', 'rowboat'] },
  // letadlo
  { id: 'thrUp', label: 'Plyn +', key: 'touch.thrUp', code: 'ShiftLeft', hold: true, ctx: ['plane'], cls: 'big' },
  { id: 'thrDown', label: 'Plyn −', key: 'touch.thrDown', code: 'KeyX', hold: true, ctx: ['plane'] },
  { id: 'wheelBrake', label: 'Brzda', key: 'touch.brake', code: 'Space', hold: true, ctx: ['plane'] },
  { id: 'flaps', label: 'Klapky', key: 'touch.flaps', code: 'KeyR', ctx: ['plane'] },
  { id: 'gear', label: 'Podvozek', key: 'touch.gear', code: 'KeyG', ctx: ['plane'] },
  // řada se plní zprava doleva: šipka vlevo tak vyjde vlevo
  { id: 'rudderR', label: 'Směr →', key: 'touch.rudderR', code: 'KeyE', hold: true, ctx: ['plane'] },
  { id: 'rudderL', label: 'Směr ←', key: 'touch.rudderL', code: 'KeyQ', hold: true, ctx: ['plane'] },
  // dron
  { id: 'droneUp', label: 'Nahoru', key: 'touch.droneUp', code: 'Space', hold: true, ctx: ['drone'], cls: 'big' },
  { id: 'droneDown', label: 'Dolů', key: 'touch.droneDown', code: 'ShiftLeft', hold: true, ctx: ['drone'] },
  { id: 'droneAuto', label: 'Automat', key: 'touch.droneAuto', code: 'KeyF', ctx: ['drone'] },
  { id: 'droneHome', label: 'Domů', key: 'touch.droneHome', code: 'KeyG', ctx: ['drone'] },
  { id: 'droneLand', label: 'Přistát', key: 'touch.droneLand', code: 'KeyR', ctx: ['drone'] },
  { id: 'droneSport', label: 'Sport', key: 'touch.droneSport', code: 'KeyX', ctx: ['drone'] },
  // pták
  { id: 'birdFlap', label: 'Mávat', key: 'touch.birdFlap', code: 'Space', hold: true, ctx: ['bird'], cls: 'big' },
  { id: 'birdFold', label: 'Střemhlav', key: 'touch.birdFold', code: 'ShiftLeft', hold: true, ctx: ['bird'] },
  { id: 'birdPerch', label: 'Usednout', key: 'touch.birdPerch', code: 'KeyE', ctx: ['bird'] },
  { id: 'birdHover', label: 'Na místě', key: 'touch.birdHover', code: 'KeyF', hold: true, ctx: ['bird'] },
  { id: 'birdChoose', label: 'Pták', key: 'touch.birdChoose', code: 'KeyR', ctx: ['bird'] },
  // cvičení v cele: rytmus, ukončuje ✕
  { id: 'beat', label: 'Rytmus', key: 'law.cellExercise.beat', code: 'Space', ctx: ['cell-exercise'], cls: 'big' },
  { id: 'decline', label: 'Odmítnout', key: 'taxi.touchDecline', code: 'KeyN', ctx: ['vehicle'], cls: 'act' },
  // MHD
  { id: 'skip', label: 'Další zastávka', key: 'touch.skip', code: 'Tab', ctx: ['transit'] },
];
/** ve vozidle a na lodi se nefotí, tam ovládání zůstává celé */
const SHUTTER = BUTTONS.find(b => b.id === 'shutter')!;
const TOP: Btn[] = [
  { id: 'phone', label: '📱', aria: 'phone.title', code: 'KeyP', ctx: ['ferry', 'foot', 'boxing', 'bmx', 'board', 'climbing', 'vehicle', 'kayak', 'paddleboard', 'rowboat', 'plane', 'transit', 'tram', 'skydive', 'balloon', 'drone', 'ball', 'ladder'] },
  { id: 'map', label: '🗺️', aria: 'phone.app.map', code: 'KeyM', ctx: ['ferry', 'foot', 'boxing', 'bmx', 'board', 'climbing', 'vehicle', 'kayak', 'paddleboard', 'rowboat', 'plane', 'transit', 'tram', 'skydive', 'balloon', 'drone', 'bird', 'ball', 'ladder'] },
  { id: 'camera', label: '📷', aria: 'touch.camera', code: 'KeyC', ctx: ['foot', 'boxing', 'bmx', 'board', 'transit', 'drone'] },
  { id: 'view', label: '👁️', aria: 'touch.view', code: 'KeyV', ctx: ['foot', 'boxing', 'bmx', 'board', 'vehicle', 'kayak', 'rowboat', 'transit', 'tram', 'drone', 'bird', 'ball', 'ladder'] },
  { id: 'pause', label: '⏸', aria: 'touch.pause', code: 'Escape', ctx: ['ferry', 'foot', 'boxing', 'bmx', 'board', 'climbing', 'vehicle', 'kayak', 'paddleboard', 'rowboat', 'plane', 'transit', 'tram', 'skydive', 'balloon', 'drone', 'bird', 'ball', 'ladder'] },
  { id: 'close', label: '✕', aria: 'fps.close', code: 'Escape', ctx: ['ui', 'cell-exercise'] },
];

/**
 * Co posílá ✕: nad telefonem KeyP (zavře ho celý), protože Esc v jeho aplikaci jen vrací o krok zpět
 * a na to má telefon vlastní šipku. Dialog a velká mapa leží nad telefonem, ty zavírá Esc.
 */
export function closeCode(shown: (selector: string) => boolean): 'KeyP' | 'Escape' {
  return shown('#phone:not(.hidden)') && !shown('#dialog:not(.hidden)') && !shown('#bigmap:not(.hidden)') ? 'KeyP' : 'Escape';
}

/** Tlačítka, která jsou v daném stavu vidět. */
export function visibleButtons(s: Pick<TouchState, 'ctx' | 'canView' | 'canBoard' | 'bmxSite' | 'canLand' | 'canSkipStop' | 'canDecline'>): string[] {
  const offered: Record<string, boolean | undefined> = { view: s.canView, board: s.canBoard !== false, 'bmx-mount': s.bmxSite, balloonLand: s.canLand, skip: s.canSkipStop, decline: s.canDecline };
  return [...BUTTONS, ...TOP].filter((b) => b.ctx.includes(s.ctx) && (!(b.id in offered) || !!offered[b.id])).map((b) => b.id);
}

const STICK_R = 56;
const DEAD = 0.12;
/** pixely tažení → pixely "myši" */
const LOOK_GAIN = 1.8;

/** Normalizovaný výchylka joysticku z posunu v pixelech (kruhové omezení a mrtvá zóna). */
export function stickVector(dx: number, dy: number, radius = STICK_R, dead = DEAD): [number, number] {
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return [0, 0];
  const m = Math.min(1, len / radius);
  if (m < dead) return [0, 0];
  const k = ((m - dead) / (1 - dead)) / len;
  return [dx * k, dy * k];
}

/**
 * Dotykové ovládání: virtuální joystick vlevo, tažení vpravo pro kameru,
 * tlačítka podle kontextu. Všechno jde do `Input` jako virtuální klávesy,
 * systémy hry tak nemají žádnou zvláštní větev pro dotyk.
 */
export class TouchControls {
  readonly root = document.createElement('div');
  private stickZone = document.createElement('div');
  private lookZone = document.createElement('div');
  private stickBase = document.createElement('div');
  private stickKnob = document.createElement('div');
  private buttons = new Map<string, HTMLButtonElement>();
  private stickId: number | null = null;
  private stickOrigin = [0, 0];
  private stick: [number, number] = [0, 0];
  private looks = new Map<number, [number, number]>();
  private pinchDist = 0;
  /** aktuálně držené virtuální klávesy podle zdroje */
  private held = new Map<string, number>();
  private toggled = new Set<string>();
  private ctx: TouchContext = 'hidden';
  /** páčka a akční tlačítka jsou ve hře vidět; mapa je vypne i bez změny kontextu */
  private play = false;
  private camera = false;
  /** fotoaparát v ruce: zůstane joystick, spoušť a zavření (dron má vlastní ovládání) */
  private shooting = false;
  /** poslední stav, podle kterého se skládala viditelná tlačítka */
  private offer = '';
  private skating = false;
  private skiing = false;
  private topBar: HTMLElement;
  /** poslední zapsaná poloha křížku; další snímek ji přepíše jen při změně */
  private closePlace = '';
  private metroPause = false;

  constructor(private input: Input) {
    input.touchMode = true;
    input.markDevice('touch');
    setTouchUi(true);
    this.root.id = 'touch';
    this.root.className = 'hidden';
    this.stickZone.className = 'touch-stick-zone';
    this.lookZone.className = 'touch-look-zone';
    this.stickBase.className = 'touch-stick-base';
    this.stickKnob.className = 'touch-stick-knob';
    this.stickBase.appendChild(this.stickKnob);
    this.stickZone.appendChild(this.stickBase);
    this.root.append(this.lookZone, this.stickZone);
    const pad = document.createElement('div');
    pad.className = 'touch-pad';
    const top = document.createElement('div');
    top.className = 'touch-top';
    this.topBar = top;
    for (const b of BUTTONS) pad.appendChild(this.makeButton(b));
    for (const b of TOP) top.appendChild(this.makeButton(b));
    this.root.append(pad, top);
    document.body.appendChild(this.root);
    document.body.classList.add('touch');
    // statické texty (data-i18n) přeložit znovu s dotykovými variantami
    applyI18n(document);
    this.bindStick();
    this.bindLook();
    // Po přepnutí aplikace nemusí `pointerup` vůbec přijít a po otočení displeje neplatí zapamatované souřadnice.
    window.addEventListener('blur', () => this.letGo());
    window.addEventListener('orientationchange', () => this.letGo());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.letGo(); });
  }

  /** Pustí všechny prsty. Zapnutý běh zůstává, je to přepínač. */
  private letGo(): void {
    this.input.cancel('Space'); // nabitý skok se ruší, neodskočí
    this.resetStick();
    this.release();
    this.looks.clear();
    this.input.lookHeld = false;
    this.pinchDist = 0;
    this.sync();
  }

  /** po přepnutí jazyka přepíše popisky tlačítek */
  relabel(): void {
    for (const b of [...BUTTONS, ...TOP]) {
      const el = this.buttons.get(b.id);
      if (el && b.key) el.textContent = t(b.id === 'jump' && this.skating ? 'touch.brake'
        : b.id === 'run' && this.skiing ? 'ski.touch.doublePole' : b.key);
      const aria = b.id === 'close' && this.metroPause ? 'touch.pause'
        : b.id === 'pause' && this.camera ? 'touch.cameraClose' : b.aria;
      if (el && aria) el.setAttribute('aria-label', t(aria));
    }
  }

  private makeButton(b: Btn): HTMLButtonElement {
    const el = document.createElement('button');
    el.className = 'touch-btn ' + (b.cls ?? '');
    el.dataset.touch = b.id;
    setIconText(el, b.key ? t(b.key) : b.label);
    if (b.aria) el.setAttribute('aria-label', t(b.aria));
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.setPointerCapture?.(e.pointerId);
      this.input.markDevice('touch');
      el.classList.add('down');
      if (b.toggle) {
        if (this.toggled.has(b.id)) this.toggled.delete(b.id); else this.toggled.add(b.id);
        el.classList.toggle('on', this.toggled.has(b.id));
        this.sync();
      } else if (b.hold) {
        this.held.set(b.id, 1);
        this.sync();
      }
      // i držená tlačítka posílají stisk (Space/F/E reagují na pressed)
      this.input.press(b.id === 'close' ? closeCode((selector) => !!document.querySelector(selector)) : b.code);
    });
    const up = () => {
      el.classList.remove('down');
      if (b.hold && this.held.delete(b.id)) this.sync();
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    this.buttons.set(b.id, el);
    return el;
  }

  private bindStick(): void {
    const z = this.stickZone;
    z.addEventListener('pointerdown', (e) => {
      if (this.stickId !== null) return;
      e.preventDefault();
      z.setPointerCapture?.(e.pointerId);
      this.stickId = e.pointerId;
      const r = z.getBoundingClientRect();
      this.stickOrigin = [e.clientX, e.clientY];
      this.stickBase.style.left = `${e.clientX - r.left}px`;
      this.stickBase.style.top = `${e.clientY - r.top}px`;
      this.stickBase.classList.add('active');
      this.moveStick(e.clientX, e.clientY);
    });
    z.addEventListener('pointermove', (e) => { if (e.pointerId === this.stickId) this.moveStick(e.clientX, e.clientY); });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.stickId) return;
      this.resetStick();
      this.sync();
    };
    z.addEventListener('pointerup', end);
    z.addEventListener('pointercancel', end);
    z.addEventListener('lostpointercapture', end);
  }

  /** Vrátí páčku do klidu: i když mapa vynuluje stickId dřív, než přijde pointerup. */
  private resetStick(): void {
    this.stickId = null;
    this.stick = [0, 0];
    this.stickKnob.style.transform = '';
    this.stickBase.classList.remove('active');
    this.stickBase.style.left = '';
    this.stickBase.style.top = '';
  }

  private moveStick(x: number, y: number): void {
    let dx = x - this.stickOrigin[0], dy = y - this.stickOrigin[1];
    const len = Math.hypot(dx, dy);
    if (len > STICK_R) { dx *= STICK_R / len; dy *= STICK_R / len; }
    this.stickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    this.stick = stickVector(x - this.stickOrigin[0], y - this.stickOrigin[1]);
    this.sync();
  }

  private bindLook(): void {
    const z = this.lookZone;
    z.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      z.setPointerCapture?.(e.pointerId);
      this.looks.set(e.pointerId, [e.clientX, e.clientY]);
      this.input.lookHeld = true;
      this.pinchDist = this.currentPinch();
    });
    z.addEventListener('pointermove', (e) => {
      const last = this.looks.get(e.pointerId);
      if (!last) return;
      if (this.looks.size === 1) this.input.look((e.clientX - last[0]) * LOOK_GAIN, (e.clientY - last[1]) * LOOK_GAIN);
      this.looks.set(e.pointerId, [e.clientX, e.clientY]);
      if (this.looks.size === 2) {
        // dva prsty: přiblížení / oddálení kamery
        const d = this.currentPinch();
        if (this.pinchDist && Math.abs(d - this.pinchDist) > 24) { this.input.zoom(d < this.pinchDist ? 1 : -1); this.pinchDist = d; }
      }
    });
    const end = (e: PointerEvent) => {
      this.looks.delete(e.pointerId);
      this.input.lookHeld = this.looks.size > 0;
      this.pinchDist = this.currentPinch();
    };
    z.addEventListener('pointerup', end);
    z.addEventListener('pointercancel', end);
    z.addEventListener('lostpointercapture', end);
  }

  private currentPinch(): number {
    if (this.looks.size !== 2) return 0;
    const [a, b] = [...this.looks.values()];
    return Math.hypot(a[0] - b[0], a[1] - b[1]);
  }

  /** Složí joystick a tlačítka do virtuálních kláves (maximum přes zdroje). */
  private sync(): void {
    const v = new Map<string, number>();
    const add = (code: string, x: number) => v.set(code, Math.max(v.get(code) ?? 0, x));
    const [sx, sy] = this.stick;
    add('KeyW', Math.max(0, -sy));
    add('KeyS', Math.max(0, sy));
    add('KeyA', Math.max(0, -sx));
    add('KeyD', Math.max(0, sx));
    for (const b of BUTTONS) {
      if (!b.ctx.includes(this.ctx)) continue;
      // zapnutý běh při focení nevidět tlačítko, proto počká na zavření fotoaparátu
      if (this.held.has(b.id) || (b.toggle && !this.shooting && this.toggled.has(b.id))) add(b.code, 1);
    }
    for (const code of ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'KeyV', 'Space', 'ShiftLeft', 'KeyX', 'KeyQ', 'KeyZ', 'KeyR', 'KeyE', 'KeyF', 'KeyJ', 'KeyK', 'KeyG']) this.input.setVirtual(code, v.get(code) ?? 0);
  }

  private label(id: 'e' | 'f', text = '', car?: TouchCarAction, fallback = id.toUpperCase()): void {
    const el = this.buttons.get(id)!;
    if (car) {
      if (el.dataset.carAction !== car.kind) el.innerHTML = iconSvg(car.kind === 'enter' ? 'carEnter' : 'carExit');
      if (el.getAttribute('aria-label') !== car.prompt) el.setAttribute('aria-label', car.prompt);
      el.dataset.carAction = car.kind;
      el.classList.remove('worded');
      return;
    }
    const shown = text || fallback;
    if (el.dataset.carAction) {
      delete el.dataset.carAction;
      el.removeAttribute('aria-label');
    }
    if (el.textContent !== shown) el.textContent = shown;
    el.classList.toggle('worded', !!text);
  }

  /** Skryté tlačítko nemusí dostat pointerup: pustí se tady, jinak by po návratu vypadalo stisknuté. */
  private release(): void {
    this.held.clear();
    for (const el of this.buttons.values()) el.classList.remove('down');
  }

  /** Držené tlačítko, které v novém kontextu není, se pustí; jinak by po návratu drželo samo. */
  private releaseOutside(ctx: TouchContext): void {
    for (const b of BUTTONS) if (!b.ctx.includes(ctx) && this.held.delete(b.id)) this.buttons.get(b.id)!.classList.remove('down');
  }

  /** Volá se každý snímek: přepne sadu tlačítek podle stavu hry. */
  update(s: TouchState): void {
    const play = touchPlayActive(s.ctx, !!s.mapOpen);
    if (s.ctx !== this.ctx || play !== this.play) {
      this.ctx = s.ctx;
      this.play = play;
      this.root.classList.toggle('hidden', s.ctx === 'hidden');
      this.root.dataset.ctx = s.ctx;
      const noStick = !play || s.ctx === 'transit' || s.ctx === 'tram' || s.ctx === 'balloon' || s.ctx === 'cell-exercise';
      this.stickZone.classList.toggle('hidden', noStick);
      this.lookZone.classList.toggle('hidden', !play);
      // co zmizí pod prstem, nemusí dostat pointerup: pustí se tady
      if (noStick) this.resetStick();
      if (!play) { this.release(); this.looks.clear(); this.input.lookHeld = false; }
      else this.releaseOutside(s.ctx);
      this.sync();
    }
    const offer = `${s.ctx}|${s.canBoard !== false}|${!!s.canView}|${!!s.bmxSite}|${!!s.canLand}|${!!s.canSkipStop}|${!!s.canDecline}`;
    if (offer !== this.offer) {
      this.offer = offer;
      const visible = new Set(visibleButtons(s));
      for (const [id, el] of this.buttons) el.classList.toggle('hidden', !visible.has(id));
    }
    const skating = !!s.skating;
    if (skating !== this.skating) {
      this.skating = skating;
      this.buttons.get('jump')!.textContent = t(skating ? 'touch.brake' : 'touch.jump');
    }
    const skiing = !!s.skiing;
    if (skiing !== this.skiing) {
      this.skiing = skiing;
      this.buttons.get('run')!.textContent = t(skiing ? 'ski.touch.doublePole' : 'touch.run');
    }
    // Na běžkách se neskáče ani nenasedá na prkno.
    if (s.ctx === 'foot') for (const id of ['jump', 'board']) this.buttons.get(id)!.classList.toggle('hidden', skiing || (id === 'board' && s.canBoard === false));
    const cam = !!s.camera;
    if (cam !== this.camera) {
      this.camera = cam;
      const pause = this.buttons.get('pause')!;
      setIconText(pause, cam ? '✕' : '⏸');
      pause.setAttribute('aria-label', t(cam ? 'touch.cameraClose' : 'touch.pause'));
      this.buttons.get('camera')!.classList.toggle('ready', cam);
    }
    const shooting = cam && SHUTTER.ctx.includes(s.ctx);
    if (shooting !== this.shooting) {
      this.shooting = shooting;
      this.root.classList.toggle('shooting', shooting);
      // tlačítko schované pod prstem už pointerup nemusí dostat
      if (shooting) this.release();
      this.sync();
    }
    this.buttons.get('e')!.classList.toggle('ready', s.canE);
    this.buttons.get('f')!.classList.toggle('ready', s.canF);
    // při míčových hrách E přihrává stále, jinde bez nabídky nic neudělá
    this.buttons.get('e')!.classList.toggle('idle', !s.canE && !s.holdE && s.ctx !== 'ball');
    this.buttons.get('f')!.classList.toggle('idle', !s.canF);
    this.label('e', s.canE ? s.textE : '', undefined, s.ctx === 'foot' ? t('touch.use') : 'E');
    // Neviditelné F v letadle si nechá popisek výstupu: na šířku má mřížka sloupce podle obsahu.
    this.label('f', s.canF ? s.textF : s.ctx === 'plane' ? t('veh.exit') : '', s.canF ? s.carAction : undefined);
    // V MHD i v letadle má tlačítko smysl jen s platnou nabídkou. V letadle si ale drží místo v mřížce,
    // jinak by po vzletu podvozek, klapky a směrovka uskočily pod prstem.
    if (s.ctx === 'transit') this.buttons.get('f')!.classList.toggle('hidden', !s.canF);
    this.buttons.get('f')!.classList.toggle('unoffered', s.ctx === 'plane' && !s.canF);
    this.buttons.get('shoot')!.classList.toggle('ready', !!s.canShoot);
    this.placeUiClose(s);
  }

  /**
   * V kontextu ui patří křížek do pravého horního rohu otevřeného panelu, do řádku s nadpisem.
   * Okno s vlastním zavřením společný křížek neukáže podruhé. Mapu CSS schová celé.
   */
  private placeUiClose(s: TouchState): void {
    const close = this.buttons.get('close')!;
    const metroPause = s.ctx === 'ui' && !!s.metroPause && !s.camera;
    if (metroPause !== this.metroPause) {
      this.metroPause = metroPause;
      this.root.classList.toggle('metro-pause', metroPause);
      setIconText(close, metroPause ? '⏸' : '✕');
      close.setAttribute('aria-label', t(metroPause ? 'touch.pause' : 'fps.close'));
    }
    if (s.ctx !== 'ui' || s.mapOpen) {
      if (this.closePlace !== '') {
        this.topBar.style.left = '';
        this.topBar.style.right = '';
        this.topBar.style.top = '';
        this.topBar.style.transform = '';
        this.closePlace = '';
      }
      return;
    }
    const ownClose = document.querySelector('#fps-panel:not([hidden]) [data-act=close], #lennon-ui');
    close.classList.toggle('hidden', !!ownClose);
    if (ownClose) return;
    const panel = document.querySelector<HTMLElement>('#dialog:not(.hidden)')
      ?? document.querySelector<HTMLElement>('#phone:not(.hidden)');
    let left = 'auto';
    let right = metroPause ? 'calc(12px + env(safe-area-inset-right, 0px))' : '12px';
    let top = metroPause ? 'calc(10px + env(safe-area-inset-top, 0px))' : '10px';
    if (panel) {
      const heading = panel.querySelector('h2');
      const box = panel.getBoundingClientRect();
      const title = heading?.getBoundingClientRect();
      const size = Math.max(44, close.getBoundingClientRect().width || 46);
      const y = title ? title.top + (title.height - size) / 2 : box.top + 8;
      left = `${Math.round(box.right - size - 8)}px`;
      right = 'auto';
      top = `${Math.round(Math.max(box.top + 4, y))}px`;
    }
    const place = `${left}|${right}|${top}`;
    if (place === this.closePlace) return;
    this.closePlace = place;
    this.topBar.style.left = left;
    this.topBar.style.right = right;
    this.topBar.style.top = top;
    this.topBar.style.transform = 'none';
  }
}

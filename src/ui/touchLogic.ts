import { escapeHtml } from './phoneHome';

/** Kontext ovládání podle stavu hry (`tram` = řidič tramvaje). */
export type TouchContext = 'hidden' | 'ui' | 'foot' | 'boxing' | 'table-tennis' | 'basketball' | 'climbing' | 'bmx' | 'board' | 'vehicle' | 'kayak' | 'paddleboard' | 'rowboat' | 'plane' | 'transit' | 'tram' | 'ferry' | 'skydive' | 'balloon' | 'drone' | 'bird' | 'ball' | 'ladder' | 'cell-exercise';

export type TouchPlayerMode = 'foot' | 'vehicle' | 'transit' | 'interior' | 'cutscene' | 'skydive' | 'climbing';

/** Vstup rozhodovací tabulky; skládá ho `Game.touchContext()` jako tenký adaptér. */
export interface TouchContextState {
  started: boolean;
  paused: boolean;
  uiOpen: boolean;
  /** hráč řídí dron; vynechané = ne */
  dronePiloting?: boolean;
  birdFlying?: boolean;
  boxingControlsActive: boolean;
  bmxRiding: boolean;
  /** jízda na prkně nebo freestyle koloběžce; vynechané = ne */
  boardRiding?: boolean;
  tableTennisActive: boolean;
  basketballActive: boolean;
  /** malá kopaná nebo nohejbal; vynechané = ne */
  ballSportsActive?: boolean;
  /** šplh po okapu, žebříku nebo lešení; vynechané = ne */
  ladderActive?: boolean;
  mode: TouchPlayerMode;
  vehicleKind?: string;
  tramDriverActive: boolean;
  busDriverShift: boolean;
  funicularDutyActive: boolean;
  ferryDriverActive: boolean;
  balloonActive: boolean;
  bungeeActive: boolean;
  sightseeingVoyage: boolean;
  performanceActive: boolean;
}

/** Kam patří text nabídky na E nebo F: na dotykové tlačítko, nebo do výzvy s klávesou. */
export function offerText(offer: { label: string; onButton?: boolean | string } | undefined, touch: boolean, key: string): { prompt: string; button: string } {
  if (!offer) return { prompt: '', button: '' };
  if (touch && offer.onButton) return { prompt: '', button: offer.onButton === true ? offer.label : offer.onButton };
  return { prompt: `<kbd>${escapeHtml(key)}</kbd> ${escapeHtml(offer.label)}`, button: '' };
}

/** Kde klávesa V opravdu přepíná pohled; vstup skládá `Game.canSwitchView()`. */
export interface ViewSwitchState {
  mode: TouchPlayerMode;
  /** představení si klávesy bere samo */
  performanceActive: boolean;
  /** hráč se veze v MHD jako cestující (sedadlo nebo pohled zvenku) */
  riding: boolean;
  funicularDutyActive: boolean;
  /** auto s kabinou nebo otevřené plavidlo s pohledem z očí */
  eyeVehicle: boolean;
}

/** Stejné podmínky, jaké má klávesa V v `Game.handleGlobalKeys` a `Transit.updateRide`. */
export function canSwitchView(s: ViewSwitchState): boolean {
  if (s.performanceActive) return false;
  if (s.mode === 'foot' || s.funicularDutyActive) return true;
  return s.mode === 'vehicle' ? s.eyeVehicle : s.mode === 'transit' && s.riding;
}

/** Čistá rozhodovací tabulka kontextu dotykového ovládání a gamepadu. */
export function resolveTouchContext(s: TouchContextState): TouchContext {
  if (!s.started) return 'hidden';
  if (s.paused) return 'hidden';
  if (s.uiOpen) return 'ui';
  if (s.dronePiloting) return 'drone';
  if (s.birdFlying && !s.uiOpen) return 'bird';
  if (s.boxingControlsActive) return 'boxing';
  if (s.bmxRiding) return 'bmx';
  if (s.boardRiding) return 'board';
  if (s.tableTennisActive) return 'table-tennis';
  if (s.basketballActive) return 'basketball';
  if (s.ballSportsActive) return 'ball';
  if (s.mode === 'vehicle') {
    const kind = s.vehicleKind;
    return kind === 'plane' ? 'plane' : kind === 'kayak' ? 'kayak' : kind === 'paddleboard' ? 'paddleboard' : kind === 'rowboat' ? 'rowboat' : 'vehicle';
  }
  if (s.mode === 'skydive') return 'skydive';
  if (s.mode === 'climbing' && s.ladderActive) return 'ladder';
  if (s.mode === 'climbing') return 'climbing';
  if (s.mode === 'transit') return s.tramDriverActive || s.busDriverShift || s.funicularDutyActive ? 'tram' : s.ferryDriverActive ? 'ferry' : 'transit';
  if (s.mode === 'cutscene') {
    if (s.balloonActive) return 'balloon';
    return s.bungeeActive || s.sightseeingVoyage || s.performanceActive ? 'foot' : 'ui';
  }
  return 'foot';
}

/** Páčka a akční tlačítka patří jen do hry; mapa i ostatní panely je schovají. */
export function touchPlayActive(ctx: TouchContext, mapOpen = false): boolean {
  return !mapOpen && ctx !== 'ui' && ctx !== 'hidden';
}

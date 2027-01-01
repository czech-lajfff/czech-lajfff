import type { Bore } from '../roads/tunnels';
import type * as THREE from 'three';
import type { GameMode } from './gameMode';
import type { Input } from './Input';
import type { GameTime } from './GameTime';
import type { Collision } from '../world/Collision';
import type { Terrain } from '../world/Terrain';
import type { Player } from '../player/Player';
import type { CameraRig } from '../player/CameraRig';
import type { TransitData } from '../data/types';
import type { WorldStream } from '../world/WorldStream';
import type { HUD } from '../ui/HUD';
import type { Economy } from '../activities/Economy';
import type { AudioFx } from '../audio/AudioFx';
import type { Settings } from '../settings/Settings';
import type { Weather } from '../city/Weather';
import type { SportSession } from '../sports/SportSession';
import type { Pedestrians } from '../city/Pedestrians';
import type { WantedSystem } from '../law/wanted';

/** Sdílený kontext, který dostávají všechny herní systémy. */
export interface GameCtx {
  readonly gameMode: GameMode;
  scene: THREE.Scene;
  readonly renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  input: Input;
  time: GameTime;
  /** sekundy skutečně odsimulované od startu hry; v pauze a při zastavené kartě stojí */
  readonly simTime: number;
  collision: Collision;
  /** Tunely; výstup z vozidla v nich nesmí skončit na povrchu. */
  readonly vehicles?: { readonly bores: readonly Bore[] };
  advanceDoorTraffic?(dt: number, door: { x: number; z: number }): void;
  readonly parking?: Pick<import("../vehicles/StreetParking").StreetParking, "cameraObstaclesNear">;
  terrain: Terrain;
  player: Player;
  rig: CameraRig;
  /** svět po dlaždicích: onTileLoaded / onTileUnloaded, viz WorldStream */
  world: WorldStream;
  transit: TransitData;
  hud: HUD;
  economy: Economy;
  audio: AudioFx;
  /** společná časomíra a místní sportovní rekordy */
  readonly sport: SportSession;
  readonly peds: Pedestrians;
  /** shared police-attention state; legal pursuit is deliberately outside this meter */
  wanted: WantedSystem;
  /** nastavení hry (kvalita, dohled, hlasitosti); změny hlásí Game.settingsChanged */
  settings: Settings;
  /** fade do černa; zavolá cb po splnění `ready` (čeká nejvýš 1,5 s) a drží jej do dokončení cb */
  fade(cb: () => void | Promise<void>, ready?: Promise<unknown>): Promise<void>;
  /** interakční kandidáti — systémy je registrují každý snímek */
  offerInteraction(i: Interaction): void;
  /** immediate autosave after a witnessed incident, so reloading cannot discard the alert */
  save(manual?: boolean): boolean;
  /** hráč je venku ve městě: ne v interiéru (má vlastní souřadnice kolem 0, 0 = Staroměstské náměstí) ani v metru */
  readonly outdoors: boolean;
  /** hráč stojí pěšky venku a obrazovka se nezatmívá: jen tehdy ho smí přemístit taxi, cesta na letiště nebo směna tramvaje */
  readonly canTravel: boolean;
  /** režim Jízda smí vyměnit prostředek i z vozidla; jen venku a mimo zatmívačku */
  readonly canSwapRide: boolean;
  /** nástup do práce: opilou nebo vyčerpanou postavu odmítne, řekne proč a vrátí true */
  refuseUnfit?(): boolean;
  /** průvodce ještě čeká na první fotku: vyhlídka na orloji se zatím nenabízí */
  readonly awaitingFirstPhoto?: boolean;
  /** poloha hráče ve městě; v interiéru a v metru poslední místo venku */
  readonly cityPos: { x: number; z: number };
  /** střed oživeného města, když se hráč dívá odjinud než ze své postavy (dron); jinak nevyplněný */
  readonly viewCenter?: THREE.Vector3 | null;
  /** počasí města; systémy čtou stav z jednoho zdroje pravdy v kontextu */
  readonly weather: Pick<Weather, 'enabled' | 'p' | 'temp' | 'seed' | 'windSpeed'>;
}

export interface TouchCarAction {
  kind: 'enter' | 'exit';
  prompt: string;
}

export interface Interaction {
  /** klávesa (E nebo F) */
  key: 'KeyE' | 'KeyF';
  label: string;
  /** vzdálenost k hráči (nejbližší vyhrává) */
  dist: number;
  /** resolve this action ahead of ordinary interactions for the same key (active combat, exit, etc.) */
  priority?: boolean;
  /** na dotyku napíše `label` (nebo tento kratší text) přímo na tlačítko místo písmene klávesy; jen krátké texty */
  onButton?: boolean | string;
  touchCar?: TouchCarAction;
  action: () => void;
}

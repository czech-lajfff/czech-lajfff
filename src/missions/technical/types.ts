import type { BufferGeometry, Object3D } from 'three';
import type { GameCtx } from '../../core/ctx';
import type { Weather } from '../../city/Weather';
import type { TKey } from '../../i18n';
import type { UltraPart } from '../../settings/graphicsParts';
import type { VehicleManager } from '../../vehicles/Vehicles';

/** Postavy a předměty zásahu mimo jednu sloučenou geometrii kroku (skla, další vozy, lidé). */
export interface JobScene {
  step(step: number): void;
  update(dt: number): void;
  dispose(): void;
}

/** Podrobný model kroku v Ultra, nahradí běžnou geometrii. */
export interface JobDetail { object: Object3D; dispose(): void }

/** Místní souřadnice: X napříč ulicí, Z podél ní. Jedna sloučená geometrie na krok. */
export interface Job {
  id: string;
  name: TKey;
  unavailable: TKey;
  available(w: Weather): boolean;
  blocksRoad: boolean;
  sidewalk?: boolean;
  /** leží přes celou ulici: nakloní se podle svahu, změřeného tak daleko napříč a podél ulice (m) */
  lies?: { across: number; along: number };
  /** `seconds` = skutečná délka práce; `runs` = stroj po spuštění běží sám, stačí zůstat poblíž */
  steps: readonly { label: TKey; seconds: number; runs?: boolean }[];
  /** `day` = den v roce (listí na stromu) */
  geometry(step: number, width: number, day?: number): BufferGeometry;
  /** Tmavá skvrna tam, kde běžný model leží na zemi (barva vrcholů RGBA); takový model také vrhá stín. */
  shade?(step: number, width: number): BufferGeometry;
  /** Model má tenké listy: kreslí se z obou stran. */
  thin?: boolean;
  /** Podrobný model pro Ultra s prvkem `part`; modul se stáhne až při výjezdu. */
  ultra?: { part: UltraPart; load(): Promise<(step: number, width: number, day: number) => JobDetail> };
  scene?(ctx: GameCtx, weather: Weather, at: { x: number; z: number; heading: number; width: number }, vehicles: VehicleManager, seed: number): JobScene;
}

// Trasa benchmarku: pět krátkých scén s pevným místem, časem, počasím a pohybem kamery.
import type { WeatherType } from '../city/weatherModel';
import type { TKey } from '../i18n';

export interface Scene {
  id: 'square' | 'bridge' | 'night' | 'snow' | 'flight';
  /** odkud kam kamera jede (zeměpisná šířka a délka) a její výška nad zemí v metrech */
  from: readonly [number, number];
  to: readonly [number, number];
  height: number;
  /** pohled na začátku a na konci, radiány; 0 = jih, π/2 = východ */
  yaw: readonly [number, number];
  pitch: number;
  hour: number;
  weather: WeatherType;
  wet?: number;
  snow?: number;
  /** v rychlém testu */
  quick?: true;
}

export const ROUTE: readonly Scene[] = [
  // Staroměstské náměstí s davem a trhem
  { id: 'square', from: [50.08745, 14.42070], to: [50.08740, 14.42125], height: 1.7, yaw: [0.6, 2.4], pitch: 0.02, hour: 12, weather: 'clear', quick: true },
  // Karlův most, hladina a Hrad za nízkého Slunce
  { id: 'bridge', from: [50.08600, 14.41395], to: [50.08655, 14.41180], height: 3, yaw: [-2.0, -1.2], pitch: 0.03, hour: 15, weather: 'cloudy' },
  // Václavské náměstí v noci za deště, lampy a mokrá dlažba
  { id: 'night', from: [50.08130, 14.42760], to: [50.08230, 14.42620], height: 1.8, yaw: [2.5, 2.9], pitch: 0.03, hour: 20, weather: 'rain', wet: 1, quick: true },
  // sněžení na Malé Straně
  { id: 'snow', from: [50.08790, 14.40420], to: [50.08840, 14.40300], height: 2, yaw: [-2.4, -1.4], pitch: 0, hour: 11, weather: 'snow', snow: 0.9 },
  // průlet nad středem města
  { id: 'flight', from: [50.08000, 14.43000], to: [50.08900, 14.41000], height: 150, yaw: [-2.3, -2.3], pitch: 0.28, hour: 12, weather: 'clear', quick: true },
];

export const sceneName = (id: Scene['id']): TKey => `bench.scene.${id}`;
export const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

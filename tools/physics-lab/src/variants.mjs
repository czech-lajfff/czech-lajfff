// Porovnávané varianty. Rapier má dvě: vestavěný podvozek a vlastní vrstvu kol; SIMD sestavení je jen pro výkon.
import { initHavok } from './havok.mjs';
import { initJolt } from './jolt.mjs';
import { initRapier } from './rapier.mjs';

const cache = new Map();
const once = (k, f) => { if (!cache.has(k)) cache.set(k, f()); return cache.get(k); };
export const VARIANTS = {
  'rapier-vestaveny': { name: 'Rapier, vestavěný podvozek', color: '#d97a2b', load: () => once('r', () => initRapier()), opt: { car: 'vestaveny' } },
  'rapier-vlastni': { name: 'Rapier, vlastní kola', color: '#2f7fd1', load: () => once('r', () => initRapier()), opt: { car: 'vlastni', cast: 'shape' } },
  jolt: { name: 'Jolt', color: '#3a9b5c', load: () => once('j', initJolt), opt: { cast: 'shape' } },
};
export const PERF_ONLY = {
  'rapier-vlastni-paprsek': { name: 'Rapier, vlastní kola, paprsek', load: () => once('r', () => initRapier()), opt: { car: 'vlastni', cast: 'ray' } },
  'rapier-simd': { name: 'Rapier SIMD, vlastní kola', load: () => once('rs', () => initRapier(true)), opt: { car: 'vlastni', cast: 'shape' } },
  'jolt-paprsek': { name: 'Jolt, paprsek', load: () => once('j', initJolt), opt: { cast: 'ray' } },
  havok: { name: 'Havok (jen předměty)', load: () => once('h', () => initHavok()), opt: {}, propsOnly: true },
};

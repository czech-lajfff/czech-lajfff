// Přihláška přípravy podrobných postav (ultraReadyPeople.ts) k úrovni Ultra. Mimo Ultra se nic nestahuje.
import type { Camera, Scene, WebGLRenderer } from 'three';
import { ultraMode } from '../../render/ultraMode';
import type { DressWeather } from '../generator';
import type { ReadyPeople } from './ultraReadyPeople';

export interface ReadyContext {
  renderer: WebGLRenderer; scene: Scene; camera: Camera;
  /** hotový řetězec Ultra: klíč programu závisí na cíli kreslení, světlech a odlescích */
  ready: () => Promise<void>;
  /** podle čeho se lidé venku právě oblékají */
  dress: () => DressWeather;
}

/**
 * Vrácená funkce pod načítací obrazovkou počká na přípravu nejvýš `ms`; co se nestihne, doběhne na úvodní obrazovce.
 * Mimo Ultra je hotová hned.
 */
export function registerUltraReady(ctx: ReadyContext): (ms: number) => Promise<void> {
  let people: ReadyPeople | null = null;
  ultraMode.register({
    name: 'příprava postav', part: 'people',
    load: async () => { const m = await import('./ultraReadyPeople'); return { m, data: await m.loadReady(ctx.dress()) }; },
    apply: ({ m, data }) => (people = new m.ReadyPeople(ctx, data)).done,
    remove: () => { people?.dispose(); people = null; },
  });
  return async (ms) => {
    const until = performance.now() + ms, wait = (t: number) => new Promise<void>((go) => setTimeout(go, Math.max(0, t)));
    // data se stahují od zapnutí Ultra, souběžně s dlaždicemi; na pomalém připojení až po načtení, tam se nečeká
    while (!people && ultraMode.has('people') && !ultraMode.held && performance.now() < until) await wait(16);
    if (people) await Promise.race([(people as ReadyPeople).done.catch(() => {}), wait(until - performance.now())]);
  };
}

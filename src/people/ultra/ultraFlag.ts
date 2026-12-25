// Přepínač postav Ultra. Řídí ho úroveň grafiky (`Game.applySettings`, docs/ULTRA.md); ladicí parametr `?postavy=ultra`
// je zapne i mimo Ultra, například v kontrolní scéně tests/dev/people-ultra-fixture.html, která nemá Game.
const forced = typeof location !== 'undefined' && new URLSearchParams(location.search).get('postavy') === 'ultra';
let on = false;
const listeners = new Set<() => void>();

export function ultraPeople(): boolean { return forced || on; }

// Podrobná postava hráče mimo Ultra (střední a vysoká kvalita). Zatím jen s `?postava=podrobna`, dokud zjednodušené sítě nemají všechno oblečení.
const lightTest = typeof location !== 'undefined' && new URLSearchParams(location.search).get('postava') === 'podrobna';
let lightWanted = false, lightReleased = false;

/** kreslí se podrobně jen hráč? V Ultra ne, tam jsou podrobní všichni. */
export function lightPlayer(): boolean { return lightWanted && lightReleased && !ultraPeople(); }

function changeLight(change: () => void): void {
  const before = lightPlayer();
  change();
  if (lightPlayer() !== before) for (const f of [...listeners]) f();
}
/** dovoluje to nastavená kvalita? */
export function setLightPlayer(value: boolean, test = lightTest): void { changeLight(() => { lightWanted = value && test; }); }
/** město je vidět, nebo hráč otevřel editor: data podrobné postavy se smí stáhnout */
export function releaseLightPlayer(): void { if (!lightReleased) changeLight(() => { lightReleased = true; }); }

export function setUltraPeople(value: boolean): void {
  if (value === on) return;
  on = value;
  if (!forced) for (const f of [...listeners]) f();
}

/** odběr změny přepínačů; vrací odhlášení */
export function onUltraPeople(f: () => void): () => void {
  listeners.add(f);
  return () => { listeners.delete(f); };
}

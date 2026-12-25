// Posun pouze hodin a kalendáře, nikoli časovačů simulace či requestAnimationFrame.
// Výchozí zimní poledne v Praze; sezónní geometrie vzniká už před tlačítkem Start.
export const fixClock = (page, [y, m, d, utcHour = 11] = [2026, 12, 10]) =>
  page.addInitScript((start) => {
    const Real = Date, offset = start - Real.now();
    window.Date = class extends Real {
      constructor(...args) { if (args.length) super(...args); else super(Real.now() + offset); }
      static now() { return Real.now() + offset; }
    };
  }, Date.UTC(y, m - 1, d, utcHour));

/**
 * Dveře obchodů a podniků podle obecného odhadu místo skutečných hodin z OSM, takže v běžnou denní dobu mají otevřeno.
 * Pro testy, které zkoušejí polohu vchodů, ne otevírací dobu. Volat před `goto`; potraviny (`groceries.json`) zůstávají skutečné.
 */
export const estimatedOpenings = page => page.route('**/data/shop-openings.json', route =>
  route.fulfill({ json: { version: 1, snapshot: '', hours: [], ids: [], at: [], ban: [] } }));

// Po inicializaci hry (i po reloadu). Scénář si pak může nastavit déšť, noc apod.
export const clearWeather = (page) => page.evaluate(() => {
  window.game.city.realWeather = false;
  window.game.city.weather.force('clear', 48, true);
});

/** Snímky a měření musí běžet v úrovni, kterou skript žádá: bez `?quality=` začíná prohlížeč bez grafické karty v 'low'. */
export const checkQuality = async (page, want) => {
  const got = await page.evaluate(() => window.game?.settings?.quality);
  console.log('kvalita:', got);
  if (got !== want) throw new Error(`Skript žádá kvalitu „${want}“, ale simulace běží v „${got}“`);
};

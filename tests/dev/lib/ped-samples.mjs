// Pomůcka pro prohlížečové testy hustoty: importuje se uvnitř page.evaluate z vývojového serveru.
import { Pedestrians } from '/src/city/Pedestrians.ts';
import { weatherCrowdFactor } from '/src/city/weatherModel.ts';
import { mulberry32 } from '/src/core/util.ts';
import { CrossingIndex } from '/src/roads/crossings.ts';

// Volat po načtení okolí a silničního grafu. Jeden synchronní běh nepustí mezi kroky
// hlavní smyčku hry: hráč stojí na místě a vozidla z jiné časové osy do vzorku nevstupují.
export function samplePedestrians(game, { x, z, tileRadius, samples, seconds }, measure) {
  const live = game.city.peds, weather = game.city.weather.p;
  const P = new Pedestrians(live.ctx, game.people);
  const umbrellas = P.view.umbrellas;
  game.scene.remove(umbrellas);
  umbrellas.geometry.dispose(); umbrellas.material.dispose();
  P.view.write = () => {}; // měříme simulaci, ne viditelnost podle kamery
  P.density = live.density;
  P.dress = { ...live.dress };
  P.rain = Math.max(weather.rain, weather.snow * 0.4);
  P.weatherFactor = weatherCrowdFactor(weather);

  const traffic = game.roads.traffic;
  const crossings = new CrossingIndex(live.roads.graph, traffic.carDegree, traffic.crossings.stops);
  P.setRoads({ ...live.roads, crossings, signalTime: () => P.now, cars: () => [], transit: () => [], siren: () => null });
  // Pořadí zdrojů určuje výběr podle váhy i to, která část náhodné posloupnosti
  // připadne které ploše při generování okruhů (#485).
  const tiles = game.world.tilesNear(x, z, tileRadius).sort((a, b) => a.tx - b.tx || a.tz - b.tz);
  for (const tile of tiles) crossings.ensureTile(tile.key);
  for (const tile of tiles) P.addChunk(tile.key, tile.data.roads, tile.data.areas);
  // Postav i okrajové trasy dřív, než je může prvně potřebovat chodec na přechodu.
  P.rnd = mulberry32(77);
  for (const src of P.sources.query(x, z, tileRadius + game.world.manifest.tileSize * Math.SQRT2)) P.build(src);

  const dt = 0.05, steps = Math.round(seconds / dt);
  return Array.from({ length: samples }, (_, k) => {
    P.peds = []; P.timer = 0; P.hitTimer = 0; P.now = 0;
    P.rnd = mulberry32(77 + k); P.lookRnd = mulberry32(78 + k);
    P.tours.update(P.ctx, P.dress, P.rain);
    for (let i = 0; i < steps; i++) P.update(dt);
    return measure(P);
  });
}

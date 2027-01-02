import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { walkRailGuards } from '../../src/world/walkRailGuards';
import { blockedRoads } from '../lib/road-scan';
import { blocked, walkRoutes, walkWorld } from '../lib/walk-routes';
import { walkRailFile, walkRailSupport } from '../lib/walk-rails';

// Zábrany lávek a schodů nesmějí nic přehradit: chůze a jízda po všech osách desek, schodů a ulic kolem nich
// oběma směry s přesahem za oba konce. Po změně dat: npx vite-node tools/build-walk-rail-openings.ts
it('žádná zábrana lávky nebo schodů nepřehradí cestu', async () => {
  const world = await walkWorld();
  const guards = world.bridges.walkGuards;
  expect(guards.length).toBeGreaterThan(2_000);
  // Hra bere úseky ze souboru: musí přesně odpovídat pravidlu nad dnešními mosty, terénem a výjimkami.
  const stale = 'src/data/walkRails.json neodpovídá mostům, terénu nebo výjimkám. Přegeneruj ho: npm run data:walkrails';
  const stored = readFileSync(new URL('../../src/data/walkRails.json', import.meta.url), 'utf8');
  expect(stored === walkRailFile(world.bridges, world.terrain), stale).toBe(true);
  expect(guards).toEqual(walkRailGuards(world.bridges.walkRails, walkRailSupport(world.bridges, world.terrain)));
  const without = world.collision([]), withGuards = world.collision(guards);
  const stopped = walkRoutes(world, guards).flatMap((r) => blocked(r, without, withGuards) ?? []);
  expect(stopped.map((b) => `${b.route.kind} ${b.route.id} u ${b.x.toFixed(1)}, ${b.z.toFixed(1)}`)).toEqual([]);

  // Osy všech sjízdných cest (i servisních) nesmí žádná zábrana na deskách (zábradlí, svodidla, parapety)
  // přehradit, po zemi ani na desce, kam cesta vede. Nová skupina zábran je tím hlídaná sama.
  // Starší výjimky [cesta, x, z]: plné parapety mostů, které zastaví jen auto vyvezené na desku asi 2 m nad
  // terénem; z druhé strany se tam po zemi projede. Platí jen pro průjezd po desce, po zemi test hlásí i tady.
  // Známá místa bez výjimky: na 61599604 (3545, 4673 a 3578, 4703) a 353606374 (4360, 5267) vede osa po okraji
  // desky, svodidlo je v pruhu otevřené a vedle je pád 2 až 2,4 m, jako dřív. V prohlížeči neověřené.
  const older = [[73227620, -965, 5602], [11096206, -1121.5, 5267.3], [9043581, 5089, 5850], [481198497, 5086, 5852],
    [472230371, 650, 2956], [175803444, 1139, -915], [12030879, 1436, 3825], [586742030, 4786, 5447]];
  // 586742030: osa po okraji desky, zábradlí tu zůstává zavřené (pád přes 2 m); auto po desce jen odsune dovnitř
  // a jízda projede stejně jako dřív.
  older.push([586742030, 4774.5, 5398]);
  const closed = blockedRoads(world, world.bridges.deckGuards, world.only([]), world.only(world.bridges.deckGuards),
    // 504884256: parapet rampy nad silnicí. Auto i chodec tu stojí na desce ve stejné výšce, řez by chodce pustil
    // z rampy dolů (highDeckBridges, most 1059173643), proto zůstává zavřený jako ve vydání 160.
    (id, x, z, above) => (id === 504884256 && Math.hypot(x - 1137.1, z + 612.7) < 4)
      || (above > 1 && older.some(([road, ox, oz]) => road === id && Math.hypot(x - ox, z - oz) < 4)));
  expect(closed.map((c) => `${c.id} u ${c.x.toFixed(1)}, ${c.z.toFixed(1)}`)).toEqual([]);
}, 600_000);

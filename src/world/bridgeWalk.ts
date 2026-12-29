/** Chodník mostovky po stranách vozovky (m): silniční most je širší než jízdní pás z OSM, úzká lávka jen o lem. */
export const bridgeWalk = (w: number): number => (w >= 6 ? 2 : 0.3);

/** odstup lampy od kraje vozovky (m): u zábradlí, za trasou chodců */
export const BRIDGE_LAMP = 1.5;
/** odstup chodců od kraje vozovky (m): mezi obrubou a lampami */
const BRIDGE_WALKER = 0.8;

/** kudy (m od osy) jdou chodci po mostě: `walk` po chodníku mostovky, `inner` náhradní trasa, kde ho vlastní model mostu vedle osy nemá */
export function bridgeWalker(w: number): { walk: number; inner: number } {
  const inner = Math.max(0.8, w / 2 - 0.9), side = bridgeWalk(w);
  return { walk: side > 1 ? w / 2 + BRIDGE_WALKER : inner, inner };
}

/** Lávky na Výtoni nemají vlastní řadu pouličních stožárů. */
export const vytonWalks = new Set([31729914, 31729915, 31729916, 31729917]);

/**
 * Štvanická lávka (HolKa, 2023) a nová Trojská lávka (2020) mají podle dokumentace a fotografií osvětlení
 * integrované v madle zábradlí a otevřené zábradlí — na mostovce nestojí vysoké pouliční stožáry ani kamenná zeď.
 */
export const handrailLitWalks = new Set([1020334254, 1020334256, 1094085137, 1109599005, 12221515]);

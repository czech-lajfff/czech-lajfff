import type { WorldStream } from '../world/WorldStream';

/** Před prvním panoramatem ještě neběží animace. Nečekáme mezi každými
 * dvanácti dlaždicemi na další snímek, ale necháme prohlížeč obsloužit zprávy a ukazatel. */
export async function prepareTitleBlocks(
  world: Pick<WorldStream, 'lodDone' | 'lodFailed' | 'lodPending' | 'pumpLod'>,
  preloadMs: number,
): Promise<void> {
  const end = performance.now() + (preloadMs < 5000 ? 400 : 7900);
  while (!world.lodDone && !world.lodFailed) {
    const remaining = end - performance.now();
    if (remaining <= 0) return;
    if (world.lodPending) {
      world.pumpLod(Math.min(12, remaining));
      if (world.lodDone) return;
    }
    await new Promise<void>(resolve => setTimeout(resolve, world.lodPending ? 0 : 16));
  }
}

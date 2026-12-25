import { assembled } from './props';
import { Sawdust } from '../../effects/sawdust';
import { fallenTree, sawSpots, trunkShade, trunkHalf } from './treeModel';
import type { Job } from './types';

export const job: Job = {
  id: 'tree', name: 'tech.tree', unavailable: 'tech.calm',
  available: w => w.gustSpeed >= 14, blocksRoad: true, lies: { across: 2, along: 1 },
  steps: [{ label: 'tech.saw', seconds: 240 }, { label: 'tech.clear', seconds: 420 }],
  geometry: (step, width, day = 200) => assembled(fallenTree(width, step > 0, day)),
  thin: true,
  shade: (step, width) => trunkShade(trunkHalf(width), step > 0),
  // Po rozřezání zůstanou v místech řezů piliny.
  scene: (ctx, weather, { x, z, heading, width }) => {
    const dust = new Sawdust(x, z, heading, sawSpots(trunkHalf(width)), (px, pz) => ctx.collision.standAt(px, pz), weather.groundUniforms?.uWet);
    ctx.scene.add(dust.mesh);
    return {
      step(step) { if (step === 1) dust.show(); },
      update() {},
      dispose() { dust.dispose(); },
    };
  },
  ultra: {
    part: 'trees',
    load: async () => {
      const m = await import('./ultraTree');
      if (!m.ready()) throw new Error('textury stromů ještě nedorazily');
      return m.ultraTree;
    },
  },
};

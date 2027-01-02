// Trasa těsně u obrubníku: ani úhyb před hráčem chodce neposune za něj do vozovky.
import { expect, it } from 'vitest';
import { pedRig } from './support/pedRig';

const CURB = 0.2;

it.each([-0.2, 0, 0.2])('před hráčem %s m od osy chodec nepřekročí obrubník', (at) => {
  const { ctx, peds, inner } = pedRig(0, 0);
  peds.addChunk('0,0', [{ id: 1, t: 'footway', w: 3, p: new Float32Array([-200, 0, 200, 0]) }] as never, []);
  for (let i = 0; i < 300 && !inner.peds.length; i++) peds.update(1 / 15);
  const walker = inner.peds.find((p) => !p.group)!;
  expect(walker, 'žádný chodec').toBeDefined();
  inner.timer = 1e9;
  Object.assign(walker.path, { curb: CURB });
  Object.assign(walker, { s: 200, dir: 1, x: 0, z: 0, lat: 0, latDir: 1, side: 0, pause: 0, runner: false, dog: undefined });
  inner.peds.length = 0; inner.peds.push(walker);
  Object.assign(ctx, { outdoors: true }); Object.assign(ctx.player, { mode: 'foot' });
  ctx.player.pos.set(walker.x + 2, 0, walker.z + at);
  let most = 0, dodged = false;
  for (let i = 0; i < 90; i++) {
    peds.update(1 / 15);
    most = Math.max(most, Math.abs(walker.lat));
    dodged ||= walker.side !== 0;
  }
  expect(dodged, 'k hráči došel').toBe(true);
  expect(most).toBeLessThanOrEqual(CURB + 1e-6);
});

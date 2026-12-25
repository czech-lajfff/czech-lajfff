// Pevné oči před portálem a uvnitř; stejný skript funguje proti main i větvi.
import { decodeTerrain } from '../../src/data/worldCodec.mjs';
import { toLatLon } from '../../tools/lib/proj.mjs';
import { shootViews, pos } from './lib/fixed-views.mjs';

const gameUrl = process.env.GAME_URL ?? 'http://localhost:5173/';
const ter = decodeTerrain(await fetch(new URL('data/terrain.bin', gameUrl)).then((r) => r.arrayBuffer()));
function view(name, x, z, tx, tz) {
  const gx = (x - ter.x0) / ter.cell, gz = (z - ter.z0) / ter.cell;
  const ix = Math.floor(gx), iz = Math.floor(gz), a = gx - ix, b = gz - iz;
  const i = iz * ter.nx + ix, h = ter.heights;
  const y = ((h[i] * (1 - a) + h[i + 1] * a) * (1 - b) + (h[i + ter.nx] * (1 - a) + h[i + ter.nx + 1] * a) * b);
  return [name, ...toLatLon(x, z), ...toLatLon(tx, tz), -0.02, 0.5, y + 1.65];
}
await shootViews({
  views: [
    view('rokoko', 378, 648.8, 363, 664.4),
    view('ungelt', 207, -59.6, 228, -60.6),
    view('rokoko-uvnitr', 362, 665.4, 348, 680),
  ],
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }, { label: 'noc', date: '2026-06-15', hour: 23 }],
  out: pos[0] ?? 'test-results/passage-shots',
  only: pos.slice(1).length ? pos.slice(1) : undefined,
  settle: 1.5,
  prepareView: (page) => page.waitForFunction(() => window.game.world.pendingApply === 0),
});

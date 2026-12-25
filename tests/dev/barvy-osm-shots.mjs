// A/B omítek a krytin: stejný skript proti serveru větve i worktree main.
import { arg, pos, shootViews } from './lib/fixed-views.mjs';
import { checkRenderer } from '../lib/browser.mjs';

const streetViews = [
    ['narodni', 50.08159, 14.41590, 50.08142, 14.41586, -0.13, 0.3],
    ['nerudova', 50.08851, 14.39930, 50.08850, 14.39680, -0.035, 0.3],
    ['vaclavske', 50.08425, 14.42411, 50.08454, 14.42392, -0.08, 0.3],
    ['vinohrady', 50.07820, 14.43232, 50.07808, 14.43234, -0.12, 0.3],
    ['zizkov', 50.08351, 14.46013, 50.08377, 14.46015, -0.08, 0.3],
    ['karlin', 50.09417, 14.46190, 50.09445, 14.46181, -0.06, 0.3],
];
const reviewViews = [
  ['klementinum', 50.08623, 14.41570, 50.08671, 14.41643, -0.15, 0.3, 43],
  ['letohradek', 50.09357, 14.40458, 50.09386, 14.40515, -0.06, 0.3],
  ['bilek', 50.09516, 14.40867, 50.09538, 14.40842, -0.12, 0.3],
  ['manesova', 50.07784, 14.44540, 50.07768, 14.44542, -0.22, 0.3],
  ['rasinovo', 50.07438, 14.41326, 50.07397, 14.41365, 0.18, 0.3, 15],
  ['muzeum', 50.07933, 14.43026, 50.07895, 14.43092, -0.75, 0.3],
];
const views = process.argv.includes('--review') ? reviewViews : streetViews;
const only = arg('only', '').split(',').filter(Boolean);
let rendererChecked = false;

await shootViews({
  views,
  only: only.length ? only : undefined,
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  out: pos[0] ?? 'test-results/barvy-osm',
  prepareView: async (page) => {
    if (rendererChecked) return;
    await checkRenderer(page);
    rendererChecked = true;
  },
});

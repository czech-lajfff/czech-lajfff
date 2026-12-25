// Shodné pevné pohledy na tři mosty, ve dne i v noci; adresář vně repozitáře.
// Use: GAME_URL=http://localhost:5190/ node tests/dev/bridges-215-shots.mjs [output-directory]
import { pos, shootViews } from './lib/fixed-views.mjs';

await shootViews({
  views: [
    ['cech-nabrezi', 50.09379, 14.41847, 50.09303, 14.41703, -0.035, 0.1, 7.6],
    ['cech-most', 50.09197, 14.41767, 50.09293, 14.41712, -0.10, 0.1, 8.5],
    ['legii-nabrezi', 50.08046, 14.40832, 50.08133, 14.40994, 0.025, 0.1, 8.6],
    ['legii-most', 50.08124, 14.40782, 50.08130, 14.40855, -0.09, 0.1, 9.3],
    ['manes-nabrezi', 50.09065, 14.41227, 50.08950, 14.41279, 0.01, 0.6, 5.4],
    ['manes-most', 50.08940, 14.41330, 50.08980, 14.41185, 0.04, 0.6, 9.0],
  ],
  states: [
    { label: 'den', date: '2026-06-15', hour: 13 },
    { label: 'noc', date: '2026-06-15', hour: 23 },
  ],
  out: pos[0] ?? 'test-results/bridges-215-shots',
  cols: 2,
  only: pos[1]?.split(','),
});

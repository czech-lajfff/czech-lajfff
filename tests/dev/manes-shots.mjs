// Shodné pohledy na main i větvi. První pohled drží Alšovo nábřeží po pravici, druhý je od Klárova po vodě.
import { pos, shootViews } from './lib/fixed-views.mjs';

await shootViews({
  views: [
    ['alsovo-nabrezi', 50.088056, 14.41372, 50.08954, 14.41270, 0.005, 0.6, 5.6],
    ['malostranske-nabrezi', 50.09065, 14.41227, 50.08950, 14.41279, 0.01, 0.6, 5.4],
    ['mostovka', 50.08940, 14.41330, 50.08980, 14.41185, 0.04, 0.6, 9.0],
    ['zhlavi-z-reky', 50.08917, 14.41239, 50.08954, 14.41283, -0.07, 0.6, 2.7],
  ],
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  out: pos[0] ?? 'test-results/manes-shots',
  only: pos[1]?.split(','),
});

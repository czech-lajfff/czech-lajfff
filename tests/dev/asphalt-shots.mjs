// Povrch pod nohama a při pohledu do dálky; shodné kamery pro obě verze.
import { pos, shootViews } from './lib/fixed-views.mjs';

await shootViews({
  out: pos[0] ?? 'test-results/asfalt', cols: 2,
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  views: [
    ['vinohradska', 50.0770486, 14.4452587, 50.0770494, 14.4452810, 0.65, 0.08],
    ['narodni', 50.0817570, 14.4167888, 50.0817626, 14.4168094, 0.65, 0.08],
    ['smetanovo', 50.0847374, 14.4136597, 50.0847238, 14.4136523, 0.65, 0.08],
    ['poklop', 50.0771653, 14.4461197, 50.0771797, 14.4461179, 0.68, 0.08],
    ['zaplata', 50.0771172, 14.4461058, 50.0771486, 14.4461019, 0.53, 0.08],
    ['dalka', 50.07702, 14.4455, 50.07716, 14.4489, 0.04, 0.08],
  ],
});

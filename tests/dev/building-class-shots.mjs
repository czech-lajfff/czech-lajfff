// Kamery podle předloh z Commons, další tři ulice jako kontrola původních stylů.
import { pos, shootViews } from './lib/fixed-views.mjs';
await shootViews({ out: pos[0] ?? 'test-results/fasady', states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  views: [
    ['pankrac', 50.051778, 14.435417, 50.05189, 14.43443, -0.22, 0.08],
    ['karlin', 50.094333, 14.441944, 50.09432, 14.44351, -0.16, 0.08],
    ['delnicka', 50.10322, 14.4488, 50.10326, 14.4521, -0.07, 0.08],
    ['manesova', 50.07777, 14.442, 50.0783316, 14.4381353, -0.07, 0.08],
    ['celetna', 50.08714, 14.4251, 50.08722, 14.4232, -0.07, 0.08],
  ] });

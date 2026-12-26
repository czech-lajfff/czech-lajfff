import { pos, shootViews } from './lib/fixed-views.mjs';

const out = pos[0] ?? 'test-results/gardens';
await shootViews({
  out, cols: 2, settle: 0.4,
  metricsPath: out + '/pohledy.json', diagnosticsPath: out + '/konzole.json',
  states: [{ label: 'poledne', date: '2026-06-15', hour: 12 }],
  views: [
    ['baterie-ulice', 50.0911341, 14.3674459, 50.0912612, 14.3674368, -0.4421657, 0.08, 161.3520064],
    ['baterie-shora', 50.0909016, 14.3674368, 50.0913011, 14.3674417, 0.85, 0.08, 207.2],
    ['kratky-lan-ulice', 50.0962841, 14.3630212, 50.0963476, 14.3627103, -0.4072078, 0.08, 97.0987467],
    ['kratky-lan-shora', 50.0965274, 14.3631944, 50.0963262, 14.362607, 0.85, 0.08, 147.9],
    ['kubisova-ulice', 50.1193797, 14.458384, 50.1195352, 14.4582894, -0.5570246, 0.08, 63.8863753],
    ['kubisova-shora', 50.1191755, 14.4582894, 50.1195689, 14.4582878, 0.85, 0.08, 116.9],
    ['cihelna-ulice', 50.0463586, 14.4239633, 50.0465586, 14.4240216, -0.1774266, 0.08, 52.0320332],
    ['cihelna-shora', 50.046318, 14.4236062, 50.0466165, 14.4240737, 0.85, 0.08, 94],
  ],
});

// Zeleň během roku (#208): stejné záběry z Karlova a Václavského náměstí, Letné a Petřína v červnu, říjnu, lednu
// a dubnu. Pevná kamera, 13 h, jasno, kvalita medium, simulace stojí (tests/dev/lib/fixed-views.mjs).
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/season-shots.mjs [výstupní složka] [filtr míst]
//   [--dates=2026-06-15,…] [--hour=13] [--snow=0.8] [--quality=medium]; PW_SWIFTSHADER=1 → softwarové WebGL (cloud)
import { arg, pos, shootViews } from './lib/fixed-views.mjs';

const hour = +arg('hour', 13), snow = +arg('snow', 0);
await shootViews({
  out: pos[0] ?? 'test-results/seasons', only: pos[1]?.split(','),
  states: arg('dates', '2026-06-15,2026-10-25,2027-01-15,2026-04-24').split(',').map((date) => ({ label: date, date, hour, snow })),
  views: [
    ['bubny-kolejiste', 50.10355, 14.43858, 50.1042, 14.43795, 0.53, 38],
    ['karlovo', 50.07487, 14.41975, 50.0777, 14.42065, -0.1, 6],
    ['karlovo-park', 50.07655, 14.42, 50.0748, 14.4192, -0.1, 6],
    ['vaclavske', 50.0821, 14.42625, 50.079, 14.4309, -0.08, 6],
    ['vaclavske-dolni', 50.08365, 14.42425, 50.0808, 14.4283, -0.08, 6],
    ['letna', 50.09575, 14.4166, 50.0961, 14.4215, -0.08, 6],
    ['letna-shora', 50.0957, 14.4185, 50.0965, 14.424, 0.4, 120],
    ['petrin-sad', 50.08335, 14.40145, 50.0875, 14.3985, -0.05, 6],
    ['petrin-vyhled', 50.0843, 14.3965, 50.0885, 14.4085, 0.1, 9],
    ['petrin-nabrezi', 50.0841, 14.4133, 50.0835, 14.3951, -0.04, 6],
    ['petrin-letadlo', 50.0838, 14.4, 50.0845, 14.39, 0.35, 260],
  ],
});

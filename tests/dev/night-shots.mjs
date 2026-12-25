// Noční ulice (#207): Mánesova, Karlovo a Václavské náměstí, Nerudova (svah) a Staroměstské náměstí, Hradčany
// a Národní divadlo z Petřína a z výšky 250 m. Pevná kamera, 10. 10. 2026 (nov) ve 20.30, jasno, kvalita medium.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/night-shots.mjs [výstupní složka] [filtr míst]
//   [--date=2026-10-10] [--hour=20.5] [--wet=0] [--snow=0] [--quality=medium]; PW_SWIFTSHADER=1 → softwarové WebGL (cloud)
import { arg, pos, shootViews } from './lib/fixed-views.mjs';

await shootViews({
  out: pos[0] ?? 'test-results/night', only: pos[1]?.split(','), cols: 3, moving: true,
  states: [{ label: 'noc', date: arg('date', '2026-10-10'), hour: +arg('hour', 20.5), wet: +arg('wet', 0), snow: +arg('snow', 0) }],
  views: [
    ['manesova', 50.07777, 14.442, 50.0783316, 14.4381353, 0.02, 6],
    ['karlovo', 50.07665, 14.41935, 50.0742, 14.4187, 0.02, 6],
    ['vaclavske', 50.0821, 14.42625, 50.079, 14.4309, 0.02, 6],
    ['nerudova', 50.08851, 14.3993, 50.0885, 14.3968, 0.02, 6],
    ['mikulas-staromestsky', 50.08761, 14.42068, 50.0879025, 14.4199, -0.3, 0.1],
    ['staromestske', 50.08725, 14.42075, 50.0876, 14.4226, 0, 6],
    ['hradcany-petrin', 50.0858, 14.3962, 50.0905, 14.4, 0.3, 60],
    ['divadlo-petrin', 50.0824, 14.4005, 50.0811, 14.4135, 0.32, 120],
    ['hradcany-250', 50.0872, 14.4045, 50.0905, 14.4, 0.3, 480],
    ['divadlo-250', 50.0835, 14.411, 50.0811, 14.4135, 0.5, 420],
  ],
});

// Povrch tramvajové trati (#211): trať ve vozovce z asfaltu (Karlovo náměstí), v kostkách (křižovatka Karlova
// náměstí s Resslovou, Karmelitská, smyčka v dlážděném náměstí) a na samostatném tělese se štěrkem a pražci (Mariánské hradby mezi Pražským hradem a Chotkovými sady). Pevná kamera, 15. 6. 2026 ve 13 h.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/track-shots.mjs [výstupní složka] [filtr míst]
//   [--date=2026-06-15] [--hour=13]; PW_GL=mesa / PW_SWIFTSHADER=1 (cloud)
import { arg, pos, shootViews } from './lib/fixed-views.mjs';

await shootViews({
  out: pos[0] ?? 'test-results/tracks', only: pos[1]?.split(','), cols: 2, settle: 2,
  states: [{ label: 'den', date: arg('date', '2026-06-15'), hour: +arg('hour', 13) }],
  views: [
    ['koleje-karlovo', 50.07600, 14.41930, 50.07750, 14.41952, 0.04, 4],
    ['koleje-karmelitska', 50.08640, 14.40400, 50.08780, 14.40365, 0.05, 4],
    ['koleje-smycka', 50.09700, 14.40975, 50.09730, 14.40915, 0.2, 4],
    ['koleje-hrad', 50.093342, 14.394638, 50.093511, 14.396027, 0.12, 4],
    ['koleje-hrad-shora', 50.093342, 14.394638, 50.093511, 14.396027, 0.4, 12],
    ['koleje-shora', 50.07600, 14.41930, 50.07750, 14.41952, 0.45, 18],
  ],
});

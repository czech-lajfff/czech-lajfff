import { pos, shootViews } from './lib/fixed-views.mjs';

const out = pos[0] ?? 'test-results/wiehl-detaily';
await shootViews({
  out, cols: 2, settle: 0.4, weather: 'clear',
  metricsPath: out + '/pohledy.json', diagnosticsPath: out + '/konzole.json',
  states: [
    { label: 'poledne', date: '2026-06-15', hour: 12, weather: 'clear' },
    { label: 'noc', date: '2026-06-15', hour: 22, weather: 'clear' },
  ],
  prepareView: (page) => page.evaluate(() => {
    const g = window.game;
    g.city.weather.force('clear', 999, true);
    if (g.people) {
      if (!g.__wiehlNoPeds) {
        g.__wiehlNoPeds = true;
        g.people.update = () => {
          g.people.mesh.visible = false;
          if (g.people.crowd?.group) g.people.crowd.group.visible = false;
        };
      }
      g.people.mesh.visible = false;
      if (g.people.crowd?.group) g.people.crowd.group.visible = false;
    }
  }),
  views: [
    // Vodičkova: pohled zblízka na domovní dveře [8.20, 9.50], průchod a tabulku čp. 792/40
    ['vodickova-dvere-tabulky', 50.0819038, 14.4256195, 50.0818529, 14.4257346, -0.05, 0.08, 14.3],
    // Nároží Vodičkovy a Václavského náměstí se štítem na hraně 2 (z otevřené křižovatky)
    ['narozi-stit', 50.0822856, 14.4259112, 50.0820101, 14.4258993, -0.44, 0.08, 14.5],
    // Celý Wiehlův dům z Václavského náměstí (i s lucernou)
    ['vaclavske-celek', 50.0822407, 14.4264002, 50.0819754, 14.4260020, -0.35, 0.08, 14.5],
  ],
});

// Kamery denního auditu; stejný skript proti main i pracovní větvi.
import { arg, shootViews } from './lib/fixed-views.mjs';
await shootViews({
  views: [
    ['04-vaclav',50.07934,14.43010,50.08425,14.42335,.22,.08,62],
    ['09-miru',50.0753181,14.4359719,50.0754170,14.4368242,-.39,.6],
    ['12-stross',50.098722,14.434556,50.09889,14.43305,-.055,.08],
  ],
  states: [{label:'den', date:'2026-06-15', hour:13}],
  prepareView: page => page.evaluate(() => { window.game.settings.fov = 62; }),
  out: arg('out','test-results/osy-namesti'),
});

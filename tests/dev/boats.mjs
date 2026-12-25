// Funkční kontrola a pevné pohledy na výletní lodě. Pro main použij --baseline.
// GAME_URL=http://localhost:5174/ node tests/dev/boats.mjs [adresář]
import { shootViews, pos, arg } from './lib/fixed-views.mjs';
import { toLatLon } from '../../tools/lib/proj.mjs';
import { checkRenderer } from '../lib/browser.mjs';

const baseline = process.argv.includes('--baseline');
const only = arg('only', '').split(',').filter(Boolean);
const view = (name, x, z, tx, tz, pitch, y) => [name, ...toLatLon(x, z), ...toLatLon(tx, tz), pitch, .1, y];
const views = [
  view('vysehrad', -543, 1438, -570, 1395, .15, 11),
  view('vltava', -662, 1452, -610, 1430, .14, 14),
  view('moderni', -648, -166, -605, -130, .13, 11),
  view('karluv-most', -726, 111, -632, -68, .16, 16.8),
];

let checked = false;
await shootViews({
  views, states: [{ label: 'leto', date: '2026-06-13', hour: 12 }],
  out: pos[0] ?? 'test-results/boats', settle: .6,
  only: only.length ? only : undefined,
  async prepareView(page) {
    if (!checked) {
      await checkRenderer(page);
      if (!baseline) await page.evaluate(() => {
        const g = window.game, sys = g.transitSys.cruises, mesh = sys.batch.mesh;
        const assert = (yes, what) => { if (!yes) throw Error(what); };
        const [vysehrad, vltava, modern] = sys.models;
        const visible = (s) => mesh.getVisibleAt(s.hull);
        const smoke = () => sys.puffs.some(id => mesh.getVisibleAt(id));
        const M = mesh.matrixWorld.clone();
        const at = id => Array.from(mesh.getMatrixAt(id, M).elements);
        const place = (ship, d) => {
          const [x, z] = sys.pose(ship.kind, ship.sailed);
          g.camera.position.set(x, g.terrain.waterLevelAt(x, z) + d, z);
          sys.update(0);
        };
        // Projedeme každý celý okruh po 2 m. Kromě osy kontrolujeme příď, záď i boky trupu.
        for (const [ship, length, width] of [[vysehrad, 62, 10.5], [vltava, 53.46, 9.1], [modern, 34, 7.4]]) {
          const course = sys.paths[ship.kind]?.length ?? 1;
          const [a, b] = sys.pose(ship.kind, 0), level = g.terrain.waterLevelAt(a, b);
          for (let s = 0; s < course; s += 2) {
            const [x, z, h] = sys.pose(ship.kind, s), sn = Math.sin(h), cs = Math.cos(h);
            for (const along of [-.49, -.39, 0, .39, .49]) for (const cross of [-.5, 0, .5]) {
              const w = cross * width * (Math.abs(along) > .45 ? .2 : 1);
              const px = x + sn * length * along + cs * w, pz = z + cs * length * along - sn * w;
              assert(g.terrain.isWater(px, pz) && g.terrain.waterLevelAt(px, pz) === level,
                `${ship.kind}: trup mimo svůj úsek vody v ${px.toFixed(1)}, ${pz.toFixed(1)}`);
            }
          }
        }
        g.time.setDate(2026, 6, 13); g.time.seconds = 12 * 3600;
        place(vltava, 25);
        assert(visible(vltava) && smoke() && mesh.getVisibleAt(vltava.wheel), 'Vltava v sezóně nemá kolesa nebo kouř');
        const prev = at(vltava.wheel), start = vltava.sailed;
        sys.update(.5);
        assert(Math.abs(vltava.sailed - start - 1.2) < 1e-6 && prev.some((x, i) => i < 12 && x !== at(vltava.wheel)[i]),
          'Rychlost Vltavy a pohyb koles');
        place(vltava, 190);
        assert(visible(vltava) && vltava.lod === 1 && !smoke() && !mesh.getVisibleAt(vltava.wheel), 'Chybná střední úroveň LOD');
        place(vltava, 310);
        assert(visible(vltava) && vltava.lod === 2, 'Chybí vzdálená silueta');
        g.time.setDate(2026, 12, 31);
        place(vltava, 25);
        assert(!visible(vltava) && !smoke(), 'Vltava vyplula v zimě');
        place(vysehrad, 25);
        const still = at(vysehrad.wheel);
        sys.update(2);
        assert(visible(vysehrad) && !smoke() && still.every((x, i) => x === at(vysehrad.wheel)[i]), 'Vyšehrad nestojí v kotvišti');
        place(modern, 25);
        assert(visible(modern), 'Moderní loď nevyplula v zimě');
        g.time.seconds = 23.5 * 3600;
        sys.update(0);
        assert(!visible(modern) && !smoke(), 'Noční klid');
        g.time.setDate(2026, 6, 13); g.time.seconds = 12 * 3600;
        // Nájezdy z revize i na plující trupy. Kameru odsuneme až za dosah kreslení.
        const vs = g.vehicles, boat = vs.vehicles.find(v => v.kind === 'boat');
        const saved = { pos: boat.pos.clone(), heading: boat.heading, speed: boat.speed, lean: boat.lean,
          steer: boat.steerAngle, wind: vs.wind.clone(), player: g.player.pos.clone(), yaw: g.player.heading };
        vs.wind.set(0, 0, 0);
        const drive = (x, z, heading, steps) => {
          assert(g.terrain.isWater(x, z), 'Nájezd musí začínat na vodě');
          boat.pos.set(x, g.terrain.waterLevelAt(x, z), z);
          boat.heading = heading; boat.speed = 5;
          for (let i = 0; i < steps; i++) vs.drive(boat, .05);
        };
        try {
          g.camera.position.set(0, 900, -2000);
          for (const ship of sys.models) ship.sailed = 0;
          sys.update(0);
          assert(!visible(vysehrad), 'Test Vyšehradu mimo dohled kamery');
          drive(-577, 1407, Math.PI / 2, 36);
          assert(boat.pos.x < -574 && Math.abs(boat.speed) < .6, 'Člun projel bokem Vyšehradu');
          // Postava přichází k obrysu od nábřeží, ve výšce hlavní paluby.
          const y = g.terrain.waterLevelAt(-570, 1395);
          const foot = g.collision.resolve(-566.2, 1407, .35, y + 1.44);
          assert(foot.hit && foot.x > -566.1, 'Obrys Vyšehradu nezastavil postavu ve výšce paluby');

          const approach = ship => {
            const [x, z, h] = sys.pose(ship.kind, ship.sailed), c = Math.cos(h), s = Math.sin(h);
            return [x - 8 * c - 12 * s, z + 8 * s - 12 * c, h + Math.PI / 2];
          };
          const run = ([x, z, h]) => {
            drive(x, z, h, 36);
            return (boat.pos.x - x) * Math.sin(h) + (boat.pos.z - z) * Math.cos(h);
          };
          const moving = [vltava, modern];
          const old = moving.map(approach);
          for (let i = 0; i < 300; i++) sys.update(.05);
          for (const [i, ship] of moving.entries()) {
            assert(!visible(ship), `${ship.kind}: test mimo dohled kamery`);
            assert(run(old[i]) > 5.5, `${ship.kind}: starý obrys zůstal ve vodě`);
            assert(run(approach(ship)) < 4.5 && Math.abs(boat.speed) < 1, `${ship.kind}: člun projel pohyblivým trupem`);
          }
          g.time.seconds = 23.5 * 3600;
          sys.update(0);
          for (const ship of moving) assert(run(approach(ship)) > 5.5, `${ship.kind}: nevypravená loď překáží`);
        } finally {
          boat.pos.copy(saved.pos); boat.heading = saved.heading; boat.speed = saved.speed;
          boat.lean = saved.lean; boat.steerAngle = saved.steer;
          vs.wind.copy(saved.wind); vs.place(boat);
          g.player.spawn(saved.player.x, saved.player.z, saved.yaw);
          g.time.seconds = 12 * 3600;
        }
        // Stejná fáze v každém záběru; při běžné hře se mění podle dráhy.
        for (const ship of sys.models) { ship.sailed = 0; ship.lod = 2; }
        sys.update = sys.update.bind(sys, 0);
      });
      console.log(baseline ? 'Původní scéna' : '✓ Úseky vody, vypravení, kouř, kolesa, tři úrovně LOD a kolize trupů');
      checked = true;
    }
  },
});

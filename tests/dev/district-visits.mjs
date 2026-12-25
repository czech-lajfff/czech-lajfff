// Návštěvy Savarinu a Staré celnice. DISTRICT_SHOTS=adresář uloží pevné kamery,
// --reference pořídí stejné exteriéry na main (kapesní interiéry tam nejsou).
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const reference = process.argv.includes('--reference');
const shots = process.env.DISTRICT_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ', timezoneId: 'America/New_York' });
  if (shots || reference) await fixClock(page, [2026, 6, 15]);
  else await page.clock.setFixedTime(new Date('2026-12-10T12:00:00+01:00'));
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const wait = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 60_000 * T });
  const key = async code => {
    await page.keyboard.down(code);
    await ev(() => game.waitSim(0.13));
    await page.keyboard.up(code);
  };
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
  await startGame(page);
  await checkRenderer(page);
  assert.equal(await ev(() => game.time.live), true, 'hra používá pražský reálný čas');
  const ids = ['savarin', 'celnice'];
  if (!reference) assert.deepEqual(await ev(ids => ids.map(id => game.attractions.isOpen(id)), ids), [true, true]);
  if (!shots && !reference) {
    // Real life mode má použít pražské datum a hodinu i v jiném pásmu, bez nastavování GameTime.
    for (const [iso, clock, day, expected] of [
      ['2026-12-10T19:29:00+01:00', '19:29', 10, [false, true]],
      ['2026-12-10T19:30:00+01:00', '19:30', 10, [false, false]],
      ['2026-12-10T20:00:00+01:00', '20:00', 10, [false, false]],
      ['2026-12-11T00:45:00+01:00', '00:45', 11, [false, false]],
      ['2026-12-24T12:00:00+01:00', '12:00', 24, [false, false]],
      ['2026-12-25T16:00:00+01:00', '16:00', 25, [false, true]],
    ]) {
      await page.clock.setFixedTime(new Date(iso));
      await wait(({ clock, day }) => game.time.live && game.time.format() === clock && game.time.today.d === day, { clock, day });
      assert.deepEqual(await ev(ids => ids.map(id => game.attractions.isOpen(id)), ids), expected, iso);
    }
    console.log('Real life mode: pražské datum, uzávěrka pokladny, provoz výstav a svátky.');
  }

  await ev(() => {
    game.time.setDate(2026, 6, 15); game.time.seconds = 13 * 3600; game.time.paused = true;
    game.city.weather.force('clear', 999, true);
    game.city.weather.snowCover = 0; game.city.weather.wet = 0;
  });
  const dialog = page.locator('#dialog:not(.hidden)');
  const primary = dialog.locator('.opts button:not(.secondary)');
  const dismiss = () => dialog.locator('.opts button.secondary').click();
  const go = ([x, z]) => ev(([x, z]) => {
    game.player.spawn(x, z, 0);
    game.rig.target.copy(game.player.pos); game.rig.snap();
  }, [x, z]);
  const date = (d, hour) => ev(([d, hour]) => { game.time.setDate(2026, 12, d); game.time.seconds = hour * 3600; }, [d, hour]);

  for (const [id, lat, lon, cs, en, price, closed, panel, exitZ] of [
    ['savarin', 50.0849067, 14.4249566, 'Palác Savarin', 'Savarin Palace', 350, [24, 13], [-3.6, -3, 'Secesní plakát'], 5.5],
    ['celnice', 50.0878515, 14.4300109, 'Výstava o životě za komunismu', 'Life under Communism', 390, [10, 19.5], [-3.6, -3, 'Každodennost'], 5.5],
  ]) {
    const center = toLocal(lat, lon);
    // Pevné body v metrech od počátku hry: uliční strana, pohled přímo ke značce.
    const aim = id === 'savarin' ? [255.87, 282.34] : [619.87, -39.07];
    const eye = [aim[0] - (id === 'savarin' ? 8 : 9), aim[1] + (id === 'savarin' ? -7 : 0)];
    await go(eye);
    await wait(() => {
      const p = game.player.pos;
      return game.world.isAreaLoaded(p.x, p.z, 450) && !game.world.pendingApply && !game.world.lodPending;
    });
    if (shots) {
      await ev(({ eye, aim }) => {
        document.querySelectorAll('#hud,#minimap').forEach(e => e.style.visibility = 'hidden');
        game.rig.update = () => {
          game.camera.position.set(eye[0], game.collision.groundAt(...eye).y + 1.8, eye[1]);
          game.camera.lookAt(aim[0], game.collision.groundAt(...aim).y + 2.45, aim[1]);
        };
      }, { eye, aim });
      await ev(() => game.waitSim(0.6));
      await page.screenshot({ path: `${shots}/${id}-vstup.jpg`, type: 'jpeg', quality: 90 });
      await ev(() => {
        document.querySelectorAll('#hud,#minimap').forEach(e => e.style.visibility = '');
        delete game.rig.update;
      });
    }
    if (reference) continue;

    // Skutečná značka dveří po promítnutí na stěnu. Není schovaná uvnitř obrysu.
    await ev(() => game.waitSim(0.6));
    const door = await ev(([x, z]) => {
      const candidates = game.attractions.doorMarkers.wanted.map(d => [d.x, d.z]);
      return candidates.sort((a, b) => Math.hypot(a[0] - x, a[1] - z) - Math.hypot(b[0] - x, b[1] - z))[0];
    }, center);
    assert.ok(door && Math.hypot(door[0] - center[0], door[1] - center[1]) < 22, id + ': chybějí dveře');
    assert.ok(Math.hypot(door[0] - aim[0], door[1] - aim[1]) < 1, id + ': dveře nejsou u uličního vstupu: ' + door);
    assert.ok(await ev(({ door: [x, z], eye: [ex, ez] }) => {
      const c = game.collision, y = c.groundAt(x, z).y;
      return !c.resolve(x, z, 0.4, y).hit && c.rayDistance(ex, ez, x, z, y + 1) >= Math.hypot(x - ex, z - ez) - 0.05;
    }, { door, eye }), id + ': mezi ulicí a vstupem je fyzická překážka');
    await go(door);
    await ev(() => game.waitSim(0.4));
    assert.ok(await ev(([x, z]) => Math.hypot(game.player.pos.x - x, game.player.pos.z - z) < 1, door),
      id + ': počáteční poloha koliduje s budovou');
    // Kontroluje i původní obecné dveře na jiné stěně než nová pokladna.
    assert.deepEqual(await ev(([x, z]) => game.places.doors.filter(d =>
      d.type === 'museum' && Math.hypot(d.x - x, d.z - z) < 30).map(d => d.name), center), []);
    console.log(id, 'dveře', door.map(x => x.toFixed(2)).join(', '));
    const visit = async (label = cs) => {
      await wait(label => game.offers.some(o => o.label.includes(label)), label);
      await key('KeyE');
      await dialog.waitFor();
      assert.ok((await dialog.locator('h2').innerText()).includes(label));
    };
    await date(...closed);
    const balance = await ev(() => game.economy.money);
    await visit();
    assert.equal(await primary.count(), 0, id + ': nákup musí být zablokovaný');
    if (id === 'celnice') assert.match(await dialog.innerText(), /Pokladna už je zavřená/);
    await dismiss();
    await date(10, 13);
    await visit();
    assert.match(await primary.innerText(), new RegExp(String(price)));
    // Otevřený dialog nesmí obejít zavírací dobu nebo změnu data.
    await date(...(id === 'savarin' ? [10, 18] : closed));
    await primary.click();
    assert.deepEqual(await ev(() => [game.outdoors, game.fading, game.economy.money]), [true, false, balance]);

    await date(10, 13);
    await visit();
    await primary.click();
    await wait(id => game.interiors.current?.type === id && !game.fading, id);
    assert.equal(await ev(() => game.economy.money), balance - price);
    await ev(([x, z]) => { game.player.pos.set(x, 0, z); game.player.sync(); }, panel.slice(0, 2));
    await key('KeyE');
    assert.equal(await dialog.locator('h2').innerText(), panel[2]);
    assert.ok((await dialog.locator('p').innerText()).length > 45);
    await dismiss();

    if (shots) {
      await ev(() => {
        game.player.avatar.root.visible = false;
        game.rig.update = () => {
          game.camera.position.set(0, 1.65, 5.1);
          game.camera.lookAt(0, 1.9, -6);
        };
        document.querySelectorAll('#hud,#minimap').forEach(e => e.style.visibility = 'hidden');
      });
      await ev(() => game.waitSim(0.5));
      await page.screenshot({ path: `${shots}/${id}-interier.jpg`, type: 'jpeg', quality: 90 });
      console.log(id, 'interiér:', await ev(() => ({ calls: game.renderer.info.render.calls, triangles: game.renderer.info.render.triangles })));
      await ev(() => {
        game.player.avatar.root.visible = true; delete game.rig.update;
        document.querySelectorAll('#hud,#minimap').forEach(e => e.style.visibility = '');
      });
    }
    await ev(z => { game.player.pos.set(0, 0, z); game.player.sync(); }, exitZ);
    await key('KeyE');
    await wait(() => game.outdoors && !game.fading);

    // Existující fotopas musí přidat záznam a mapa musí umět zvolit totéž místo.
    const lm = await ev(async id => {
      const { LANDMARKS } = await import('/src/data/landmarks.ts');
      const lm = LANDMARKS.find(l => l.id === id);
      return { lat: lm.lat, lon: lm.lon, name: lm.name, photo: lm.photo };
    }, id);
    assert.ok(lm.name.includes(cs));
    const target = toLocal(lm.lat, lm.lon);
    const took = await ev(({ id, target: [x, z] }) => {
      const cam = game.camera;
      const pos = cam.position.clone(), rot = cam.quaternion.clone();
      const y = game.collision.groundAt(x, z).y + 12;
      cam.position.set(x - 20, y, z - 8); cam.lookAt(x, y, z); cam.updateMatrixWorld();
      game.photo.shoot();
      cam.position.copy(pos); cam.quaternion.copy(rot); cam.updateMatrixWorld();
      return game.photo.taken.has(id);
    }, { id, target });
    assert.ok(took, id + ': chybí zápis ve fotopasu');
    assert.equal(await ev(() => game.economy.money), balance - price + lm.photo);
    // Odstup od cíle: jinak ho navigace hned po kliknutí vyhodnotí jako navštívený.
    await go([door[0] - 35, door[1] + 35]);
    // Mapa se vykresluje do canvasu; skutečné kliknutí vyvolá pojmenovaný cíl z katalogu.
    await ev(([x, z]) => {
      game.toggleMap(true);
      game.maps.pan = { x, z }; game.maps.zoom = 3; game.maps.drawBig();
    }, target);
    await page.locator('#bigmap-canvas').click();
    assert.equal(await ev(() => game.maps.waypoint?.label), lm.name);
    await ev(() => { game.maps.waypoint = null; game.toggleMap(false); });
    await go(door);
    await ev(() => game.setSettings({ ...game.settings, language: 'en' }));
    await visit(en);
    assert.match(await dialog.innerText(), /already|have a ticket/i);
    assert.equal(await primary.count(), 1);
    // Druhý vstup stejný den je bez příplatku.
    await primary.click();
    await wait(id => game.interiors.current?.type === id && !game.fading, id);
    assert.equal(await ev(() => game.economy.money), balance - price + lm.photo);
    await ev(z => { game.player.pos.set(0, 0, z); game.player.sync(); }, exitZ);
    await key('KeyE');
    await wait(() => game.outdoors && !game.fading);
    await ev(() => {
      game.setSettings({ ...game.settings, language: 'cs' });
      game.time.setDate(2026, 6, 15); game.time.seconds = 13 * 3600;
    });
  }
  assert.deepEqual(errors, []);
  console.log(reference ? 'Snímky main bez chyb v konzoli.' : 'Tři návštěvy, ceny, fotopas a mapa ověřeny bez chyb v konzoli.');
} finally { await browser.close(); }

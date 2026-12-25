// Obecní dům: pokladna, termín, skupina s průvodcem, uložení a fotopas.
// --reference pořídí stejný pohled před vchodem na main (ten oba sály nemá).
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';

const reference = process.argv.includes('--reference');
const out = process.env.MUNICIPAL_SHOTS;
if (out) mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  page.setDefaultTimeout(30_000 * T);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const wait = fn => page.waitForFunction(fn, null, { timeout: 90_000 * T });
  const press = async code => { await page.keyboard.down(code); await ev(() => game.waitSim(.15)); await page.keyboard.up(code); };
  const at = async s => {
    await ev(s => {
      game.time.paused = true;
      game.time.seconds = s;
      game.time.live = true;
    }, s);
    await ev(() => game.waitSim(.15));
  };
  // Dlouhé úseky přeskočí jen test. Hrany prohlídky proběhnou v normálních snímcích a čekají na simulaci.
  const advance = s => ev(async s => {
    game.time.live = false;
    game.time.paused = false;
    game.time.advance(s);
    await game.waitSim(.2);
  }, s);
  const readSave = () => ev(() => {
    if (!game.save()) throw Error('Uložení selhalo');
    return game.constructor.loadSave();
  });
  const hideHud = (hide) => ev(hide => {
    document.querySelectorAll('#hud,#minimap').forEach(e => { e.style.visibility = hide ? 'hidden' : ''; });
  }, hide);
  const camera = (pos, at) => ev(([pos, at]) => {
    game.rig.update = () => { game.camera.position.set(...pos); game.camera.lookAt(...at); };
  }, [pos, at]);
  const screenshot = async id => { if (out) await page.screenshot({ path: `${out}/${id}.jpg`, type: 'jpeg', quality: 90 }); };
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
  url.searchParams.set('quality', 'medium');
  url.searchParams.set('lang', 'cs');
  await page.addInitScript(() => {
    const Real = Date;
    const seconds = Number(sessionStorage.getItem('municipal-test-clock') ?? 12 * 3600);
    const offset = Real.UTC(2026, 11, 11, 11) + (seconds - 12 * 3600) * 1000 - Real.now();
    window.Date = class extends Real {
      constructor(...args) { if (args.length) super(...args); else super(Real.now() + offset); }
      static now() { return Real.now() + offset; }
    };
  });
  const start = async () => {
    await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
    await startGame(page);
    await page.waitForSelector('#loading', { state: 'hidden', timeout: 90_000 * T });
    await checkRenderer(page);
  };
  const reloadAt = async s => {
    await ev(s => sessionStorage.setItem('municipal-test-clock', s), s);
    await page.reload();
    await start();
  };
  const inside = () => wait(() => game.interiors.current?.type === 'municipal-house' && !game.fading);
  await page.goto(url.href);
  await start();
  await ev(() => {
    game.time.setDate(2026, 12, 11); game.time.paused = true;
    game.city.weather.force('clear', 999, true);
    game.city.weather.snowCover = 0; game.city.weather.wet = 0;
    game.player.spawn(526, -4.5, 0);
    game.player.avatar.root.visible = false;
  });
  await at(12 * 3600 + 55 * 60);
  await wait(() => !game.world.missingAround(game.player.pos.x, game.player.pos.z).missing && !game.world.lodPending && !game.world.pendingApply);
  const base = await ev(() => game.player.pos.y);
  await camera([526, base + 2.8, -4.5], [493, base + 12.1, -14.3]);
  await hideHud(true);
  await ev(() => game.waitSim(1));
  await screenshot('vchod');
  if (!reference) {
    await hideHud(false);
    const door = await ev(() => {
      const d = game.places.doors.find(d => d.landmark?.id === 'obecni');
      const p = game.collision.resolve(d.x, d.z, .34, game.collision.groundAt(d.x,d.z).y);
      if (p.hit) throw Error('Vstup koliduje s budovou');
      game.player.spawn(d.x, d.z, Math.PI);
      delete game.rig.update;
      game.player.avatar.root.visible = true;
      return [d.x, d.z, game.economy.money];
    });
    const desk = async () => {
      await page.waitForFunction(() => game.offers.some(o => o.label.includes('Pokladna prohlídek')), null, { timeout: 12_000 }).catch(async (err) => {
        console.error('Nabídky u vchodu:', await ev(() => ({ pos: game.player.pos.toArray(), paused: game.paused, offers: game.offers.map(o => o.label) })));
        throw err;
      });
      await press('KeyE');
      await wait(() => game.hud.dialogOpen);
      assert.match(await page.locator('#dialog h2').innerText(), /Pokladna prohlídek/);
    };
    const buy = page.locator('#dialog .opts button:not(.secondary)');
    const close = () => page.click('#dialog button.secondary');
    await at(9 * 3600);
    await desk();
    assert.match(await page.locator('#dialog').innerText(), /Pokladna je zavřená/);
    assert.equal(await buy.count(), 0);
    await close();
    const tour = 13 * 3600;
    await at(tour - 30 * 60);
    await desk();
    assert.match(await page.locator('#dialog').innerText(), /13:00, anglicky/);
    assert.match(await page.locator('#dialog').innerText(), /Výklad je psaný/);
    assert.match(await buy.innerText(), /320\sKč/);
    // Starý dialog nesmí prodat ani jiný termín, ani už zahájený.
    await at(tour + 1);
    await buy.click();
    assert.deepEqual(await ev(() => [game.outdoors, game.economy.money]), [true, door[2]]);
    await at(tour - 5 * 60);
    await ev(() => { game.economy.money = 319; });
    await desk();
    await buy.click();
    assert.deepEqual(await ev(() => [game.outdoors, game.economy.money]), [true, 319]);
    await ev(balance => { game.economy.money = balance; }, door[2]);
    await desk();
    await buy.click();
    assert.deepEqual(await ev(() => [game.outdoors, game.economy.money]), [true, door[2] - 320]);
    await desk();
    assert.match(await page.locator('#dialog').innerText(), /Tvoje vstupenka: 13:00, anglicky/);
    assert.equal(await buy.count(), 0);
    await close();
    const waiting = await readSave();
    assert.deepEqual(waiting.municipal, {
      start: Date.UTC(2026, 11, 11, 12) / 1000, minute: 780, language: 'en', admitted: false,
    });
    console.log('Termín zakoupen a uložen, načítám před začátkem.');
    await reloadAt(tour - 15 * 60);
    assert.deepEqual((await readSave()).municipal, waiting.municipal);

    await at(tour - 2);
    await advance(.65);
    assert.ok(await ev(() => game.outdoors && !game.fading));
    await advance(1.6);
    await inside();
    assert.equal(await ev(() => game.economy.money), door[2] - 320);
    const group = () => ev(() => game.interiors.crowd.group.list.map(p => p.z));
    assert.equal((await group()).length, 5);
    assert.ok((await group())[0] > 9, 'Průvodce nezačíná ve vestibulu');
    assert.ok(await ev(() => game.player.collision.resolve(0, 14.6, .33, 0).hit), 'Druhý sál je otevřený před příchodem průvodce');
    const goTo = async (second) => {
      await ev(second => {
        game.time.live = false;
        game.time.advance(second - game.time.seconds);
      }, second);
      await ev(() => game.waitSim(.25));
    };
    await goTo(tour + 125);
    const walking = await group();
    await ev(() => game.waitSim(.5));
    const later = await group();
    assert.ok(later.every((z, i) => z < walking[i]), 'Skupina nenásleduje průvodce');
    await goTo(tour + 134);
    assert.equal((await group())[0], 1);
    await ev(() => { game.player.pos.set(0, 0, 2.5); game.player.sync(); });
    await press('KeyE');
    await wait(() => game.hud.dialogOpen);
    assert.match(await page.locator('#dialog').innerText(), /prosklený světlík/);
    await close();
    await hideHud(true);
    await ev(() => { game.player.pos.set(0, 0, 8.6); game.player.sync(); });
    let maxCalls = 0, maxTriangles = 0;
    for (const [id, pos, at] of [
      ['smetanova', [-.79, 2.1, 7.4], [0, 6.7, -16]],
      ['primatorsky', [-.12, 1.88, 15.6], [0, 3.65, 22.5]],
      ['svornost', [0, 1.85, 20], [0, 5.85, 20.01]],
    ]) {
      if (id === 'primatorsky') {
        await goTo(tour + 32 * 60 + 12);
        assert.equal((await group())[0], 19.7);
        // Chodící hráč v ose projde dvěma portály; vedlejší příčka je pevná i pro kameru.
        await ev(() => {
          const c = game.player.collision;
          for (let z = 7.45; z < 22; z += .1)
            if (c.resolve(0, z, .33, 0).hit) throw Error('Průchod v ose je zablokovaný');
          if (!c.resolve(3, 9.02, .33, 0).hit || c.rayDistance(3, 8, 3, 10, 1.7) > 1)
            throw Error('Příčka nebrání hráči nebo kameře');
        });
      }
      await camera(pos, at);
      await ev(() => game.waitSim(.4));
      await screenshot(id);
      const measured = await ev(() => {
        const { renderer: r, interiors, camera } = game;
        r.render(interiors.scene, camera);
        return { calls: r.info.render.calls, triangles: r.info.render.triangles };
      });
      console.log(id, measured);
      maxCalls = Math.max(maxCalls, measured.calls);
      maxTriangles = Math.max(maxTriangles, measured.triangles);
    }
    assert.ok(maxCalls <= 48 && maxTriangles <= 100_000, 'Překročený rozpočet kapesní scény');
    await hideHud(false);
    await camera([0, 1.8, 11], [0, 1.8, 20]);
    await press('KeyC');
    await press('KeyC');
    assert.ok(!await ev(() => game.photo.taken.has('obecni')), 'Chodba nemá být fotocíl');
    await camera([0, 1.85, 20], [0, 5.85, 20.01]);
    await ev(() => game.waitSim(.2));
    await press('KeyC');
    assert.ok(await ev(() => game.photo.taken.has('obecni')));
    const afterPhoto = await ev(() => game.economy.money);
    assert.equal(afterPhoto, door[2] - 320 + 200);
    await press('KeyC');
    assert.equal(await ev(() => game.economy.money), afterPhoto);
    // Fotopas se ukládá i uvnitř; save nesmí obsahovat lokální souřadnice kapesní scény.
    const saved = await readSave();
    assert.equal(saved.photos.filter(id => id === 'obecni').length, 1);
    assert.deepEqual(saved.municipal, { ...waiting.municipal, admitted: true });
    assert.equal(saved.money, afterPhoto);
    assert.ok(Math.hypot(saved.pos[0] - door[0], saved.pos[1] - door[1]) < .5);

    console.log('Rozpracovaná prohlídka a fotopas uloženy, načítám v pozdější zastávce.');
    await reloadAt(tour + 46 * 60);
    await inside();
    assert.equal((await group())[0], 19.7, 'Načtení restartovalo trasu');
    assert.equal(await ev(() => game.economy.money), afterPhoto);
    assert.ok(await ev(() => game.photo.taken.has('obecni')));
    await camera([0, 1.85, 20], [0, 5.85, 20.01]);
    await ev(() => game.waitSim(.2));
    await press('KeyC'); await press('KeyC');
    assert.equal(await ev(() => game.economy.money), afterPhoto);
    await press('Escape');
    await ev(() => { delete game.rig.update; });
    await at(tour + 3600 - 2);
    assert.ok(!await ev(() => game.outdoors));
    await advance(2.1);
    await wait(() => game.outdoors && !game.fading);
    assert.equal((await readSave()).municipal, undefined);
    const back = await ev(() => [game.player.pos.x, game.player.pos.z]);
    assert.ok(Math.hypot(back[0] - door[0], back[1] - door[1]) < .5);

    // Historie v telefonu: oznámení na obrazovce zmizí po pár skutečných vteřinách, pomalý stroj ho nestihne.
    const lastNotice = () => ev(() => game.hud.notices.list.slice(0, 3).map(n => n.text).join(' | '));
    // Další návštěva: dobrovolný odchod ve vestibulu spotřebuje vstupenku i před koncem.
    const buyAt = async second => { await at(second); await desk(); await buy.click(); };
    await buyAt(15 * 3600 - 20);
    await at(15 * 3600 + 2);
    await inside();
    await ev(() => { game.player.pos.set(1.32, 0, 11.45); game.player.sync(); });
    await wait(() => game.offers.some(o => o.label.includes('Opustit prohlídku')));
    await press('KeyE');
    await wait(() => game.outdoors && !game.fading);
    await ev(() => game.waitSim(.5));
    assert.equal((await readSave()).municipal, undefined);
    assert.match(await lastNotice(), /Předčasný odchod z prohlídky/);

    // Hráč nepřijde včas: žádný vstup ani převod na jiný termín či refundace.
    await buyAt(16 * 3600 - 20);
    const missedBalance = await ev(() => game.economy.money);
    await at(16 * 3600 + 120);
    assert.deepEqual(await ev(() => [game.outdoors, game.economy.money]), [true, missedBalance]);
    assert.equal((await readSave()).municipal, undefined);
    assert.match(await lastNotice(), /Skupina už odešla/);
    console.log(`Kapesní scéna: maximum ${maxCalls} draw callů a ${maxTriangles} trojúhelníků.`);
  }
  assert.deepEqual(errors, []);
  console.log('Obecní dům: bez chyb v konzoli.');
} finally { await browser.close(); }

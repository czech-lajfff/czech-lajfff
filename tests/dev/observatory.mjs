// OSM vchod, koupě a pozorování. OBS_REFERENCE=1: pouze stejná kamera před změnou.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';
const b = await launchBrowser(), out = 'test-results/observatory';
mkdirSync(out,{recursive:true});
try {
  const page = await b.newPage({ viewport:{width:1100,height:700},locale:'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type()==='error') errors.push(m.text()); });
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174');
  await startGame(page, { buttonTimeout: 180000 });
  await checkRenderer(page);
  const reference = !!process.env.OBS_REFERENCE;
  await page.evaluate(([x,z]) => {
    const g=window.game;
    g.time.paused=true; g.time.setDate(2026,12,22); g.time.seconds=13*3600;
    g.city.weather.force('clear',999); g.player.spawn(x,z,0);
    g.rig.update=()=>{ const y=g.terrain.heightAt(x,z); g.camera.position.set(x-8,y+5,z+10); g.camera.lookAt(x,y+3,z); };
  },toLocal(50.0813621,14.3976588));
  await page.waitForFunction(()=>{ const g=window.game,p=g.player.pos;return !g.world.missingAround(p.x,p.z).missing && !g.world.lodPending; },null,{timeout:120000});
  const shot = name => page.screenshot({path:`${out}/${name}.jpg`,quality:89});
  await shot(reference?'main':'vchod');
  if (!reference) {
    await page.evaluate(([x,z]) => {
      const g=window.game; delete g.rig.update;
      const wall=g.attractions.snapToWall(x,z); g.player.spawn(...wall,0); g.economy.money=1000;
    },toLocal(50.0813621,14.3976588));
    const offer=async text=>{
      await page.waitForFunction(s=>document.querySelector('#hud-prompt.show')?.textContent.includes(s),text,{timeout:15000});
      await page.keyboard.press('KeyE');
      await page.locator('#dialog:not(.hidden)').waitFor();
    };
    const dialog=page.locator('#dialog');
    await offer('Štefánikova');
    assert.equal(await dialog.locator('button').count(),1,'v poledne je zavřeno');
    await dialog.locator('button').last().click();
    await page.evaluate(()=>{window.game.time.seconds=19*3600;});
    await offer('Štefánikova'); await dialog.getByRole('button',{name:/Koupit/}).click();
    await page.waitForFunction(()=>window.game.interiors.current?.type==='observatory');
    assert.equal(await page.evaluate(()=>window.game.economy.money),880);
    await page.evaluate(()=>{ const g=window.game; g.rig.firstPerson=true; g.rig.update=()=>{g.camera.position.set(-2.8,1.8,3.3);g.camera.lookAt(.2,2.4,0);}; });
    await waitForSim(page, .8, Math.max(30_000, (.8) * 6000)); await shot('kopule');
    await page.evaluate(()=>{const g=window.game;g.player.pos.set(-1.55,0,.5);g.player.sync();});
    await offer('okuláru'); await dialog.getByRole('button',{name:/Měsíc/}).click();
    assert.match(await dialog.innerText(),/Osvětlená část:/);
    await shot('mesic'); await dialog.locator('button').last().click();
    // Stejný okamžik jako tabulka Horizons v unit testu: Merkur, Venuše, Mars a Jupiter jsou pod obzorem.
    await page.evaluate(()=>window.game.time.setDate(2026,12,29));
    await offer('okuláru');
    for (const body of ['Saturn','Uran','Neptun']) assert.equal(await dialog.getByRole('button',{name:new RegExp(body)}).count(),1);
    for (const body of ['Merkur','Venuše','Mars','Jupiter']) assert.equal(await dialog.getByRole('button',{name:new RegExp(body)}).count(),0);
    await dialog.getByRole('button',{name:/Saturn/}).click();
    assert.match(await dialog.innerText(),/39°/);
    await dialog.locator('button').last().click();
    await page.evaluate(()=>window.game.city.weather.force('cloudy',999));
    await offer('okuláru'); assert.match(await dialog.innerText(),/zataženo/);
    await dialog.locator('button').last().click();
    await page.evaluate(()=>{const g=window.game;g.city.weather.force('clear',999);g.time.seconds=14.5*3600;});
    await offer('okuláru'); assert.match(await dialog.innerText(),/sluneční filtr/);
    await dialog.locator('button').last().click();
    await page.evaluate(()=>{const g=window.game;g.player.pos.set(-2,0,-2.1);g.player.sync();});
    await offer('Vitrína'); assert.match(await dialog.innerText(),/meteority/);
  }
  assert.deepEqual(errors,[]);
  console.log('✓ Bez chyb v konzoli.');
} finally { await b.close(); }

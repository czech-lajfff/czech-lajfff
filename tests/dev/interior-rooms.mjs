import { captureScreenshot } from '../lib/screenshot.mjs';
// --reference proti main: hotel je nejbližší původní obytný typ (jedna místnost).
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer, scenarioUrl } from '../lib/browser.mjs';
const ref = process.argv.includes('--reference');
const url = scenarioUrl(process.env.GAME_URL ?? 'http://localhost:5174/');
url.searchParams.set('lang', 'cs');
const dir = 'test-results/mission-rooms';
mkdirSync(dir,{recursive:true});
const browser = await launchBrowser();
try {
  const page = await browser.newPage({viewport:{width:900,height:540}});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type()==='error') errors.push(m.text()); });
  await page.route('**/rooms-fixture', r => r.fulfill({contentType:'text/html',body:'<body style="margin:0"><link rel="icon" href="data:,">'}));
  await page.goto(new URL('/rooms-fixture',url).href);
  await checkRenderer(page);
  for (const kind of ['ambulance','fire']) {
    const stats = await page.evaluate(async ({kind,ref}) => {
      const { Interiors } = await import('/src/interiors/Interiors.ts');
      const T = await import('/node_modules/three/build/three.module.js');
      const renderer = window.fixture ??= new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
      renderer.setSize(900,540);
      document.body.append(renderer.domElement);
      const built = ref ? new Interiors({time:{hours:13}}).build('hotel','',216)
        : (await import('/src/interiors/missionRooms.ts')).missionRooms(kind,()=>{},()=>{});
      const camera = new T.PerspectiveCamera(67,900/540,.05,60);
      if (kind==='ambulance') {
        camera.position.set(2,1.58,1.36); camera.lookAt(4.4,1.06,-2.14);
      } else {
        camera.position.set(-.35,1.57,3.54); camera.lookAt(.2,1.36,-1.7);
      }
      renderer.render(built.scene,camera);
      const {calls,triangles} = renderer.info.render;
      return {calls,triangles};
    },{kind,ref});
    console.log(kind,stats);
    if (!ref) assert.ok(stats.calls<=3 && stats.triangles>0 && stats.triangles<=2200);
    await captureScreenshot(page, {path:dir+'/'+(ref?'main':'vysledek')+'-'+kind+'.png'});
  }
  if (!ref) {
    await page.goto(url.href);
    await page.waitForSelector('#start-btn:not(.hidden)',{timeout:180000});
    await startGame(page);
    const use = async (label) => {
      await page.locator('#hud-prompt.show').filter({ hasText: label }).waitFor();
      await page.keyboard.press('KeyE');
    };
    for (const kind of ['ambulance','fire']) {
      const door = await page.evaluate(kind=>{
        const g=window.game;
        const {x,z}=g.player.pos;
        window.reached=0;
        g.interiors.setMissionDoor(kind,{x,z},()=>window.reached++);
        return {x,z};
      },kind);
      await use(kind === 'ambulance' ? 'Vstoupit: Byt s pacientem' : 'Vstoupit: Zakouřený dům');
      await page.waitForFunction(()=>window.game.interiors.scene && !window.game.fading);
      await page.evaluate(()=>{
        const g=window.game;
        g.player.pos.set(.8,0,0);
        if (!g.player.collision.resolve(1.34,0,.33,0).hit) throw Error('Zavřené dveře propouštějí hráče');
      });
      await use('Otevřít dveře');
      await page.waitForFunction(() => !window.game.player.collision.resolve(1.34, 0, .33, 0).hit);
      await page.evaluate(()=>{
        const g=window.game;
        for(let x=.8;x<3.6;x+=.12) {
          const p=g.player.collision.resolve(x,0,.33,0);
          if(p.hit) throw Error('Neprůchodný pokoj');
          g.player.pos.set(p.x,0,p.z);
        }
        g.player.pos.set(3.66,0,-2.15);
      });
      await use(kind === 'ambulance' ? 'Přistoupit k pacientovi' : 'Prohledat byt');
      await page.waitForFunction(() => window.reached !== 0);
      assert.equal(await page.evaluate(()=>window.reached),1);
      await page.evaluate(()=>window.game.player.pos.set(0,0,2.6));
      await use('Odejít ven');
      await page.waitForFunction(()=>window.game.outdoors && !window.game.fading);
      assert.ok(await page.evaluate(({x,z})=>Math.hypot(window.game.player.pos.x-x,window.game.player.pos.z-z)<.5,door));
    }
  }
  assert.deepEqual(errors,[]);
} finally { await browser.close(); }

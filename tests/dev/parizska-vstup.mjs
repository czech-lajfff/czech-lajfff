// A: main; B: oddělená kombinace dle docs/PARIZSKA-VSTUP.md (--kombinace).
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { analyse, front, side, reach } from '../../tools/ipr-3d/parizska-vstup.mjs';
import { checkRenderer, describe, engine, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const combined = process.argv.includes('--kombinace');
const dir = process.argv.find(a => a.startsWith('--out='))?.slice(6) ?? 'test-results/parizska-vstup';
mkdirSync(dir, { recursive: true });
const out = dir + '/' + engine + (combined ? '-B' : '-A');
const tile = decodeTile(readFileSync('public/data/world/t_-1_-1.bin'));
const g = analyse(tile);
const distance = (a,b) => Math.hypot(a[0]-b[0], a[1]-b[1]);

async function survey({ shop,control,insideContact,outsideContact,sidewalk,trial,approach }) {
  const { hash01, pointInRing } = await import('/src/core/util.ts');
  const { places, world, collision: c, buildings } = window.game;
  const key = '-1,-1', t = world.tiles.get(key);
  const seed = id => 1 + Math.floor(hash01(id)*1e6);
  const doors = [shop,control].map(({ id }) => {
    const matches = places.doors.filter(d => d.tile === key && d.seed === seed(id));
    const pois = t.data.pois.filter(p => seed(p.id) === seed(id));
    if (matches.length !== 1 || pois.length !== 1 || pois[0].id !== id) throw Error('Nejednoznačné dveře');
    const { x,z,type,name } = matches[0];
    return { id, marker: [x,z], type,name, spot: c.freeSpot(x,z,.35,2.15) };
  });
  const [x,z] = doors[0].marker;
  const bodies = [37086978,37086980].map(id => {
    const fp = c.footprints.query(x,z,7).filter(f => f.info.rec.id === id);
    if (fp.length !== 1) throw Error('Nejednoznačný obrys');
    const { info, wall, cuts, bottom } = fp[0];
    if (wall || cuts?.size || info.arcades?.length || info.passage || info.rec.holes?.length ||
        bottom > 3 || info.top < 8) throw Error('Ověřit průchody nebo výšky');
    const p = info.rec.p, segs = c.tileSegs.get(key).filter(s => s.id === id);
    if (segs.length !== p.length/2 || segs.some((s,i) =>
      s.ax !== p[2*i] || s.az !== p[2*i+1] || s.bx !== p[(2*i+2)%p.length] || s.bz !== p[(2*i+3)%p.length] ||
      s.base !== bottom || s.top !== info.top || s.endBase !== undefined)) throw Error('Jiná kolizní stěna');
    return { id, p: [...p], bottom, top: info.top };
  });

  // Stejné kružnice jako #712. Počty podle polohy středu; hit je nezávislý.
  const counts = { samples: 0, house: 0, next: 0, gap: 0, hit: 0, free: 0 };
  for (let ring = 1; ring <= 44; ring++) for (let i = 0; i < 128; i++) {
    const a = i*Math.PI/64, d = ring === 44 ? 2.199 : ring/20;
    const px = x+d*Math.cos(a), pz = z+d*Math.sin(a), ground = c.groundAt(px,pz);
    const first = pointInRing(px,pz,bodies[0].p), second = pointInRing(px,pz,bodies[1].p);
    if (ground.water || ground.bridge || ground.y < 3 || ground.y > 6 || (first && second) ||
        c.inside(px,pz,ground.y+.5) !== (first || second)) throw Error('Jiná překážka');
    counts.samples++;
    counts[first ? 'house' : second ? 'next' : 'gap']++;
    if (c.resolve(px,pz,.35,ground.y).hit) counts.hit++;
    if (c.freeSpot(px,pz,.35,0)) counts.free++;
  }
  const free = ([a,b]) => !!c.freeSpot(a,b,.35,0);
  // Jeden disk pokrývá celou kapsli úsečky od chodníku, včetně konců.
  const dx = sidewalk[0]-outsideContact[0], dz = sidewalk[1]-outsideContact[1];
  const corridor = !!c.freeSpot(sidewalk[0]-dx/2,sidewalk[1]-dz/2,.35+Math.hypot(dx,dz)/2,0);
  const ridge = buildings.tiles.get(key).meshes.some(m => {
    const p = m.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) if (Math.hypot(p.getX(i)+117,p.getZ(i)+207.1)<.18 &&
      Math.abs(p.getY(i)-31.9)<.08) return true;
    return false;
  });
  return { counts, doors, bodies, ridge, corridor, contact: [insideContact,outsideContact,sidewalk,trial,approach].map(free) };
}

function capture({ eye, target, look }) {
  const { camera, scene, renderer, terrain, collision } = window.game;
  const c = camera.clone(), [x,z] = eye;
  if (!collision.freeSpot(x,z,.35,0)) throw Error('Kamera uvnitř překážky: '+eye);
  const y = terrain.heightAt(x,z)+1.65;
  c.position.set(x,y,z);
  c.lookAt(look[0],y+.5,look[1]);
  c.updateProjectionMatrix();
  renderer.render(scene,c);
  return { matrix: [...c.matrixWorld.elements,...c.projectionMatrix.elements].map(v => v === 0 ? 0 : v),
    ray: collision.rayDistance(x,z,...target,y+1), length: Math.hypot(target[0]-x,target[1]-z),
    jpg: renderer.domElement.toDataURL('image/jpeg',.94).split(',')[1] };
}

const browser = await launchBrowser({ longRun: true });
try {
  console.log(describe(browser));
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const until = (fn,arg) => page.waitForFunction(fn,arg,{ timeout: 45_000*T });
  const url = gameUrl();
  url.searchParams.set('quality','medium');
  await fixClock(page,[2026,6,15]);
  await page.goto(url.href);
  await checkRenderer(page);

  async function start() {
    await startGame(page, { buttonTimeout: 60_000*T });
    await until(() => window.game?.started && window.game.canTravel && window.game.player.onGround);
    await clearWeather(page);
    await page.evaluate(async () => {
      const game = window.game;
      game.time.setDate(2026,6,15);
      game.time.seconds = 13*3600;
      game.time.paused = true;
      const { hash01 } = await import('/src/core/util.ts');
      // Čteme skutečný cíl a polohu při E, akci ani výstup nenahrazujeme.
      const enter = game.interiors.enter.bind(game.interiors);
      game.interiors.enter = (...args) => {
        const { pos: { x,y,z }, heading } = game.player;
        const pois = game.world.tiles.get('-1,-1').data.pois.filter(p => 1+Math.floor(hash01(p.id)*1e6) === args[4]);
        if (pois.length !== 1 || !game.collision.freeSpot(x,z,.35,0)) throw Error('Neplatné potvrzení');
        const marker = args.slice(2,4);
        const ray = game.collision.rayDistance(x,z,...marker,y+1);
        window.from = { id: pois[0].id, pos: [x,z], y, heading, marker, ray, clear: ray === Math.hypot(marker[0]-x,marker[1]-z) };
        return enter(...args);
      };
    });
  }
  const ready = () => until(() => window.game.world.measurementStatus(-120,-200,500).ready && !window.game.terrain.uploading);
  const spawn = async ([x,z]) => {
    await page.evaluate(([x,z]) => {
      const game = window.game;
      game.player.spawn(x,z);
      game.rig.target.copy(game.player.pos);
      game.rig.snap();
    },[x,z]);
    await ready();
    await waitForSim(page, .5, Math.max(30_000, (.5) * 6000));
  };
  await start();
  await spawn([-120,-213.3]); // chodník Široké
  const result = await page.evaluate(survey,g);
  console.log('Kolize',JSON.stringify(result));
  assert.equal(result.ridge,combined);
  for (const b of result.bodies) assert.deepEqual(b.p,[...tile.buildings.find(r => r.id === b.id).p]);
  for (const [i,d] of result.doors.entries()) {
    assert.ok(distance(d.marker,[g.shop,g.control][i].marker) < 1e-10 && d.name === null && d.type === 'shop');
  }
  assert.ok(!result.doors[0].spot && result.doors[1].spot);
  assert.deepEqual(result.counts,{ samples: 5632, house: 4811, next: 818, gap: 3, hit: 919, free: 0 });
  assert.deepEqual(result.contact,[false,true,true,true,true]);
  assert.ok(result.corridor && g.minimum > reach);
  const views = {};
  const street = g.sidewalk;
  async function shot(name,eye,target) {
    const { jpg,...view } = await page.evaluate(capture,{ eye,target,look: name === 'siroka' || name === 'roh' ? g.shop.marker : g.trial });
    writeFileSync(out+'-'+name+'.jpg',Buffer.from(jpg,'base64'));
    assert.ok(view.matrix.every(Number.isFinite));
    views[name] = view;
    console.log(name,view.ray,view.length);
    return view;
  }
  for (const [name,eye] of [['roh',[-128,-215]],['siroka',[-117.6,-214.5]],['parizska',street]]) {
    const view = await shot(name,eye,g.shop.marker);
    assert.ok(view.ray < view.length);
  }

  const state = () => page.evaluate(() => {
    const { player, collision, canTravel } = window.game;
    const { pos: { x,y,z }, heading } = player;
    if (!canTravel || player.collision !== collision) throw Error('Chybí pěší režim');
    return { pos: [x,z], y, heading, free: !!collision.freeSpot(x,z,.35,0), inside: collision.inside(x,z,y+.5) };
  });
  async function walk(target) {
    const steer = ([x,z]) => {
      const game = window.game, p = game.player.pos;
      game.rig.yaw = Math.atan2(x-p.x,z-p.z);
      if (!game.canTravel || !game.collision.freeSpot(p.x,p.z,.35,0)) throw Error('Překážka na trase');
      return Math.hypot(x-p.x,z-p.z) < .24;
    };
    await page.evaluate(steer,target);
    await page.keyboard.down('KeyW');
    try { await until(steer,target); } finally { await page.keyboard.up('KeyW'); }
    await waitForSim(page, .65, Math.max(30_000, (.65) * 6000));
    const at = await state();
    console.log('W',target,at.pos);
    assert.ok(at.free && distance(at.pos,target) < .4);
  }
  async function enter(id,marker) {
    await until(() => window.game.offers.filter(o => o.key === 'KeyE').sort((a,b) => a.dist-b.dist)[0]?.label.startsWith('Vstoupit'));
    await page.keyboard.press('KeyE');
    await until(() => window.game.interiors.current?.type === 'shop' && !window.game.fading);
    const from = await page.evaluate(() => window.from);
    console.log('E',from);
    assert.ok(from.id === id && distance(marker,from.marker) < 1e-10 && distance(from.pos,marker) < reach);
    assert.equal(from.clear,id === side);
    return from;
  }
  async function leave(from,blocked = false) {
    await page.evaluate(() => { window.game.rig.yaw = 0; });
    await page.keyboard.down('KeyW');
    try { await until(() => window.game.offers.some(o => o.label === 'Odejít ven' && o.dist < .35)); }
    finally { await page.keyboard.up('KeyW'); }
    await waitForSim(page, .5, Math.max(30_000, (.5) * 6000));
    await page.keyboard.press('KeyE');
    await until(() => window.game.canTravel && window.game.player.onGround);
    await waitForSim(page, .2, Math.max(30_000, (.2) * 6000));
    const at = await state();
    console.log('Návrat',at);
    assert.equal(at.heading,from.heading+Math.PI);
    if (blocked) assert.ok(at.inside && !at.free && distance(at.pos,from.marker) < .02);
    else {
      assert.ok(at.free && distance(at.pos,combined ? from.pos : from.marker) < .02);
      if (combined) assert.ok(Math.abs(at.y-from.y) < .02);
    }
    return at;
  }

  // Jediná dočasná změna dveří v této stránce. Pozice je ve stejné buňce Places.
  await page.evaluate(async ({ shop,trial }) => {
    const { hash01 } = await import('/src/core/util.ts');
    const d = window.game.places.doors.find(d => d.tile === '-1,-1' && d.seed === 1+Math.floor(hash01(shop.id)*1e6));
    if ([d.x,d.z].some((v,i) => Math.floor(v/40) !== Math.floor(trial[i]/40))) throw Error('Jiná buňka dveří');
    [d.x,d.z] = trial;
  },g);
  await waitForSim(page, .2, Math.max(30_000, (.2) * 6000));
  const view = await shot('pokus',street,g.trial);
  assert.equal(view.ray,view.length);
  assert.deepEqual(view.matrix,views.parizska.matrix);
  await page.setViewportSize({ width: 800, height: 450 });
  if (combined) assert.deepEqual(views,JSON.parse(readFileSync(dir+'/'+engine+'-A.json')).views);
  await walk([-125,-210]);
  await walk([-124.6,-208.1]);
  await walk(g.approach);
  const from = await enter(side,g.trial);
  const back = await leave(from);
  await walk(g.sidewalk);
  await walk(g.approach);
  const saved = await enter(side,g.trial);
  await page.evaluate(from => {
    if (!window.game.save()) throw Error('Neuloženo');
    const s = JSON.parse(localStorage.getItem('prague-life-save'));
    if (s.v !== 5 || Math.hypot(s.pos[0]-from.pos[0],s.pos[1]-from.pos[1],s.height-from.y) >= .02 ||
        s.heading !== from.heading) throw Error('Chybná venkovní poloha při uložení uvnitř');
  },saved);
  await page.reload();
  await start();
  await ready();
  const restored = await state();
  console.log('Obnova',restored);
  assert.ok(restored.free && distance(restored.pos,saved.pos) < .02 && Math.abs(restored.y-saved.y) < .02);
  assert.equal(restored.heading,saved.heading);
  // Nová stránka už nemá pokusný posun; čelní obchod beze změny.
  assert.deepEqual((await page.evaluate(survey,g)).doors,result.doors);
  await walk([-122.9,-204.1]);
  await walk([-121.72,-205.44]);
  const check = await enter(front,g.control.marker);
  const exit = await leave(check,!combined);
  if (combined) await walk([-124.6,-208.1]);
  assert.deepEqual(errors,[]);
  writeFileSync(out+'.json',JSON.stringify({ result,views,from,back,saved,restored,check,exit },null,2));
} finally {
  await browser.close();
}

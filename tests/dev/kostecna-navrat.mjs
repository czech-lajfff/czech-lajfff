// Izolované servery a vstupy: docs/IPR-KOSTECNA-NAVRAT.md.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { checkRenderer, describe, engine, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForBudgetTiles } from '../lib/budgetTiles.mjs';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';

const file = 't_-1_-1.bin', key = '-1,-1';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const dir = process.env.KOSTECNA;
assert.ok(dir);

// Pouze v dočasné kopii B. Stejná sonda #707, výběr také jen v paměti.
async function serve() {
  const { createServer } = await import('vite');
  const fixture = readFileSync(dir+'/roofs.json','utf8');
  assert.equal(sha(fixture),'1a76bb8349b721840f4d63a543450c9ba785302a44ff64cf07fa66f87ce0a73c');
  const plugin = {
    name: 'kostecna-navrat', enforce: 'pre',
    transform(code,id) {
      const path = id.split('?')[0];
      if (path.endsWith('/iprBuildingTiles.json')) {
        const tiles = JSON.parse(code);
        assert.ok(!(file in tiles));
        tiles[file] = [{ slot: 31, id: 37086981 }, { slot: 32, id: 37086982 }];
        return JSON.stringify(tiles);
      }
      if (!path.endsWith('/worldWorker.ts')) return;
      const mark = 'return result.size ? result : null;';
      assert.equal(code.split(mark).length,2);
      return code.replace(mark, `
        if (file === '${file}') {
          const sample = new Map(${fixture});
          if (result.size !== sample.size) return null;
          for (const [id,r] of sample) {
            if (JSON.stringify(selected.get(id)) !== JSON.stringify(r.faces) ||
                JSON.stringify([...result.get(id).rec.p]) !== JSON.stringify(r.footprint)) return null;
          }
          for (const [id,r] of sample) result.get(id).iprRoof = r.after;
        }
        ${mark}`) + `
        // Jen na pokyn před init jako v ipr-cache. Nezkracovat čas opakování.
        const schedule = self.setTimeout.bind(self);
        const held = [];
        self.addEventListener('message', ({data}) => {
          if (data.t === 'hold556') self.setTimeout = (fn, delay, ...args) =>
            delay === 1500 ? held.push([fn,delay,...args]) : schedule(fn,delay,...args);
          if (data.t === 'resume556') {
            self.setTimeout = schedule;
            for (const args of held.splice(0)) schedule(...args);
          }
        });`;
    },
  };
  const server = await createServer({ plugins: [plugin], server: { host: '127.0.0.1', port: 5563, strictPort: true } });
  await server.listen();
  server.printUrls();
}

// Skutečná ztráta záznamu, ne vazby. Nová délka i SHA v odpovědi katalogu,
// aby se soubor dostal až do dekodéru. Výběr i očekávané sloty jsou stále dva.
function withoutSlot(bytes, slot) {
  assert.deepEqual([...decodeIprTile(Uint8Array.from(bytes).buffer,-1,-1).keys()],[31,32]);
  const split = 18+6*bytes.readUInt16LE(14)+7*bytes.readUInt16LE(16);
  const body = Buffer.concat([bytes.subarray(0,12),slot === 31 ? bytes.subarray(split) : bytes.subarray(12,split)]);
  body.writeUInt16LE(1,10);
  assert.deepEqual([...decodeIprTile(Uint8Array.from(body).buffer,-1,-1).keys()],[63-slot]);
  return body;
}

async function snapshot({ key,wall }) {
  const { cast, gableSection, triangles } = await import('/tools/ipr-3d/kostecna-navrat.mjs');
  const g = window.game, b = g.buildings, tile = b.tiles.get(key), batch = b.lod[0];
  const id = b.lodTiles.find(t => t.key === key).ids[0];
  const range = batch.getGeometryRangeAt(batch.getGeometryIdAt(id));
  const digest = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
    n => n.toString(16).padStart(2,'0')).join('');
  async function inspect(parts) {
    const hashes = [], heights = [[],[],[]];
    let shield = null;
    for (const [m,start,count,first,length] of parts) {
      const index = Uint32Array.from(m.index.array.subarray(first,first+length),i => i-start);
      if (index.some(i => i >= count)) throw Error('Index mimo rozsah.');
      const slice = a => a.array.slice(start*a.itemSize,(start+count)*a.itemSize);
      const position = window.iprLodSlice(m.attributes.position, start, count), mesh = { position,index };
      hashes.push(await Promise.all([position,index,slice(m.attributes.normal),slice(m.attributes.color)].map(digest)));
      const faces = triangles(mesh);
      const result = gableSection(mesh,wall);
      if (result) {
        if (shield) throw Error('Dva štíty');
        shield = { face: result.gable.face, offset: result.offset,
          hits: [20,22.099].map(y => cast(faces,wall,.5,y)) };
      }
      // Svislice na obou stranách původní ztráty hřebene v #707.
      for (const { points: [a,b,c],normal } of faces) {
        if (normal.y <= 0) continue;
        for (const [i,d] of [-.1,.001,.1].entries()) {
          const x = -75.538765+d*wall.towardB[0], z = -196.356415+d*wall.towardB[1];
          const det = (u,v) => (u.x-x)*(v.z-z)-(v.x-x)*(u.z-z);
          if (Math.max(det(a,b),det(b,c),det(c,a)) <= 0)
            heights[i].push(a.y-((x-a.x)*normal.x+(z-a.z)*normal.z)/normal.y+g.terrain.waterLevelAsl);
        }
      }
    }
    return { hashes,shield,heights };
  }
  const near = tile.meshes.map(({geometry:m}) => [m,0,m.attributes.position.count,0,
    tile.details.find(d => d.geo === m)?.start ?? m.index.count]);
  const far = [[batch.geometry,range.vertexStart,range.vertexCount,range.indexStart,range.indexCount]];
  return { near: await inspect(near), far: await inspect(far) };
}

// Posun pouze výběru LOD. Stejná kamera i uvnitř pásma, shader a buffer hry.
// Close-up hrotu ze strany 122 je diagnostika z výšky střechy, ne pohled chodce.
function capture({ key,eye,look,detail }) {
  const g = window.game, b = g.buildings, r = g.renderer, c = g.camera.clone();
  const tile = b.tiles.get(key), batch = b.lod[0], entry = b.lodTiles.find(t => t.key === key);
  const focus = c.position.clone(), auto = r.shadowMap.autoUpdate;
  c.position.set(eye[0],eye[1] ?? g.terrain.heightAt(eye[0],eye[2])+1.65,eye[2]);
  c.lookAt(...look);
  c.near = .05;
  c.far = 5000;
  c.updateProjectionMatrix();
  const images = {}, samples = {}, gl = r.getContext();
  const step = n => {
    focus.set(-500-b.doorEnd+28*(1-n/16),30,-250);
    if (!n) b.updateLod(focus,1800,b.doorEnd);
    else b.updateDoors(focus);
    if (b.activeDoors.find(d => d.key === key)?.steps !== n ||
        batch.getVisibleAt(entry.ids[0]) !== (n > 0) || tile.meshes.some(m => m.visible !== (n < 16)))
      throw Error('Nesouhlasí viditelnost v kroku '+n);
    if (n < 16 && tile.meshes.some(m => !m.geometry.attributes.lodDoor.array.every(v => v === n)))
      throw Error('Maska LOD0');
    if (n && !batch.geometry.attributes.lodDoor.array.subarray(entry.start,entry.start+entry.count)
      .every(v => v === (n === 16 ? 0 : -n))) throw Error('Maska LOD1');
  };
  try {
    r.shadowMap.autoUpdate = false;
    for (let n = 0; n <= 16; n++) {
      step(n);
      if (![0,8,16].includes(n)) continue;
      r.render(g.scene,c);
      if (detail) {
        const rgb = new Uint8Array(32*32*4);
        gl.readPixels(624,344,32,32,gl.RGBA,gl.UNSIGNED_BYTE,rgb);
        samples[n] = rgb;
      }
      images[n] = r.domElement.toDataURL('image/jpeg',.95).split(',')[1];
    }
    const pixels = { different: 0, wrong: 0, max: 0 };
    if (detail) for (let i = 0; i < 1024; i++) {
      const x = i%4, y = (i>>5)%4, u = x>>1, v = y>>1;
      const rank = 4*(2*((x^y)&1)+(y&1))+2*(u^v)+v;
      const delta = (a,b) => Math.max(...[0,1,2].map(j => Math.abs(samples[a][4*i+j]-samples[b][4*i+j])));
      const error = delta(8,rank < 8 ? 16 : 0);
      if (delta(0,16) > 2) pixels.different++;
      if (error > 2) pixels.wrong++;
      pixels.max = Math.max(pixels.max,error);
    }
    return { camera: [...c.matrixWorld.elements,...c.projectionMatrix.elements], images, pixels };
  } finally {
    r.shadowMap.autoUpdate = auto;
    b.updateLod(g.camera.position,1800,b.doorEnd);
  }
}

async function shots(page,out,name,ipr) {
  const cameras = {};
  const views = [
    ['ulice',[-62,null,-170],[-77,18,-193]],
    ['hreben',[-70,30,-200],[-76.2,22,-197.45]],
    ...ipr ? [] : [['stit',[-75.8577,22.099,-197.657],[-76.2,22.099,-197.45]]],
  ];
  for (const hour of [13,22]) {
    await page.evaluate(h => { window.game.time.seconds = h*3600; },hour);
    await page.waitForFunction(h => h === 22 ? window.game.buildings.night.value > .7 :
      window.game.buildings.night.value < .05,hour);
    for (const [view,eye,look] of views) {
      const detail = view === 'stit', label = name+'-'+view+'-'+hour;
      const { camera,images,pixels } = await page.evaluate(capture,{ key,eye,look,detail });
      assert.ok(camera.every(Number.isFinite));
      cameras[view+hour] = camera;
      for (const [n,image] of Object.entries(images))
        writeFileSync(out+'/'+label+'-'+n+'.jpg',Buffer.from(image,'base64'));
      if (detail) {
        console.log(label,pixels);
        assert.ok(pixels.different > 900 && pixels.wrong === 0);
      }
    }
  }
  return cameras;
}

async function walk(page) {
  await page.setViewportSize({ width: 640,height: 360 });
  await page.evaluate(() => {
    const g = window.game;
    g.time.seconds = 13*3600;
    g.player.spawn(-87,-174,Math.PI/2);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  });
  const mid = [-70.4,-183.6];
  for (const end of [mid,[-56,-192],mid,[-87,-174]]) {
    await page.keyboard.down('ShiftLeft');
    await page.keyboard.down('KeyW');
    try {
      await page.waitForFunction(([x,z]) => {
        const g = window.game, p = g.player.pos;
        g.rig.yaw = Math.atan2(x-p.x,z-p.z);
        return Math.hypot(p.x-x,p.z-z) < 1 && Math.abs(g.collision.groundAt(p.x,p.z,p.y+.5).y-p.y) < .3;
      },end,{ timeout: 18000*T });
    } finally {
      await page.keyboard.up('KeyW');
      await page.keyboard.up('ShiftLeft');
    }
  }
  console.log('✓ Kostečná pěšky tam a zpět');
}

async function run() {
  const forced = process.argv.includes('--no-multidraw');
  const out = dir+'/shots/'+engine+(forced ? '-forced' : '-auto');
  mkdirSync(out,{ recursive: true });
  const { wall } = JSON.parse(readFileSync(dir+'/cut.json'));
  assert.equal(wall.exact,true);
  const bytes = readFileSync(dir+'/out1/'+file);
  assert.equal(sha(bytes),'baf21508a344d8f4025a47b7aca400ac6b2584967509591e8be6f7d12d32632d');
  const browser = await launchBrowser();
  console.log(describe(browser),out);
  const reference = {};
  try {
    for (const name of ['A','B','503','31','32','404','hash']) {
      const url = gameUrl(), errors = [];
      url.port = name === 'A' ? '5561' : '5563';
      url.searchParams.set('quality','medium');
      if (forced) url.searchParams.set('multidraw','0');
      const page = await browser.newPage({ viewport: { width:1280,height:720 },locale:'cs-CZ' });
      await installIprLodProbe(page);
      const slot = ['31','32'].includes(name) ? Number(name) : null;
      const body = slot ? withoutSlot(bytes,slot) : Buffer.from(bytes);
      if (name === 'hash') body[body.length-1] ^= 1;
      let requests = 0, manifests = 0;
      page.on('pageerror',e => errors.push(e.message));
      page.on('console',m => {
        if (m.type() !== 'error') return;
        if (['404','503'].includes(name) && m.location().url.endsWith('/ipr-3d/'+file) && m.text().includes(name)) return;
        errors.push(m.text());
      });
      if (name === '503') await page.addInitScript(() => {
        const send = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function(m,...args) {
          if (m.t === 'init') {
            window.firstWorker ??= this;
            send.call(this,{ t: 'hold556' });
          }
          return send.call(this,m,...args);
        };
      });
      if (slot) await page.route('**/ipr-3d/manifest.json',async route => {
        const response = await route.fetch(), json = await response.json();
        Object.assign(json.tiles.find(t => t.file === file),{ bytes: body.length,sha256: sha(body) });
        manifests++;
        await route.fulfill({ response,json });
      });
      await page.route('**/ipr-3d/'+file,route => {
        requests++;
        if (name === '404' || (name === '503' && requests === 1)) return route.fulfill({ status: Number(name) });
        if (slot || name === 'hash') return route.fulfill({ body,contentType:'application/octet-stream' });
        return route.continue();
      });
      await fixClock(page,[2026,6,15]);
      await page.goto(url.href);
      await checkRenderer(page);
      await startGame(page, { buttonTimeout: 60000*T });
      await page.waitForFunction(() => window.game.started);
      await clearWeather(page);
      const mode = await page.evaluate(() => {
        const g = window.game;
        g.time.setDate(2026,6,15);
        g.time.seconds = 13*3600;
        g.time.paused = true;
        g.city.weather.snowCover = g.city.weather.wet = 0;
        g.player.spawn(-70,-184,0);
        g.rig.target.copy(g.player.pos);
        g.rig.snap();
        const { active,forced } = g.multiDrawFallback;
        return { active,forced };
      });
      if (forced) assert.ok(mode.active && mode.forced);
      await waitForBudgetTiles(page);
      const geometry = await page.evaluate(snapshot,{ key,wall });
      console.log(name,mode,requests,geometry.far.shield,geometry.far.heights);
      assert.equal(requests,name === 'A' ? 0 : 1);
      assert.equal(manifests,slot ? 2 : 0); // worker budov i samostatné načtení mostu
      if (name === 'B') {
        assert.equal(geometry.far.shield,null);
        for (const lod of ['near','far']) {
          assert.notDeepEqual(geometry[lod].hashes,reference.A.geometry[lod].hashes);
          for (const ys of geometry[lod].heights) assert.ok(ys.length === 1 && Math.abs(ys[0]-211.7) < .001);
        }
      } else {
        const { hits,face } = geometry.far.shield;
        for (const ray of hits) assert.ok(ray.length === 1 && ray[0].face === face && Math.abs(ray[0].offset) < .000004);
        if (name !== 'A') assert.deepEqual(geometry,reference.A.geometry);
      }
      const result = { mode,geometry };
      if (['A','B','503'].includes(name)) {
        result.cameras = await shots(page,out,name,name === 'B');
        if (name !== 'A') for (const [k,v] of Object.entries(result.cameras))
          assert.deepEqual(v,reference.A.cameras[k]);
      }
      if (name === '503') {
        await page.evaluate(key => {
          const g = window.game;
          if (window.firstWorker !== g.world.worker) throw Error('Jiný worker');
          window.oldNear = g.buildings.tiles.get(key);
          g.world.worker.postMessage({ t: 'resume556' });
        },key);
        await page.waitForFunction(key => window.oldNear !== window.game.buildings.tiles.get(key),key);
        assert.ok(await page.evaluate(() => window.firstWorker === window.game.world.worker));
        assert.equal(requests,2);
        result.recovered = await page.evaluate(snapshot,{ key,wall });
        assert.deepEqual(result.recovered,reference.B.geometry);
        console.log('✓ 503 → oba LOD jako B, stejný worker');
      }
      if (['A','B'].includes(name)) await walk(page);
      await page.close();
      assert.deepEqual(errors,[]);
      reference[name] = result;
      writeFileSync(out+'/'+name+'.json',JSON.stringify({ ...result,requests,manifests },null,2));
    }
  } finally { await browser.close(); }
}

if (process.argv.includes('--serve')) await serve();
else await run();

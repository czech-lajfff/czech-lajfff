// Izolované interiéry: statické vybavení, samostatně také pohled na obsluhu a skrz okno.
// GAME_URL=http://localhost:5174 PW_GL=mesa xvfb-run -a node tests/dev/interior-shots.mjs [adresář] [--reference]
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
const reference = process.argv.includes('--reference');
const dir = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'test-results/interiery';
mkdirSync(dir, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 540 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.route('**/interior-fixture', r => r.fulfill({ contentType: 'text/html', body: '<body style="margin:0"><link rel="icon" href="data:,">' }));
  await page.goto(new URL('/interior-fixture', process.env.GAME_URL ?? 'http://localhost:5174').href);
  await checkRenderer(page);
  for (const view of ['pub','shop','cafe','church','church-light','museum','hotel','bank','mall','restaurant','theatre','fast_food','pharmacy','service','window','window-dusk']) {
    const type = view === 'church-light' ? 'church' : view === 'service' || view.startsWith('window') ? 'pub' : view;
    const stats = await page.evaluate(async ({type,view,reference}) => {
      const { Interiors } = await import('/src/interiors/Interiors.ts');
      const T = await import('/node_modules/three/build/three.module.js');
      const renderer = window.fixtureRenderer ??= new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
      renderer.setSize(900, 540);
      document.body.append(renderer.domElement);
      const ctx = { time: { hours: 13 }, player: {pos: {x: 0, z: 0}} };
      const interiors = new Interiors(ctx);
      const { scene, cast } = interiors.build(type, '', 216);
      const camera = new T.PerspectiveCamera(64, 900/540, 0.1, 150);
      camera.position.set((type === 'church' ? 1.4 : ['theatre','museum','mall'].includes(type) ? 8 : 3.2), type === 'church' ? 3.6 : 1.9, (type === 'church' ? 20 : ['theatre','museum','mall'].includes(type) ? 14 : 5.5));
      camera.lookAt(0, type === 'church' ? 3.5 : 1.25, type === 'church' ? -16 : -5);
      if (type === 'church') {
        camera.position.set(1.3, 2.4, 17); camera.lookAt(-1, 8, -8);
        interiors.scene = scene;
        interiors.current = { type, name: '' };
        interiors.update(0, Math.PI/3);
        if (view === 'church-light') {
          const { roomPlan } = await import('/src/interiors/roomPlan.ts');
          const { W, D } = roomPlan(type,216);
          camera.position.set(-W/2+1.6,2.1,-D/2+5.8);
          camera.lookAt(-W/2+3.4,.15,-D/2+3);
          if (!reference) {
            // Mění se pouze výška slunce, nikoli barva oblohy nebo intenzita svítidel.
            interiors.update(0,-.1);
            renderer.render(scene,camera);
            const dark = renderer.domElement.toDataURL();
            interiors.update(0, Math.PI/3);
            renderer.render(scene,camera);
            if (renderer.domElement.toDataURL() === dark) throw Error('Pod oknem chybí barevné světlo');
          }
        }
      }
      if (type === 'museum') {
        const { roomPlan } = await import('/src/interiors/roomPlan.ts');
        const { W, D } = roomPlan(type,216);
        camera.position.set(-W*.3+2.7,1.8,-D/2+8);
        camera.lookAt(-W*.3,1.45,-D/2+5);
      }
      interiors.scene = scene;
      const dusk = view === 'window-dusk';
      if (dusk) ctx.time.hours = 19;
      interiors.update(dusk ? .35 : 0, dusk ? -.08 : Math.PI/3);
      if (view.startsWith('window')) {
        const { roomPlan } = await import('/src/interiors/roomPlan.ts');
        const { W, D } = roomPlan(type,216);
        camera.position.set(W/2-1.6,1.67,-D/2+3.45);
        camera.lookAt(W/2,1.99,-D/2+3);
      }
      if (view === 'service') {
        const { InteriorCrowd } = await import('/src/interiors/InteriorCrowd.ts');
        const crowd = new InteriorCrowd(null,null,() => ({ temp:21, month:6 }));
        crowd.populate(scene,cast,13,216);
        const waiter = crowd.group.list[1], start = waiter.z;
        for (let i=0;i<600;i++) crowd.group.update(1/30);
        camera.position.set(1,1.7,4.6);
        camera.lookAt(1.7,1.3,-4.5);
        camera.updateMatrixWorld();
        crowd.update(0,camera,true);
        if (!reference && waiter.z < start+3) throw Error('Obsluha nedošla ke stolu');
      }
      renderer.render(scene, camera);
      const { calls, triangles } = renderer.info.render;
      if (!reference) {
        if (calls > (type === 'museum' || view === 'service' ? 3 : 2) || triangles <= 0) throw Error(type + ': rozpočet statické místnosti');
        const sun = scene.children.find(o => o.isDirectionalLight);
        if (!sun || (!dusk && sun.intensity <= 0)) throw Error(type + ': ve dne schází světlo z oken');
        if (view === 'window') {
          // Stejná kamera i osvětlení nábytku: změnit se smí pouze sklo.
          const clear = renderer.domElement.toDataURL();
          const intensity = sun.intensity;
          for (const [cloud, elevation] of [[1,Math.PI/3], [0,-.2]]) {
            interiors.update(cloud,elevation);
            sun.intensity = intensity;
            renderer.render(scene,camera);
            if (renderer.domElement.toDataURL() === clear) throw Error('Sklo nereaguje na počasí nebo Slunce');
          }
          interiors.update(0,Math.PI/3);
          renderer.render(scene,camera);
        }
        ctx.time.hours = 0;
        interiors.update(0, -Math.PI/4);
        if (type === 'church') {
          const {roomLight} = await import('/src/interiors/roomMaterials.ts');
          if (roomLight.value.z !== 0) throw Error('Noční barevná stopa vitráže');
        }
        if (sun.intensity !== 0) throw Error(type + ': o půlnoci svítí denní světlo');
      }
      scene.traverse(o => o.geometry?.dispose());
      return { calls, triangles };
    }, {type,view,reference});
    console.log(view, stats);
    await page.screenshot({path: dir + '/' + view + '.png'});
  }
  if (!reference) for (const reducedMotion of ['reduce','no-preference']) {
    await page.emulateMedia({ reducedMotion });
    await page.evaluate(async reduced => {
      const { Game } = await import('/src/core/Game.ts');
      const el = document.createElement('div'); el.id='fade'; document.body.append(el);
      const state = { fading:false };
      let switched=false;
      await Game.prototype.fade.call(state, () => {
        if (el.classList.contains('on') === reduced) throw Error('Nesprávné zatmění při výměně scény');
        switched=true;
      }, Promise.resolve());
      if (!switched || state.fading || el.classList.contains('on')) throw Error('Nedokončený přechod');
      el.remove();
    }, reducedMotion === 'reduce');
  }
  if (errors.length) throw Error(errors.join('\n'));
} finally { await browser.close(); }

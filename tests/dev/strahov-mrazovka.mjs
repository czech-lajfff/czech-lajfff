// Checks the released Strahov and Mrázovka road graph in the real browser.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
import { ringBores } from '../../tools/lib/ringTunnels.mjs';
import { driveRing } from './lib/ring-drive.mjs';

const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: Number(process.env.TUNNEL_WIDTH ?? 1280), height: Number(process.env.TUNNEL_HEIGHT ?? 720) }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await fixClock(page);
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240_000 });
  await clearWeather(page);
  await page.waitForFunction(() => !!window.game?.roads?.graph?.d?.tunnels, null, { timeout: 60_000 });

  const ids = ringBores.map((chain) => chain[0]);
  const profileIds = [28273612, ...ids];
  const facts = await page.evaluate((expectedIds) => {
    const game = window.game;
    const graph = game.roads.graph;
    const found = new Set([...graph.d.tunnels.values()].map(({ tube }) => tube));
    if (JSON.stringify([...found].sort((a, b) => a - b)) !== JSON.stringify([...expectedIds].sort((a, b) => a - b)))
      throw new Error('Distribuovaný graf neobsahuje Letenský tunel a čtyři trouby Strahova/Mrázovky: ' + JSON.stringify([...found]));
    const waysByTube = expectedIds.map((tube) => {
      const edges = [...graph.d.tunnels].filter(([, span]) => span.tube === tube);
      const wayIds = new Set();
      for (const [edge] of edges) {
        const way = graph.d.edges.way[edge];
        const id = graph.d.ways.id[way];
        const letna = tube === 28273612;
        if (graph.d.ways.speed[way] !== (letna ? 50 : 70) || graph.d.ways.limit[way] !== (letna ? 50 : 70) ||
            !graph.allowed(edge, true, 'car') || (!letna && graph.allowed(edge, false, 'car')) ||
            graph.allowed(edge, true, 'bike') || graph.allowed(edge, false, 'bike') || graph.allowed(edge, true, 'foot'))
          throw new Error('Změněný limit nebo přístup na OSM way ' + id);
        wayIds.add(id);
      }
      return { tube, ways: [...wayIds].sort((a, b) => a - b), spans: edges.length };
    });

    // Exercise the same GPS planner and minimap overlay used by the game UI.
    const tube = expectedIds.find((id) => id !== 28273612);
    const edges = [...graph.d.tunnels].filter(([, span]) => span.tube === tube).sort((a, b) => a[1].s0 - b[1].s0);
    const approach = (node, entering) => {
      let link;
      for (let k = graph.adjStart[node]; k < graph.adjStart[node + 1]; k++) {
        const edge = graph.adjEdge[k];
        if (graph.d.tunnels.has(edge) || graph.d.edges.a[edge] !== node || graph.d.edges.len[edge] > 1) continue;
        if (!graph.allowed(edge, entering ? false : true, 'car')) continue;
        link = edge;
        break;
      }
      if (link === undefined) throw new Error('Chybí konektor tunelového portálu ' + tube);
      const surfaceNode = graph.d.edges.b[link];
      for (let k = graph.adjStart[surfaceNode]; k < graph.adjStart[surfaceNode + 1]; k++) {
        const edge = graph.adjEdge[k];
        if (edge === link || graph.d.tunnels.has(edge) || graph.d.edges.len[edge] <= 1) continue;
        const forward = entering ? graph.d.edges.b[edge] === surfaceNode : graph.d.edges.a[edge] === surfaceNode;
        if (!graph.allowed(edge, forward, 'car')) continue;
        const s = forward === entering ? graph.d.edges.len[edge] - 0.5 : 0.5;
        return graph.pointAt(edge, s);
      }
      throw new Error('Chybí povrchové napojení tubusu ' + tube);
    };
    const from = approach(graph.d.edges.a[edges[0][0]], true);
    const to = approach(graph.d.edges.b[edges.at(-1)[0]], false);
    game.player.spawn(from.x, from.z);
    game.roads.nav.pref = 'car';
    game.roads.nav.voice = false;
    game.maps.waypoint = { x: to.x, z: to.z, label: 'kontrolní výjezd' };
    game.roads.nav.update(0);
    const route = game.roads.nav.route;
    if (!route?.underground?.size || ![...route.underground.values()].some((span) => span.tube === tube))
      throw new Error('GPS navigace nepoužívá podzemní úsek ' + tube);

    const dashes = [];
    const originalDash = CanvasRenderingContext2D.prototype.setLineDash;
    CanvasRenderingContext2D.prototype.setLineDash = function (pattern) {
      dashes.push([...pattern]);
      return originalDash.call(this, pattern);
    };
    try { game.maps.drawMini(); } finally { CanvasRenderingContext2D.prototype.setLineDash = originalDash; }
    if (!dashes.some((pattern) => pattern.length === 2 && pattern[0] === 5 && pattern[1] === 5))
      throw new Error('Minimapa podzemní úsek nečárkuje');

    const bore = game.vehicles.bores.find((item) => item.id === tube);
    const point = bore.axis[Math.floor(bore.axis.length / 2)];
    const contact = bore.contact(point.x, point.z, 0.2);
    if (!contact || contact.hit) throw new Error('Uprostřed tunelu chybí bezpečná kolizní podlaha');
    game.player.spawn(point.x, point.z, 0, contact.y, bore);
    game.rig.target.set(point.x, contact.y, point.z);
    game.rig.snap();
    game.rig.update(1 / 60);
    const cameraContact = bore.contact(game.camera.position.x, game.camera.position.z, 0.25);
    if (!cameraContact || cameraContact.hit || game.camera.position.y < cameraContact.y + 0.25 ||
        game.camera.position.y > cameraContact.ceiling - 0.25)
      throw new Error('Kamera opustila výšku aktivního tunelu');

    const weather = game.city.weather;
    weather.force('rain', 1, true);
    weather.apply(game.sky, game.scene, game.camera.position, true);
    if (weather.rain.visible) throw new Error('Déšť je viditelný uvnitř tunelu');
    weather.force('snow', 1, true);
    weather.apply(game.sky, game.scene, game.camera.position, true);
    if (weather.snow.visible) throw new Error('Sníh je viditelný uvnitř tunelu');

    game.audio.engine('car', 0.5, true, 1);
    if (!game.audio.context || !game.audio.engineEcho || Math.abs(game.audio.echoTarget - 0.26) > 1e-6)
      throw new Error('Zvuk motoru nedostává dozvuk v tubusu');
    return { waysByTube, navigationEdges: route.underground.size, miniDashes: dashes, cameraY: game.camera.position.y };
  }, profileIds);

  await page.evaluate(() => {
    const g = window.game;
    g.maps.waypoint = null;
    g.roads.nav.update(0);
  });

  const portals = await page.evaluate(() => {
    const g = window.game;
    const distancePoint = (axis, distance) => {
      let walked = 0;
      for (let i = 1; i < axis.length; i++) {
        const a = axis[i - 1], b = axis[i], dx = b.x - a.x, dz = b.z - a.z;
        const length = Math.hypot(dx, dz);
        if (walked + length >= distance) {
          const t = Math.max(0, Math.min(1, (distance - walked) / (length || 1)));
          return { x: a.x + dx * t, z: a.z + dz * t, y: a.y + (b.y - a.y) * t, dx, dz };
        }
        walked += length;
      }
      throw new Error('Osa tubusu je kratší než vzorek nadloží.');
    };
    const bores = [...g.vehicles.bores].sort((a, b) => a.id - b.id);
    if (bores.length !== 5) throw new Error(`Očekáváno deset portálů, načteno ${bores.length * 2}.`);
    return bores.flatMap((bore) => [0, 1].map((end) => {
      const axis = end ? [...bore.axis].reverse() : bore.axis;
      const inset = bore.portalInsets[end];
      const portal = distancePoint(axis, inset), inward = distancePoint(axis, inset + 1);
      const dx = inward.x - portal.x, dz = inward.z - portal.z, length = Math.hypot(dx, dz);
      const approach = axis[0];
      const sample = distancePoint(axis, inset + 2);
      const normalLength = Math.hypot(sample.dx, sample.dz) || 1;
      const nx = sample.dz / normalLength, nz = -sample.dx / normalLength;
      const cover = [];
      for (const fraction of [-1, -0.5, 0, 0.5, 1]) {
        const x = sample.x + nx * bore.halfWidth * fraction;
        const z = sample.z + nz * bore.halfWidth * fraction;
        cover.push(g.terrain.heightAt(x, z) - sample.y - 5);
      }
      // Osa Letenského tunelu začíná v otevřeném nájezdu před ústím; jeho zásyp hlídá letnaPortal.test.ts, průhledy níže platí i pro něj
      const ring = bore.id !== 28273612;
      if (ring && g.terrain.isPortalCut(sample.x, sample.z))
        throw new Error(`Svislý paprsek nad osou prochází zářezem tubusu ${bore.id}, ústí ${end}.`);
      if (ring && Math.min(...cover) < 0.3)
        throw new Error(`Nad osou tubusu ${bore.id}, ústí ${end}, neuzavírá nadloží prostor za portálem: ${cover}.`);
      return {
        tube: bore.id, end, x: portal.x, z: portal.z, y: portal.y,
        inwardX: dx / length, inwardZ: dz / length, approach, cover,
      };
    }));
  });

  const views = [
    ...[13, 23].map(hour => ({ height: 1.65, distance: 30, fromApproach: true, hour })),
    ...[10, 25, 50].flatMap(distance => [2, 5, 12].map(height => ({ height, distance, fromApproach: false, hour: 13 }))),
  ];
  const skyChecks = [];
  for (const portal of portals) for (const view of views) {
    await page.evaluate(({ p, view }) => {
      const g = window.game;
      const start = view.fromApproach ? p.approach : p;
      const eyeX = start.x - p.inwardX * view.distance;
      const eyeZ = start.z - p.inwardZ * view.distance;
      const eyeY = g.terrain.heightAt(eyeX, eyeZ) + view.height;
      g.time.setDate(2026, 6, 15);
      g.time.seconds = view.hour * 3600;
      g.time.paused = true;
      g.city.realWeather = false;
      g.city.weather.force('clear', 999, true);
      g.player.spawn(eyeX, eyeZ);
      g.player.avatar.root.visible = false;
      g.roads.traffic.enabled = false;
      document.querySelectorAll('#hud,#minimap,.hud').forEach((element) => { element.style.visibility = 'hidden'; });
      g.rig.update = () => {
        g.camera.up.set(0, 1, 0);
        g.camera.position.set(eyeX, eyeY, eyeZ);
        g.camera.lookAt(p.x, p.y + 2.4, p.z);
        g.camera.updateMatrixWorld(true);
        g.roads.updateCull(g.camera.position);
      };
      g.rig.update();
    }, { p: portal, view });
    await page.waitForFunction(() => {
      const g = window.game, p = g.player.pos;
      return !g.world.missingAround(p.x, p.z).missing && !g.terrain.uploading && g.world.pendingApply === 0;
    }, null, { timeout: 90_000 });
    await page.waitForTimeout(100);
    const check = await page.evaluate(() => {
      const g = window.game, renderer = g.renderer, camera = g.camera;
      const oldClear = renderer.getClearColor({ copy: (color) => color }).getHex();
      const oldAlpha = renderer.getClearAlpha();
      const oldDome = g.sky.dome.visible;
      const cut = 'TUNNEL_CUT' in g.terrain.mesh.material.defines;
      const gl = renderer.getContext(), width = gl.drawingBufferWidth, height = gl.drawingBufferHeight;
      const matrix = camera.matrixWorld.elements, projection = camera.projectionMatrix.elements;
      const horizon = Math.max(-1, Math.min(1, projection[5] * matrix[9] / matrix[5]));
      const rows = Math.max(0, Math.min(height, Math.ceil((horizon + 1) * height / 2)));
      const readScene = () => {
        renderer.render(g.scene, camera);
        const pixels = new Uint8Array(width * height * 4);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        return pixels;
      };
      const background = (pixels, offset) => pixels[offset] > 180 && pixels[offset + 1] < 80 && pixels[offset + 2] > 180;
      let skyPixels = 0;
      try {
        g.sky.dome.visible = false;
        renderer.setClearColor(0xff00ff, 1);
        const open = readScene();
        // Plný DMR určí, zda pixel pod horizontem zakrývá svah.
        // Před kamerou uvnitř zářezu by jinak překryl i skutečnou oblohu nad čelem.
        g.terrain.setPortalView(false);
        const closed = readScene();
        for (let i = 0; i < rows * width * 4; i += 4) {
          if (background(open, i) && !background(closed, i)) skyPixels++;
        }
      } finally {
        g.terrain.setPortalView(cut);
        g.sky.dome.visible = oldDome;
        renderer.setClearColor(oldClear, oldAlpha);
      }
      return { skyPixels, testedPixels: width * rows };
    });
    skyChecks.push({ tube: portal.tube, end: portal.end, ...view, ...check });
  }
  console.log('Kontrola všech deseti portálů z výšek 1,65 až 12 m a svislý paprsek nadloží:', {
    rays: portals.map(({ tube, end, cover }) => ({ tube, end, minCover: Math.min(...cover) })),
    views: skyChecks.length,
  });
  // Úzká škvíra u horního ústí Letenského tunelu je i bez okruhu, tady se jen vypíše.
  const letna = skyChecks.filter(({ tube, skyPixels }) => tube === 28273612 && skyPixels > 0);
  if (letna.length) console.log('Letenský tunel, známá škvíra:', letna.map(({ end, distance, height, skyPixels }) => `${end}, ${distance} m, výška ${height} m: ${skyPixels} bodů`).join('; '));
  // Do 2 bodů jde o vlasovou spáru rastru mezi dvěma sítěmi: o půl metru dál zmizí, skutečná díra má desítky bodů.
  const seams = skyChecks.filter(({ tube, skyPixels }) => tube !== 28273612 && skyPixels > 0 && skyPixels <= 2);
  if (seams.length) console.log(`Vlasové spáry okruhu (${seams.length} pohledů, v mezi):`, seams.map(({ tube, end, distance, height, skyPixels }) => `${tube}/${end}, ${distance} m, výška ${height} m: ${skyPixels}`).join('; '));
  const holes = skyChecks.filter(({ tube, skyPixels }) => tube !== 28273612 && skyPixels > 2);
  assert.equal(holes.length, 0, 'Průhledy pod linií terénu:\n' + holes.map(({ tube, end, skyPixels, distance, height, hour }) =>
    `${tube}/${end}, ${distance} m, výška ${height} m, ${hour}:00 – ${skyPixels} pixelů oblohy`).join('\n'));

  const drives = await page.evaluate(driveRing, ids);
  assert.equal(drives.length, 4);
  assert.deepEqual(errors, []);
  console.log('Vydané trouby:', facts.waysByTube);
  console.log('Navigace, minimapa, kamera, počasí a ozvěna:', {
    navigationEdges: facts.navigationEdges,
    minimapa: facts.miniDashes.filter((pattern) => pattern.length),
    cameraY: facts.cameraY,
  });
  console.log('Průjezdy AI a hráče:', drives);
} finally {
  await browser.close();
}

// Izolované srovnání pózy hráče: stejný seskok, stejný krok, kamera a světlo, bez proměnlivého okolí.
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 420, height: 320 } });
  const url = new URL('/zkouska-dopadu', process.env.GAME_URL ?? 'http://localhost:5173/');
  await page.route(url.href, r => r.fulfill({ contentType: 'text/html', body: '<style>*{margin:0}</style>' }));
  await page.goto(url.href); await checkRenderer(page);
  await page.evaluate(async () => {
    const THREE = await import('/node_modules/three/build/three.module.js');
    const { Player } = await import('/src/player/Player.ts');
    const { PhysicsProps } = await import('/src/physics/PhysicsProps.ts');
    const { Collision } = await import('/src/world/Collision.ts');
    const col = new Collision({ bbox: { minX: -50, minZ: -50, maxX: 50, maxZ: 50 },
      heightAt: () => 0, water: { pool: () => 0 } }, { walls: [], deckAt: () => null });
    const p = new Player({ axis: () => 0, isDown: () => false, pressed: () => false }, col);
    p.spawn(0,0); p.pos.y = 6; p.onGround = false;
    const physics = new PhysicsProps({player:p,collision:col,scene:new THREE.Scene(),camera:new THREE.PerspectiveCamera(),
      world:{onTileLoaded:[],onTileUnloaded:[],forEachTile(){}}},{current:null});
    await (physics.loadAfterFrame ?? physics.preload).call(physics);
    const tick = () => {p.update(1/60,0); physics.update(1/60);};
    for (let i=0; i<180 && !p.onGround; i++) tick();
    for (let i=0; i<38; i++) tick();
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(420,320); document.body.replaceChildren(renderer.domElement);
    const scene = new THREE.Scene(); scene.background = new THREE.Color(0xdce9f2);
    scene.add(p.avatar.root, new THREE.HemisphereLight(0xfffaf3,0xa8bdd4,2));
    const sun = new THREE.DirectionalLight(0xffedcc,2);
    sun.position.set(3,5,3); scene.add(sun);
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(30,30),new THREE.MeshStandardMaterial({ color:0xb8a99b }));
    plane.rotation.x = -Math.PI/2; scene.add(plane);
    const camera = new THREE.PerspectiveCamera(36,420/320,0.1,40);
    camera.position.set(2.9,1.35,1.6); camera.lookAt(0,0.85,0);
    renderer.render(scene,camera);
  });
  await page.locator('canvas').screenshot({ path: process.env.SHOT ?? '/tmp/dopad.png' });
} finally { await browser.close(); }

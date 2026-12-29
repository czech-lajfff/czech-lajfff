// Modul běží přes Vite: fixture i fallback musejí použít tutéž instanci three.js.
import * as THREE from 'three';
import { CarBatch, carBatchGlassGeometry } from '../../../src/vehicles/carBatch.ts';
import { installMultiDrawFallback, compactFallbackInstances } from '../../../src/core/multiDrawFallback.ts';

export async function run(wide) {
  const renderer = new THREE.WebGLRenderer({ antialias: false });
  renderer.setSize(128, 96);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.BasicShadowMap;
  document.body.append(renderer.domElement);
  const gl = renderer.getContext();
  // Počítej až skutečná volání pod náhradou, nezávisle na účtování renderer.info.
  let calls = 0, triangles = 0;
  const draw = gl.drawElements.bind(gl), instanced = gl.drawElementsInstanced.bind(gl);
  gl.drawElements = (mode, count, type, offset) => {
    calls++; triangles += count / 3;
    draw(mode, count, type, offset);
  };
  gl.drawElementsInstanced = (mode, count, type, offset, n) => {
    calls++; triangles += n * count / 3;
    instanced(mode, count, type, offset, n);
  };
  const fallback = installMultiDrawFallback(renderer, true);
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-4, 4, 3, -3, 0.1, 25);
  camera.position.set(1, 5, 6);
  camera.lookAt(0, 0, 0);
  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.position.set(-2, 6, 3);
  sun.castShadow = true;
  scene.add(sun, new THREE.AmbientLight(0xffffff, 0.5));
  const mat = new THREE.MeshStandardMaterial({ roughness: 1 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), mat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const pixels = (bind) => {
    const buf = new Uint8Array(128 * 96 * 4);
    renderer.setRenderTarget(bind);
    gl.readPixels(0, 0, 128, 96, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    renderer.setRenderTarget(null);
    return buf;
  };
  const nDiff = (a, b) => a.reduce((n, v, i) => n + (Math.abs(v - b[i]) > 2), 0);
  const reports = [];
  let inBatch = false, uploads = 0;
  const sub = gl.bufferSubData.bind(gl);
  gl.bufferSubData = (target, ...args) => {
    if (inBatch && (target === gl.ELEMENT_ARRAY_BUFFER || target === gl.COPY_WRITE_BUFFER)) uploads++;
    return sub(target, ...args);
  };
  // U Uint32 druhá geometrie skutečně odkazuje na vrcholy za hranicí 65535.
  const mesh = new THREE.BatchedMesh(5, wide ? 66_000 : 100, 256, mat);
  mesh.castShadow = true;
  mesh.sortObjects = false;
  mesh.perObjectFrustumCulled = true;
  compactFallbackInstances(mesh);
  scene.add(mesh);
  const beforeRender = mesh.onBeforeRender;
  mesh.onBeforeRender = function (...args) {
    inBatch = true;
    try { return beforeRender.apply(this, args); } finally { inBatch = false; }
  };
  const verify = (label, saved, expectedDraws = 2) => {
    const sample = () => {
      const draws = fallback.compacted;
      renderer.render(scene, camera);
      const error = gl.getError();
      if (error !== gl.NO_ERROR) throw Error(`${label}: chyba WebGL ${error}`);
      return { color: pixels(null), shadow: pixels(sun.shadow.map), draws: fallback.compacted - draws };
    };
    const a = sample();
    if (a.draws !== expectedDraws) throw Error(`${label}: očekáváno ${expectedDraws} zhuštění, je ${a.draws}`);
    if (saved && (nDiff(saved.color, a.color) || nDiff(saved.shadow, a.shadow))) throw Error(`${label}: změna po obnově kontextu`);
    mesh.userData.fallbackInstances = false;
    const b = sample();
    mesh.userData.fallbackInstances = true;
    if (nDiff(a.color, b.color) || nDiff(a.shadow, b.shadow)) throw Error(`${label}: rozdíl v obrazu nebo v mapě stínu`);
    reports.push(label);
    return a;
  };
  sun.shadow.mapSize.set(128, 96);
  verify('prázdná dávka', null, 0);
  const g0 = mesh.addGeometry(new THREE.BoxGeometry(1, 1, 0.8), wide ? 65_536 : -1);
  const g1 = mesh.addGeometry(new THREE.SphereGeometry(0.55, 6, 4));
  const tetra = new THREE.TetrahedronGeometry(0.75);
  tetra.setIndex(Array.from({ length: tetra.attributes.position.count }, (_, i) => i));
  const g2 = mesh.addGeometry(tetra);
  const index = mesh.geometry.index;
  if ((index.array instanceof Uint32Array) !== wide || (wide && index.getX(36) < 65_536)) throw Error('Neplatný test typu nebo rozsahu indexu');
  const add = (geo, x, z, color) => {
    const id = mesh.addInstance(geo);
    mesh.setMatrixAt(id, new THREE.Matrix4().makeTranslation(x, 0.6, z));
    mesh.setColorAt(id, new THREE.Color(color));
    return id;
  };
  const a = add(g0, -1.5, 0, 0xff0000);
  verify('jediná instance', null, 0);
  const b = add(g1, 1.5, 0, 0x00ff00);
  const c = add(g0, 0, 1, 0x0000ff);
  const d = add(g2, 0, -1.25, 0x9955ff);
  verify('unikáty vedle opakované geometrie');
  // Část dávky kamera neuvidí, ale světlo ano. Plány ani jejich indexy nesmí sdílet cache.
  camera.position.x -= 3.2;
  camera.updateMatrixWorld();
  verify('různý výřez stínu a kamery', null, 1);
  camera.position.x += 3.2;
  camera.updateMatrixWorld();
  mesh.setVisibleAt(c, false);
  verify('změna viditelnosti');
  const warmedUploads = uploads;
  verify('beze změny rozsahů');
  if (uploads !== warmedUploads) throw Error('Stejný seznam rozsahů zbytečně nahrává index');
  const getSphere = mesh.getBoundingSphereAt;
  let culls = 0;
  mesh.getBoundingSphereAt = function (id, sphere) { culls++; return getSphere.call(this, id, sphere); };
  renderer.render(scene, camera);
  culls = 0;
  renderer.render(scene, camera);
  if (culls || uploads !== warmedUploads) throw Error('Stejná kamera a stav dávek mají znovu použít oba plány');
  reports.push('dva zásahy cache bez cullingu a uploadu');
  const moved = new THREE.Matrix4().makeTranslation(30, 0.6, 0);
  mesh.setMatrixAt(d, moved);
  verify('změna matice instance při stejné kameře', null, 2);
  if (!culls) throw Error('Změna matice musí vyvolat nové ořezání');
  mesh.setMatrixAt(d, moved.makeTranslation(0, 0.6, -1.25));
  verify('návrat instance po změně matice');
  const unchangedUploads = uploads;
  mesh.deleteInstance(b);
  const replacement = add(g1, 0.8, 0.9, 0xffff00);
  if (replacement !== b) throw Error('Scénář musí využít uvolněnou pozici');
  verify('znovupoužitý slot');
  mesh.setGeometryIdAt(a, g1);
  mesh.setGeometryIdAt(replacement, g0);
  verify('výměna LOD, stejný seznam rozsahů');
  mesh.setInstanceCount(9);
  // Three po zvětšení čeká na zápis nové instance; vyvoláme stejný upload i bez přidání slotu.
  const matrix = new THREE.Matrix4(), color = new THREE.Color();
  mesh.getMatrixAt(a, matrix);
  mesh.setMatrixAt(a, matrix);
  mesh.getColorAt(a, color);
  mesh.setColorAt(a, color);
  const before = verify('růst kapacity a posun mapy instancí');
  if (uploads !== unchangedUploads) throw Error('Při výměně ID se má změnit jen mapa instancí, ne index');
  for (const id of [a, replacement, d]) mesh.setVisibleAt(id, false);
  const hidden = verify('vše skryto', null, 0);
  const colorDelta = nDiff(before.color, hidden.color);
  const shadowDelta = nDiff(before.shadow, hidden.shadow);
  if (!colorDelta || !shadowDelta) throw Error(`Skrytá dávka se musí projevit v obrazu i stínu: ${colorDelta}, ${shadowDelta}`);
  for (const id of [a, replacement, d]) mesh.setVisibleAt(id, true);
  // Skutečný shader provozu. Stejná čtyři místa střídají unikáty a opakované
  // karoserie. Po ztrátě kontextu zůstává stejný CarBatch i jeho materiál.
  const cars = new CarBatch('zkouška kol a laku', 4, true);
  const road = new THREE.Scene();
  const light = new THREE.DirectionalLight(0xffffff, 3);
  light.position.set(6, 8, 3);
  road.add(cars.mesh, cars.glassMesh, light, new THREE.AmbientLight(0xffffff, 1));
  const side = new THREE.OrthographicCamera(-12, 12, 2, -2, 0.1, 50);
  side.position.set(12, 3, 0);
  side.lookAt(0, 0.9, 0);
  const checkCars = (saved) => {
    renderer.setSize(576, 96);
    // Po kreslení musí být v aktuálním VAO zase původní index. Obnova
    // kontextu naopak vyžaduje nový pár objektů pro stejnou geometrii.
    let vao, indexBuffer;
    const glassVaos = new Map();
    cars.mesh.onAfterRender = () => {
      const current = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
      const buffer = gl.getParameter(gl.ELEMENT_ARRAY_BUFFER_BINDING);
      if (!gl.isVertexArray(current) || !gl.isBuffer(buffer) ||
          current === saved?.vao || buffer === saved?.indexBuffer ||
          (vao && (current !== vao || buffer !== indexBuffer))) throw Error('CarBatch: chybná vazba indexu VAO');
      vao = current;
      indexBuffer = buffer;
    };
    // Sklo má dvě skupiny materiálu, proto může mít víc VAO; po obnově musí být všechny nové.
    cars.glassMesh.onAfterRender = () => {
      const current = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
      const buffer = gl.getParameter(gl.ELEMENT_ARRAY_BUFFER_BINDING);
      if (!gl.isVertexArray(current) || !gl.isBuffer(buffer)) throw Error('CarBatch: chybná vazba indexu VAO (glass)');
      if (saved?.glassVaos?.some(([v, b]) => v === current || b === buffer)) throw Error('CarBatch: chybná vazba indexu VAO (glass)');
      const prev = glassVaos.get(current);
      if (prev && prev !== buffer) throw Error('CarBatch: chybná vazba indexu VAO (glass)');
      glassVaos.set(current, buffer);
    };
    // cars.tris počítá sklo jednou, kreslí se ale dvakrát (zadní a přední strany).
    const drawnTris = (bodies) => cars.tris + bodies.reduce((n, body) => n + carBatchGlassGeometry(body, 0).index.count / 3, 0);
    const sample = (compact, expected, bodies) => {
      cars.mesh.userData.fallbackInstances = compact;
      cars.glassMesh.userData.fallbackInstances = compact;
      calls = triangles = 0;
      renderer.render(road, side);
      const info = renderer.info.render;
      const expectTris = drawnTris(bodies);
      if (calls !== expected || info.calls !== calls || triangles !== expectTris || info.triangles !== triangles) {
        throw Error(`CarBatch: WebGL ${calls}/${triangles}, three ${info.calls}/${info.triangles}, očekáváno ${expected}/${expectTris}`);
      }
      const image = new Uint8Array(576 * 96 * 4);
      gl.readPixels(0, 0, 576, 96, gl.RGBA, gl.UNSIGNED_BYTE, image);
      if (gl.getError() !== gl.NO_ERROR) throw Error('CarBatch: chyba WebGL');
      return image;
    };
    // Sklo je průhledné a má dvě skupiny (zadní a přední strany), proto se nezhušťuje:
    // každá unikátní geometrie skla kreslí dvě volání navíc ke karoserii.
    const glassDraws = (bodies) => new Set(bodies).size * 2;
    const frame = (bodies, bodyDraws, move = true, paint = true) => {
      cars.begin();
      bodies.forEach((body, i) => cars.add(body, 0, new THREE.Matrix4().makeTranslation(0, 0, i * 6 - 9),
        new THREE.Color(paint ? [0xff2020, 0x20ff20, 0x2020ff, 0xffff20][i] : 0xffffff),
        move ? 0.4 * (i + 1) : 0, move ? 0.15 * (i - 1.5) : 0));
      cars.end();
      const glass = glassDraws(bodies);
      const image = sample(true, bodyDraws + glass, bodies);
      if (nDiff(image, sample(false, new Set(bodies).size + glass, bodies))) throw Error('CarBatch: rozdíl proti nezhuštěné dávce');
      return image;
    };
    const mixed = ['suv', 'coupe', 'suv', 'van'];
    const first = frame(mixed, 2);
    if (!nDiff(first, frame(mixed, 2, false))) throw Error('CarBatch: kola nereagují');
    if (!nDiff(first, frame(mixed, 2, true, false))) throw Error('CarBatch: lak nereaguje');
    frame(['van', 'sedan', 'coupe', 'suv'], 1);
    frame(['coupe', 'sedan', 'coupe', 'sedan'], 2);
    if (nDiff(first, frame(mixed, 2)) || (saved && nDiff(saved.image, first))) throw Error('CarBatch: změna po návratu');
    cars.mesh.userData.fallbackInstances = true;
    cars.glassMesh.userData.fallbackInstances = true;
    renderer.setSize(128, 96);
    reports.push(`CarBatch ${saved ? 'po obnově' : 'před obnovou'}: 3→2, 4→1, 2→2 karoserie + sklo, ${cars.tris} tris ve smíšené dávce`);
    return { image: first, vao, indexBuffer, glassVaos: [...glassVaos] };
  };
  const savedCars = checkCars();
  const snapshot = verify('před ztrátou kontextu');
  renderer.render(scene, camera); // poslední průchody musí mít aktivní a naplněnou cache
  const ext = gl.getExtension('WEBGL_lose_context');
  if (!ext) throw Error('Chybí WEBGL_lose_context');
  const lost = new Promise(r => renderer.domElement.addEventListener('webglcontextlost', r, { once: true }));
  const restored = new Promise(r => renderer.domElement.addEventListener('webglcontextrestored', r, { once: true }));
  ext.loseContext();
  await lost;
  // ANGLE povolí umělou obnovu až po ukončení tasku s událostí ztráty.
  await new Promise(r => setTimeout(r, 200));
  ext.restoreContext();
  await Promise.race([restored, new Promise((_, reject) => setTimeout(() => reject(Error('Kontext se neobnovil')), 5000))]);
  // První snímek po obnově zahodí objekty stínové mapy ztraceného kontextu (INVALID_OPERATION);
  // další snímky už musí být čisté a shodné s obrazem před ztrátou.
  renderer.render(scene, camera);
  gl.getError();
  verify('obnovený kontext', snapshot);
  checkCars(savedCars);
  return reports;
}

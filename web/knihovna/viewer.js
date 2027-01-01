import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export async function show(host, url, fallback, signal) {
  signal.throwIfAborted();
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true });
  if (!context) throw Error('WebGL 2');
  const renderer = new T.WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(36, 1, 0.1, 4000);
  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  const draw = () => renderer.render(scene, camera);
  const resize = new ResizeObserver(() => {
    camera.aspect = host.clientWidth / host.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(host.clientWidth, host.clientHeight, false);
    draw();
  });
  const close = () => {
    resize.disconnect();
    controls.dispose();
    scene.traverse(o => {
      if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); }
    });
    canvas.removeEventListener('webglcontextlost', fallback);
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
  };
  try {
    signal.addEventListener('abort', close, { once: true });
    canvas.addEventListener('webglcontextlost', fallback, { once: true });
    const response = await fetch(url, { signal });
    if (!response.ok) throw Error(response.statusText);
    const bytes = await response.arrayBuffer();
    signal.throwIfAborted();
    const { scene: model } = await new GLTFLoader().parseAsync(bytes, '');
    signal.throwIfAborted();
    const box = new T.Box3().setFromObject(model);
    const height = box.getSize(new T.Vector3()).y;
    box.getCenter(controls.target);
    const key = model.children[0].userData.key;
    const original = ['oldTownBridge', 'sitkovWater', 'powder', 'tynNorth', 'mikulasOldTown'].includes(key);
    const directions = {
      mikulas: [-1, .32, .44], svJakub: [-1, .27, .38], staronovaSynagogue: [.9, .4, .45],
      hradKatedrala: [-1, .41, .83], townHall: [.48, .16, 1],
      municipalHouse: [1, .34, .18], vysehradChurch: [-1, .3, .48],
      schwarzenberg: [-.42, .42, -1], leopoldGate: [1, .26, .12], taborGate: [1, .25, -.18],
      brickGate: [1, .32, .19], salvator: [-1, .29, .41], svIgnac: [-1, .28, -.4],
      pannaMarieSnezna: [-1, .3, .48], brevnovMargaret: [-1, .33, .54],
      maiselSynagogue: [-1, .28, .34], stUrsula: [-.28, .29, -1],
      wallenstein: [-1, .53, .42],
      fantaStation: [.32, .33, -1],
      cechBridge: [1, .52, .4], charlesBridge: [.85, .42, .95], legiiBridge: [1, .45, .8],
      palackehoBridge: [1, .46, .74], courtyardGate: [-.3, .32, -1],
      belfry: [1, .18, .4],
      tynNorth: [-1, 0.14, 0.32], mikulasOldTown: [0.42, 0.28, 1],
    };
    const direction = new T.Vector3(...(directions[key] ?? (original ? [1, 0.14, 0.48] : [0.46, 0.4, 1]))).normalize();
    let distance = height * (key === 'mikulasOldTown' ? 2.25 : 1.84);
    if (!original) {
      // Odstup podle projekce vrcholů na plátno 6:7, i pro široké paláce.
      const right = new T.Vector3().crossVectors(camera.up, direction).normalize();
      const up = new T.Vector3().crossVectors(direction, right);
      const point = new T.Vector3(), slope = Math.tan(camera.fov * Math.PI / 360) * 0.89;
      distance = 0;
      model.traverse(o => {
        if (!o.isMesh) return;
        const pos = o.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          point.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).sub(controls.target);
          const radius = Math.max(Math.abs(point.dot(right)) * 7 / 6, Math.abs(point.dot(up)));
          distance = Math.max(distance, point.dot(direction) + radius / slope);
        }
      });
    }
    const bridge = !original && key.endsWith("Bridge");
    camera.position.copy(controls.target).addScaledVector(direction, distance * (bridge ? .16 : key === "czernin" ? .96 : key === "fantaStation" ? .79 : 1));
    controls.minDistance = height * 0.3;
    controls.maxDistance = Math.max(height * 4, distance * 2);
    controls.update();
    controls.saveState();
    const sun = new T.DirectionalLight(0xffefd6, 3.2);
    sun.position.set(key === 'tynNorth' ? -6 : 6, 9, key === 'mikulasOldTown' ? 5 : -4);
    if (!original) sun.position.copy(direction).add(new T.Vector3(0.35, 0.65, -0.15));
    scene.add(model, sun, new T.HemisphereLight(0xfffaff, 0xc3b4a1, 1.9));
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', host.dataset.label);
    canvas.addEventListener('keydown', e => {
      const offset = camera.position.clone().sub(controls.target);
      const s = new T.Spherical().setFromVector3(offset);
      switch (e.key) {
        case 'ArrowLeft': s.theta -= 0.15; break;
        case 'ArrowRight': s.theta += 0.15; break;
        case 'ArrowUp': s.phi -= 0.1; break;
        case 'ArrowDown': s.phi += 0.1; break;
        case '+': case '=': s.radius /= 1.15; break;
        case '-': s.radius *= 1.15; break;
        case 'Home': controls.reset(); e.preventDefault(); return;
        default: return;
      }
      e.preventDefault();
      camera.position.setFromSpherical(s.makeSafe()).add(controls.target);
      controls.update();
    });
    controls.addEventListener('change', draw);
    host.append(canvas);
    resize.observe(host);
    canvas.focus({ preventScroll: true });
    draw();
  } catch (error) {
    signal.removeEventListener('abort', close);
    if (!signal.aborted) close();
    throw error;
  }
}

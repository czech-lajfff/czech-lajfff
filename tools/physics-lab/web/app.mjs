// Ukázka: stejná scéna ve více enginech vedle sebe. window.lab slouží snímkům, videu a měření v prohlížeči.
import * as THREE from 'three';
import { CAR, DT, SURF, V, VAN } from '../src/spec.mjs';
import { SCENARIOS } from '../src/scenarios.mjs';
import { VARIANTS } from '../src/variants.mjs';
import { bench, repeat } from '../src/bench.mjs';

const DEMOS = {
  brzdeni: { t: 'Brzdění ze 100 km/h, suchý asfalt', id: 'brzdeni', p: {}, cam: [6, 4, 8] },
  brzdeniSnih: { t: 'Brzdění z 50 km/h, sníh, zimní pneumatiky', id: 'brzdeni', p: { surf: SURF.snih, kmh: 50 }, cam: [9, 4, -9] },
  smyk: { t: 'Smyk ruční brzdou na mokru, 55 km/h', id: 'smyk', p: {}, cam: [8, 8, -7] },
  obrubnik: { t: 'Obrubník 12 cm, 20 km/h', id: 'obrubnik', p: {}, cam: [6.5, 1.4, 1] },
  sloupek: { t: 'Náraz do sloupku, 50 km/h', id: 'sloupek', p: {}, cam: [6, 4.5, -4] },
  dveAuta: { t: 'Náraz z boku, 50 km/h', id: 'dveAuta', p: { side: true }, cam: [8, 6, -7] },
  prevraceni: { t: 'Převrácení dodávky o zarážku, bokem 9 m/s', id: 'prevraceni', p: { spec: VAN, v: 9 }, cam: [5, 3.5, -11] },
  kolo: { t: 'Kolo v zatáčce, 6 m/s', id: 'kolo', p: {}, cam: [-3, 2, -5] },
  chodec: { t: 'Sražená postava, 40 km/h', id: 'chodec', p: {}, cam: [9, 5, 4], doll: true },
  predmety: { t: '200 volných předmětů', id: 'predmety', p: { n: 200 }, cam: [8, 8, -9], fixed: [0, 0.5, 0] },
};
// popisky výsledků; klíč bez popisku se v ukázce nezobrazuje
const L = {
  draha_m: ['Brzdná dráha', 'm'], zpomaleni_g: ['Zpomalení', 'g'], otoceni_st: ['Otočení', '°'], prejel: ['Přejelo', ''], svisle_g: ['Svislý ráz', 'g'], pronik_cm: ['Průnik', 'cm'], proletel: ['Proletělo', ''],
  auto1_kmh: ['Narážející po nárazu', 'km/h'], auto2_kmh: ['Zasažené po nárazu', 'km/h'], prevratilo: ['Převrátilo se', ''], naklon_max_st: ['Největší náklon', '°'], naklon_st: ['Náklon', '°'], teorie_st: ['Náklon podle výpočtu', '°'],
  odhozeni_m: ['Odhození', 'm'], spi: ['V klidu', 'ks'], propadlo: ['Propadlo', 'ks'],
};
const $ = (s) => document.querySelector(s), canvas = $('canvas');
let r = null; // bez WebGL (Firefox v kontejneru) jde stránka použít aspoň k měření
try { r = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true }); r.shadowMap.enabled = true; r.setPixelRatio(Math.min(2, devicePixelRatio)); } catch (e) { console.warn('Bez WebGL: ' + e.message); }
const TAGC = { zem: 0xb9bfc3, chodnik: 0xd6cfc2, sloupek: 0xc0392b, zarazka: 0xc0392b, ohrada: 0x8d99a3 };
const mat = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.75 });
const geo = ({ shape, half: h, verts, idx }) => {
  if (shape === 'box') return new THREE.BoxGeometry(h[0] * 2, h[1] * 2, h[2] * 2);
  if (shape === 'ball') return new THREE.SphereGeometry(h[0], 20, 12);
  if (shape === 'cylinder') return new THREE.CylinderGeometry(h[1], h[1], h[0] * 2, 20);
  if (shape === 'capsule') return new THREE.CapsuleGeometry(h[1], h[0] * 2, 6, 12);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(verts, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeVertexNormals(); return g;
};

class Pane {
  constructor(id, E, demo) {
    this.id = id; this.v = VARIANTS[id]; this.demo = demo; this.sim = E.create(this.v.opt); this.sc = SCENARIOS[demo.id];
    this.s = this.sc.setup(this.sim, demo.p); this.t = 0; this.done = false;
    const sc = this.scene = new THREE.Scene(); sc.background = new THREE.Color(0xdfe7ec);
    sc.add(new THREE.HemisphereLight(0xffffff, 0x8c8f88, 1.6)); const sun = this.sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, far: 60 }); sc.add(sun, sun.target);
    const grid = new THREE.GridHelper(600, 120, 0x6d7880, 0x8b959c); grid.position.y = 0.004; sc.add(grid);
    for (const o of [...this.sim.statics, ...(this.sim.vis ?? [])]) { const m = new THREE.Mesh(geo(o), mat(TAGC[o.tag] ?? 0xb9bfc3)); if (o.pos) { m.position.set(...o.pos); m.quaternion.set(...o.quat); } m.receiveShadow = true; m.castShadow = o.tag !== 'zem'; if (o.tag === 'ohrada') { m.material.transparent = true; m.material.opacity = 0.35; m.castShadow = false; } sc.add(m); }
    const pal = [0xc98b4a, 0x4f7ea8, 0xc9543f, 0x7a9b57]; let k = 0;
    this.items = this.sim.bodies.map(({ body, shape, half, offset, tag }) => {
      const g = new THREE.Group(), bike = tag === 'auto' && half[0] < 0.4;
      if (tag === 'auto' && !bike) {
        const van = half[1] > 0.7, low = van ? half[1] : half[1] * 0.55, a = new THREE.Mesh(new THREE.BoxGeometry(half[0] * 1.84, low * 2 - 0.1, half[2] * 2), mat(new THREE.Color(this.v.color))); a.position.set(offset[0], offset[1] - half[1] + low + 0.05, offset[2]); g.add(a);
        if (!van) { const c = new THREE.Mesh(new THREE.BoxGeometry(half[0] * 1.7, (half[1] - low) * 2, half[2] * 1.15), mat(0x2b3a44)); c.position.set(0, offset[1] + low, -0.25); g.add(c); }
        else { const c = new THREE.Mesh(new THREE.BoxGeometry(half[0] * 1.9, 0.6, 0.05), mat(0x2b3a44)); c.position.set(0, offset[1] + 0.45, half[2]); g.add(c); }
      } else if (bike) {
        const a = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.5, 6, 12), mat(new THREE.Color(this.v.color))); a.position.y = 0.25; a.rotation.x = 0.35; const h = new THREE.Mesh(new THREE.SphereGeometry(0.12), mat(0xd9b38c)); h.position.set(0, 0.72, 0.2); const f = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 1), mat(0x333333)); f.position.y = -0.45; g.add(a, h, f);
      } else { const m = new THREE.Mesh(geo({ shape, half }), mat(tag === 'postava' ? 0x5b4a8a : pal[k++ % 4])); if (offset) m.position.set(...offset); g.add(m); }
      g.traverse((m) => { if (m.isMesh) m.castShadow = m.receiveShadow = true; }); sc.add(g); return { g, body };
    });
    this.wheels = this.sim.vehicles.flatMap((v) => v.poses().map((_, i) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(v.s.wheelR, v.s.wheelR, v.s.wheelW, 24).rotateZ(Math.PI / 2), mat(0x1d2023)); m.castShadow = true; sc.add(m); return { m, v, i }; }));
    // stopy kol a dráha postavy, ať je na první pohled vidět, kudy se jelo
    this.trail = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.2, 0.2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x4a5258 }), 4000); this.trail.count = 0; this.trail.frustumCulled = false; sc.add(this.trail);
    this.cam = new THREE.PerspectiveCamera(42, 1, 0.1, 500);
    const el = this.el = document.createElement('div'); el.className = 'tag'; el.style.borderColor = this.v.color; el.innerHTML = `<b></b><small></small>`; el.firstChild.textContent = this.v.name; $('#view').append(el); this.sync();
  }
  step() {
    if (this.done) return;
    this.t += DT; this.sc.tick(this.s, this.t); this.sim.step();
    if (r) for (const { v, i } of this.wheels) if (v.wheels?.[i]?.contact !== false && this.trail.count < 4000 && V.len(v.body.lin()) > 0.5) { const p = v.poses()[i].pos; this.trail.setMatrixAt(this.trail.count++, new THREE.Matrix4().makeTranslation(p[0], p[1] - v.s.wheelR + 0.012, p[2])); this.trail.instanceMatrix.needsUpdate = true; }
    if (this.sc.after(this.s, this.t) || this.t >= this.sc.T) { this.done = true; }
  }
  sync() {
    for (const { g, body } of this.items) { g.position.set(...body.pos()); g.quaternion.set(...body.quat()); }
    const P = new Map(); for (const { m, v, i } of this.wheels) { let p = P.get(v); if (!p) P.set(v, p = v.poses()); m.position.set(...p[i].pos); m.quaternion.set(...p[i].quat); }
    const f = this.demo.fixed ?? (this.demo.doll ? this.s.doll.parts[0] : this.sim.bodies[0].body).pos(), c = this.demo.cam;
    this.cam.position.set(f[0] + c[0], Math.max(1, f[1] + c[1]), f[2] + c[2]); this.cam.lookAt(f[0], 0.7, f[2]);
    this.sun.position.set(f[0] + 9, 22, f[2] - 6); this.sun.target.position.set(...f); this.sun.target.updateMatrixWorld();
    const v = this.sim.vehicles[0], res = this.done ? '\n' + Object.entries(this.sc.result(this.s)).filter(([a]) => L[a]).map(([a, b]) => `${L[a][0]}: ${typeof b === 'boolean' ? (b ? 'ano' : 'ne') : String(b).replace('.', ',') + (L[a][1] === '°' ? '' : ' ') + L[a][1]}`).join('\n') : '';
    this.el.lastChild.textContent = `${this.t.toFixed(1).replace('.', ',')} s${v ? ` · ${(V.len(v.body.lin()) * 3.6).toFixed(0)} km/h` : ''}${res}`;
  }
  free() { this.el.remove(); this.sim.free(); this.scene.traverse((m) => { m.geometry?.dispose(); m.material?.dispose?.(); }); }
}

let panes = [], auto = true, last = 0, acc = 0, on = new Set(['rapier-vestaveny', 'rapier-vlastni', 'jolt']), cur = new URLSearchParams(location.search).get('scena') ?? 'smyk';
async function start(name = cur) {
  cur = name; const list = Object.keys(VARIANTS).filter((k) => on.has(k)), E = await Promise.all(list.map((k) => VARIANTS[k].load()));
  panes.forEach((p) => p.free()); panes = list.map((k, i) => new Pane(k, E[i], DEMOS[name])); acc = 0; $('#scene').value = name; draw();
}
function draw() {
  const w = canvas.clientWidth, h = canvas.clientHeight, n = panes.length; if (!n || !r) return;
  if (canvas.width !== Math.round(w * r.getPixelRatio()) || canvas.height !== Math.round(h * r.getPixelRatio())) r.setSize(w, h, false);
  r.setScissorTest(true);
  panes.forEach((p, i) => { p.sync(); const x = Math.round(i * w / n), pw = Math.round(w / n) - 2; p.el.style.left = x + 10 + 'px'; p.cam.aspect = pw / h; p.cam.updateProjectionMatrix(); r.setViewport(x, 0, pw, h); r.setScissor(x, 0, pw, h); r.render(p.scene, p.cam); });
}
function loop(now) {
  requestAnimationFrame(loop); if (!auto) return;
  acc += Math.min(0.1, (now - last) / 1000) * ($('#slow').checked ? 0.25 : 1); last = now;
  while (acc >= DT) { panes.forEach((p) => p.step()); acc -= DT; } draw();
}
for (const [k, d] of Object.entries(DEMOS)) $('#scene').add(new Option(d.t, k));
for (const [k, v] of Object.entries(VARIANTS)) { const l = document.createElement('label'); l.innerHTML = `<input type="checkbox" checked> `; l.append(v.name + ' '); l.firstChild.onchange = (e) => { if (e.target.checked) on.add(k); else on.delete(k); start(); }; $('#vars').append(l); }
$('#scene').onchange = (e) => start(e.target.value); $('#again').onclick = () => start();
window.lab = {
  demos: Object.fromEntries(Object.entries(DEMOS).map(([k, d]) => [k, d.t])), bench, repeat,
  manual: async (name) => { auto = false; await start(name); }, frame: (steps) => { for (let i = 0; i < steps; i++) panes.forEach((p) => p.step()); draw(); return panes.every((p) => p.done); },
};
void CAR; await start(); requestAnimationFrame(loop); window.lab.ready = true;
// ?mereni=název: změří bez Playwrightu, tedy v libovolném prohlížeči, a výsledek uloží místní server; &jen=ulice,auto1 vybere zátěže
const query = new URLSearchParams(location.search), save = query.get('mereni');
if (save) { auto = false; const zateze = await bench({ rounds: 5, only: query.get('jen')?.split(',') }); await fetch('vysledek?' + save, { method: 'POST', body: JSON.stringify({ prohlizec: navigator.userAgent, zateze }, null, 1) }); document.title = 'Změřeno'; }

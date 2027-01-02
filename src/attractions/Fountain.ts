// Křižíkova fontána na Výstavišti: bazén, trysky jako jeden částicový shader (balistické dráhy počítá GPU),
// barevné světlo a syntetická hudba. Pravidelná show se od roku 2026 nekoná (calendar.ts), hráč si fontánu
// může večer pronajmout na soukromou show jako pořadatelé akcí.
import * as THREE from 'three';
import type { Attractions } from './Attractions';
import { LazySite, at, part, mergeParts, vcMaterial, makeCrowd, type Crowd } from './common';
import { STATE } from '../people/rig';
import { FOUNTAIN_RENT, fountainRentable, fountainRegularShow } from './calendar';
import { formatKc, mulberry32 } from '../core/util';
import { Synth } from './music';
import { t } from '../i18n';

/** střed bazénu za Průmyslovým palácem: uvnitř oblouku pavilonů 8B–8E mezi palácem a divadlem Spirála (OSM) */
const C = at(50.10739, 14.42954);
/** osa bazénu rovnoběžná s palácem */
const ROT = -0.27;
const BASIN = { l: 44, w: 20 };
const PER_JET = 90;

interface Jet { x: number; z: number; dx: number; dz: number; group: number }

export class Fountain {
  private site: LazySite;
  private uniforms = {
    uTime: { value: 0 },
    uH: { value: new Float32Array(64) },
    uColor: { value: [new THREE.Color('#4fc3f7'), new THREE.Color('#ffffff'), new THREE.Color('#ff5fa2')] },
    uScale: { value: 400 },
  };
  private jets: Jet[] = [];
  private water: THREE.MeshStandardMaterial | null = null;
  /** běžící show: čas od začátku (s) a délka */
  show: { t: number; len: number } | null = null;
  private synth: Synth | null = null;
  /** diváci na tribuně (jen během show) */
  private crowd: Crowd | null = null;

  constructor(private a: Attractions) {
    this.site = new LazySite(C.x, C.z, a.ctx.scene, () => this.build(), 900, 1100, () => { this.water = null; this.crowd = null; this.stopShow(); });
    this.layoutJets();
  }

  get built(): boolean { return !!this.site.obj; }
  get center(): { x: number; z: number } { return C; }
  get running(): boolean { return !!this.show; }

  private layoutJets(): void {
    const c = Math.cos(ROT), s = Math.sin(ROT);
    const local = (u: number, v: number): [number, number] => [C.x + u * c - v * s, C.z + u * s + v * c];
    // střední řada velkých trysek (skupina 0), dvě boční řady (1), oblouky po obvodu šikmo dovnitř (2)
    for (let i = 0; i < 9; i++) { const [x, z] = local(-16 + i * 4, 0); this.jets.push({ x, z, dx: 0, dz: 0, group: 0 }); }
    for (const v of [-5, 5]) for (let i = 0; i < 15; i++) { const [x, z] = local(-18.2 + i * 2.6, v); this.jets.push({ x, z, dx: 0, dz: 0, group: 1 }); }
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2, u = Math.cos(a) * (BASIN.l / 2 - 2), v = Math.sin(a) * (BASIN.w / 2 - 1.5);
      const [x, z] = local(u, v), [cx, cz] = local(u * 0.6, v * 0.4);
      const l = Math.hypot(cx - x, cz - z) || 1;
      this.jets.push({ x, z, dx: ((cx - x) / l) * 0.45, dz: ((cz - z) / l) * 0.45, group: 2 });
    }
  }

  private build(): THREE.Object3D {
    const { collision } = this.a.ctx;
    const g = new THREE.Group();
    g.name = 'krizik-fountain';
    const y = collision.groundAt(C.x, C.z).y;
    // bazén: kamenný lem (stadion) a hladina
    const shape = new THREE.Shape();
    const L = BASIN.l / 2 - BASIN.w / 2, R = BASIN.w / 2;
    shape.absarc(L, 0, R, -Math.PI / 2, Math.PI / 2, false);
    shape.absarc(-L, 0, R, Math.PI / 2, Math.PI * 1.5, false);
    const hole = new THREE.Path();
    hole.absarc(L, 0, R - 0.8, -Math.PI / 2, Math.PI / 2, false);
    hole.absarc(-L, 0, R - 0.8, Math.PI / 2, Math.PI * 1.5, false);
    shape.holes.push(hole);
    const rimGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.6, bevelEnabled: false, curveSegments: 10 });
    rimGeo.rotateX(-Math.PI / 2);
    const rim = new THREE.Mesh(rimGeo, new THREE.MeshStandardMaterial({ color: '#cfc6b4', roughness: 0.9 }));
    rim.rotation.y = -ROT;
    rim.position.set(C.x, y, C.z);
    rim.receiveShadow = true;
    g.add(rim);
    const waterShape = new THREE.Shape();
    waterShape.absarc(L, 0, R - 0.8, -Math.PI / 2, Math.PI / 2, false);
    waterShape.absarc(-L, 0, R - 0.8, Math.PI / 2, Math.PI * 1.5, false);
    const wGeo = new THREE.ShapeGeometry(waterShape, 10);
    wGeo.rotateX(-Math.PI / 2);
    this.water = new THREE.MeshStandardMaterial({ color: '#2d5f7a', roughness: 0.08, metalness: 0.3, emissive: '#000000' });
    const water = new THREE.Mesh(wGeo, this.water);
    water.rotation.y = -ROT;
    water.position.set(C.x, y + 0.4, C.z);
    g.add(water);
    // hlediště (amfiteátr) na severozápadní straně
    const seats: THREE.BufferGeometry[] = [];
    const c = Math.cos(ROT), s = Math.sin(ROT);
    for (let r = 0; r < 6; r++) {
      const v = -(BASIN.w / 2 + 6 + r * 1.4);
      for (let i = -5; i <= 5; i++) {
        const u = i * 4.2;
        seats.push(part(new THREE.BoxGeometry(4, 0.35, 1.0), { color: r % 2 ? '#8b8f94' : '#9da1a6', pos: [C.x + u * c - v * s, y + 0.18 + r * 0.3, C.z + u * s + v * c], rot: [0, -ROT, 0] }));
      }
    }
    // řídicí budka
    const [bx, bz] = [C.x + (BASIN.l / 2 + 5) * c, C.z + (BASIN.l / 2 + 5) * s];
    seats.push(part(new THREE.BoxGeometry(3, 2.6, 3), { color: '#d9d0bd', pos: [bx, y + 1.3, bz], rot: [0, -ROT, 0] }));
    const sm = new THREE.Mesh(mergeParts(seats), vcMaterial(0.9));
    sm.receiveShadow = sm.castShadow = true;
    g.add(sm);
    // diváci na tribuně: sedí čelem k bazénu, pánev u přední hrany sedadla (stehna přes hranu, holeně visí)
    const spots: number[][] = [], rnd = mulberry32(1891 * 7);
    const face = Math.atan2(-s, c);
    for (let r = 0; r < 6; r++) {
      const v = -(BASIN.w / 2 + 6 + r * 1.4) + 0.26, top = y + 0.355 + r * 0.3;
      for (let i = -5; i <= 5; i++) for (const du of [-1.3, 0, 1.3]) {
        if (rnd() > 0.55) continue;
        const u = i * 4.2 + du + (rnd() - 0.5) * 0.3;
        spots.push([C.x + u * c - v * s, top, C.z + u * s + v * c, face + (rnd() - 0.5) * 0.3, STATE.SIT]);
      }
    }
    this.crowd = makeCrowd(spots, rnd, this.a.crowdOpts({ looks: 24 }));
    this.crowd.setActive(!!this.show);
    g.add(this.crowd);
    g.add(this.buildJets(y));
    return g;
  }

  /** stanoviště pronájmu (u řídicí budky) */
  get booth(): { x: number; z: number } {
    const c = Math.cos(ROT), s = Math.sin(ROT);
    return { x: C.x + (BASIN.l / 2 + 3) * c, z: C.z + (BASIN.l / 2 + 3) * s };
  }

  private atBooth(): boolean {
    const { canTravel, player } = this.a.ctx, b = this.booth;
    return canTravel && player.mode === 'foot' && Math.hypot(player.pos.x - b.x, player.pos.z - b.z) < 4;
  }

  private buildJets(y: number): THREE.Points {
    const n = this.jets.length * PER_JET;
    const nozzle = new Float32Array(n * 3), dir = new Float32Array(n * 3), meta = new Float32Array(n * 3);
    const rnd = mulberry32(1891);
    let k = 0;
    this.jets.forEach((j, ji) => {
      for (let i = 0; i < PER_JET; i++, k++) {
        nozzle.set([j.x, y + 0.45, j.z], k * 3);
        dir.set([j.dx + (rnd() - 0.5) * 0.04, 1, j.dz + (rnd() - 0.5) * 0.04], k * 3);
        meta.set([ji, i / PER_JET, j.group], k * 3);
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(nozzle, 3));
    geo.setAttribute('aDir', new THREE.BufferAttribute(dir, 3));
    geo.setAttribute('aMeta', new THREE.BufferAttribute(meta, 3));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(C.x, y + 10, C.z), 40);
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `
        attribute vec3 aDir; attribute vec3 aMeta;
        uniform float uTime; uniform float uH[64]; uniform vec3 uColor[3]; uniform float uScale;
        varying vec3 vColor; varying float vA;
        void main() {
          float h = uH[int(aMeta.x)];
          float g = 9.81;
          float v0 = sqrt(2.0 * g * max(h, 0.01));
          float T = 2.0 * v0 / g;
          float t = fract(aMeta.y + uTime / max(T, 0.3)) * T;
          float sp = fract(sin(aMeta.y * 91.7 + aMeta.x * 13.1) * 4375.5) - 0.5;
          vec3 p = position + vec3(aDir.x * v0 * t + sp * 0.12 * t * v0 * 0.2, v0 * t - 0.5 * g * t * t, aDir.z * v0 * t - sp * 0.1 * t * v0 * 0.2);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float on = step(0.4, h);
          gl_PointSize = on * uScale * (0.7 + 0.2 * aMeta.z) / max(1.0, -mv.z);
          int gi = int(aMeta.z);
          vColor = gi == 0 ? uColor[0] : gi == 1 ? uColor[1] : uColor[2];
          vA = on * (0.55 + 0.45 * (1.0 - t / max(T, 0.01)));
        }`,
      fragmentShader: `
        varying vec3 vColor; varying float vA;
        void main() { vec2 d = gl_PointCoord - 0.5; float r = dot(d, d); if (r > 0.25) discard; gl_FragColor = vec4(vColor * (1.0 - r * 3.0), vA * 0.8);
          #include <display_color>
        }`,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = true;
    return pts;
  }

  /** pronájem fontány na soukromou show (večer) */
  rent(): void {
    const a = this.a;
    if (this.show) { a.ctx.hud.notify(t('fountain.running'), 'info'); return; }
    if (!fountainRentable(a.hour, a.night > 0.5)) {
      a.ctx.hud.dialog(t('fountain.title'), t('fountain.info', { ended: fountainRegularShow(a.day) ? '' : t('fountain.ended') }), []);
      return;
    }
    a.ctx.hud.dialog(t('fountain.rentTitle'), t('fountain.rentInfo', { price: formatKc(FOUNTAIN_RENT) }), [
      { label: t('fountain.rentStart', { price: formatKc(FOUNTAIN_RENT) }), action: () => {
        // Dialog mohl zůstat otevřený přes konec večera, začátek jiné show nebo přesun.
        if (this.show) { a.ctx.hud.notify(t('fountain.running'), 'info'); return; }
        if (!fountainRentable(a.hour, a.night > 0.5) || !this.atBooth()) return;
        if (!a.ctx.economy.spend(FOUNTAIN_RENT, t('fountain.rentLog'))) { a.ctx.hud.notify(t('attr.noMoney'), 'bad'); return; }
        a.ctx.audio.coin();
        this.startShow();
      } },
    ]);
  }

  startShow(): void {
    const ac = this.a.ctx.audio.context;
    let len = 90;
    this.stopShow();
    if (ac && !this.a.ctx.audio.muted) { this.synth = new Synth(ac); len = this.synth.vltava(3) + 2; }
    this.show = { t: 0, len };
    this.a.ctx.hud.notify(t('fountain.starts'), 'good', 6000);
  }

  stopShow(): void {
    this.synth?.stop();
    this.synth = null;
    this.show = null;
    this.uniforms.uH.value.fill(0);
  }

  update(dt: number): void {
    const a = this.a, p = a.ctx.player.pos;
    this.site.update(p.x, p.z, a.ready);
    if (!this.built) return;
    this.crowd?.setActive(!!this.show);
    a.tickCrowd(this.crowd, dt);
    this.uniforms.uTime.value += dt;
    this.uniforms.uScale.value = window.innerHeight * 0.6;
    if (this.show) this.choreograph(dt);
    if (this.atBooth()) {
      const b = this.booth;
      a.ctx.offerInteraction({ key: 'KeyE', label: this.show ? t('fountain.labelRunning') : t('fountain.labelRent', { price: formatKc(FOUNTAIN_RENT) }), dist: Math.hypot(p.x - b.x, p.z - b.z), action: () => this.rent() });
    }
    if (this.synth) {
      const d = Math.hypot(p.x - C.x, p.z - C.z);
      this.synth.setVolume(a.ctx.audio.muted ? 0 : a.ctx.audio.volumes.effects * Math.max(0, 1 - d / 400) * 0.9);
    }
  }

  /** uvnitř budovy se update() nevolá, hudba by hrála dál naposledy nastavenou hlasitostí */
  muffle(): void { this.synth?.setVolume(0); }

  /** choreografie: vlny, pulzy a crescendo podle času show, barvy po oddílech */
  private choreograph(dt: number): void {
    const sh = this.show!;
    sh.t += dt;
    const time = sh.t, f = time / sh.len, H = this.uniforms.uH.value;
    const section = Math.floor(time / 12) % 4;
    this.jets.forEach((j, i) => {
      let h = 0;
      const k = i % 24;
      if (j.group === 0) h = section === 3 ? 6 + 16 * Math.abs(Math.sin(time * 1.4 + k * 0.5)) : 4 + 10 * (0.5 + 0.5 * Math.sin(time * 2 + k * 0.7));
      else if (j.group === 1) h = section % 2 ? 2 + 6 * (0.5 + 0.5 * Math.sin(time * 3 - k * 0.45)) : (Math.floor(time * 2) + k) % 2 ? 6 : 1;
      else h = section >= 2 ? 3 + 2.5 * (0.5 + 0.5 * Math.sin(time * 2.5 + k)) : 0;
      const env = Math.min(1, time / 3, (sh.len - time) / 3);
      H[i] = Math.max(0, h * (0.6 + 0.4 * Math.min(1, f * 2)) * env);
    });
    const hues = [[0.55, 0.0, 0.92], [0.33, 0.12, 0.6], [0.0, 0.08, 0.75], [0.62, 0.15, 0.85]][section];
    this.uniforms.uColor.value.forEach((c, i) => c.setHSL((hues[i] + time * 0.01) % 1, 0.85, 0.6));
    if (this.water) this.water.emissive.copy(this.uniforms.uColor.value[0]).multiplyScalar(0.25);
    if (time >= sh.len) { this.stopShow(); this.a.ctx.hud.notify(t('fountain.ended2'), 'info'); if (this.water) this.water.emissive.set('#000'); }
  }
}

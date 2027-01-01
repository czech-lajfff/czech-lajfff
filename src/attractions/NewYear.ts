// Silvestr: davy na mostech a na Staroměstském náměstí, odpočet o půlnoci a zvony. Od půlnoci asi deset minut velký
// ohňostroj z Letné a menší po Praze: ve skutečnosti ho město nepořádá a OZV č. 12/2026 zakazuje pyrotechniku v centru,
// v simulaci je na přání vlastníka. Soukromé ohňostroje na obzoru v Praze 4 (část bez celoročního zákazu, výjimka 31. 12. 17:00 – 1. 1. 2:00, mimo 50 m od Vltavy).
// Zákaz míří na výrobky kategorie F2 a vyšší, prskavky (F1) lidé v davu mají.
import * as THREE from 'three';
import type { Attractions } from './Attractions';
import { LazySite, at, makeCrowd, disposeObject, type Crowd } from './common';
import { newYearPhase, privateFireworksAllowed } from './calendar';
import { mulberry32 } from '../core/util';
import { inHusMonument } from '../world/landmarkRules';
import { inFootprint, temporaryFootprints } from '../world/temporarySites';
import { boom } from './music';
import { Fireworks } from './Fireworks';
import { ShowRunner, fireworksAllowed, VOICES, type Bang } from './fireworkRunner';
import { SHOW_SECONDS, showTime, type Shell } from './fireworkShow';
import { buildCityShow } from './cityFireworkShow';
import { toLocal } from '../geo/proj';
import { Occupancy, company, midnightCheer, placeCompany, shouldPrepareCheer } from './newYearCrowd';
import type { CrowdSpot } from '../people/crowdLayout';
import { t } from '../i18n';

const SQUARE = at(50.08752, 14.42112);
const BRIDGES = ['Karlův most', 'Mánesův most', 'most Legií'];
/** oblast soukromých ohňostrojů: Nusle, Pankrác, Michle (Praha 4), lokální metry */
const FW = { x0: 700, x1: 2000, z0: 2500, z1: 3500 };
const BURSTS = 32, PER = 90;
/** diváci celkem (mosty + Staroměstské náměstí, strop „Silvestr“ v docs/PLAN-F5.md) */
const CROWD_SIZE = 2400;
/** poloměr davu na náměstí (elipsa r × 0,75 r, jako rozmístění v buildCrowds) */
const CROWD_R = 64;
/** řeka pod Letnou: podle její hladiny se počítá výška výbuchů a odrazy */
const SHOW_RIVER = toLocal(50.0926, 14.4132);

export class NewYear {
  private crowds: LazySite;
  private fw: THREE.Points | null = null;
  private fwU = { uTime: { value: 0 }, uMin: { value: 3 } };
  private next = 0;
  private readonly privateBangs: { stop(): void; until: number }[] = [];
  private slot = 0;
  private lastMin = -1;
  private rnd = mulberry32(2027);
  /** počet odpálených ohňostrojů (testy) */
  bursts = 0;
  /** napojení na grafiku: podíl jisker, kouř, odraz a záblesk do okolního světla (nastaví Game) */
  fx: { density(): number; smoke(): boolean; reflect(): boolean; cityDetail(): boolean; flash(v: number): void } = { density: () => 1, smoke: () => false, reflect: () => true, cityDetail: () => false, flash: () => {} };
  private readonly runner = new ShowRunner({
    create: (shells, city, extra) => this.createShow(shells, city, extra),
    city: buildCityShow,
    cityExtra: (seed) => buildCityShow(seed, true),
    cityDetail: () => this.fx.cityDetail(),
    distance: (shell) => this.distance(shell),
    bang: (shell) => this.bang(shell),
    density: () => this.fx.density(), smoke: () => this.fx.smoke(), reflect: () => this.fx.reflect(), flash: (v) => this.fx.flash(v),
  });

  constructor(private a: Attractions) {
    this.crowds = new LazySite(SQUARE.x, SQUARE.z, a.ctx.scene, () => this.buildCrowds(), 1400, 1700);
    this.runner.enabled = fireworksAllowed(typeof location === 'undefined' ? '' : location.search);
  }

  /** ohňostroj z Letné; postavený jen 31. 12. a 1. 1. do konce představení */
  get show(): Fireworks | null { return this.runner.effect as Fireworks | null; }
  /** volá se každý snímek i v interiéru (fireworkRunner.ts) */
  tickShow(outdoors: boolean): void { this.runner.tick(this.a.ctx.time.today, this.a.ctx.time.seconds, outdoors); }
  /** při načítání: uprostřed představení vznikne efekt už teď, aby se jeho programy nepřekládaly až po Spustit */
  prepareShow(): void { this.runner.prepare(this.a.ctx.time.today, this.a.ctx.time.seconds); }

  private createShow(shells: readonly Shell[], city: readonly Shell[], extra: readonly Shell[]): Fireworks {
    const { terrain, scene, camera } = this.a.ctx;
    // krátce před půlnocí je ve scéně s prázdným rozsahem, programy se přeloží před prvním výbuchem
    const show = new Fireworks(shells, (x, z) => terrain.heightAt(x, z), terrain.waterLevelAt(SHOW_RIVER[0], SHOW_RIVER[1]));
    show.city = new Fireworks(city, (x, z) => terrain.heightAt(x, z), 0, camera.position);
    show.city.group.name = 'newyear-city';
    show.cityExtra = new Fireworks(extra, (x, z) => terrain.heightAt(x, z), 0, camera.position);
    show.city.group.add(show.cityExtra.group);
    show.group.add(show.city.group);
    scene.add(show.group);
    this.compileInBackground(show.group);
    return show;
  }

  /** dokud se programy překládají, efekt se nekreslí; jinak by je první snímek překládal synchronně */
  private compileInBackground(group: THREE.Group): void {
    const { renderer, scene, camera } = this.a.ctx;
    // Ultra (ta s kouřem) kreslí scénu do HDR cíle: program má jiný klíč než při kreslení rovnou na plátno
    const prev = renderer.getRenderTarget(), target = this.fx.smoke() ? new THREE.WebGLRenderTarget(1, 1) : null;
    let ready: Promise<unknown>;
    renderer.setRenderTarget(target);
    try {
      ready = renderer.compileAsync(group, camera, scene);
    } finally {
      renderer.setRenderTarget(prev);
    }
    group.visible = false;
    void ready.catch(() => {}).finally(() => { group.visible = true; target?.dispose(); });
  }

  private distance(s: Shell): number {
    const cam = this.a.ctx.camera.position;
    return Math.hypot(s.at[0] - cam.x, s.at[2] - cam.z);
  }

  private bang(s: Shell): Bang | null {
    const audio = this.a.ctx.audio, ac = audio.context;
    if (!ac || audio.muted) return null;
    const d = this.distance(s), delay = Math.min(6, d / 343);
    const stop = boom(ac, Math.min(0.35, 250 / Math.max(1, d)) * audio.volumes.effects, delay);
    return stop && { stop, lasts: delay + 0.6 };
  }

  get phase(): ReturnType<typeof newYearPhase> { return newYearPhase(this.a.day, this.a.hour); }
  /** dav postavený a všechny varianty postav upečené (testy) */
  get crowdsBuilt(): boolean { return !!this.crowd?.ready; }
  /** bod leží v davu na Staroměstském náměstí (chodci se mu vyhnou) */
  occupies(x: number, z: number): boolean {
    if (!this.crowd) return false;
    const dx = (x - SQUARE.x) / CROWD_R, dz = (z - SQUARE.z) / (CROWD_R * 0.75);
    return dx * dx + dz * dz < 1;
  }
  /** dav, když je postavený */
  get crowd(): Crowd | null { return this.crowds.obj as Crowd | null; }

  private buildCrowds(): THREE.Object3D {
    const gy = (x: number, z: number) => this.a.ctx.collision.groundAt(x, z, 50).y;
    const spots: CrowdSpot[] = [];
    const rnd = mulberry32(3112);
    // most: skupinky po obou stranách, dívají se na řeku
    for (const b of this.a.deps.bridges.named.filter((x) => BRIDGES.includes(x.name))) {
      const p = b.pts, edge = b.name === 'Karlův most' ? 3.7 : 5.6;
      for (const side of [-1, 1]) {
        // zbytek mezery přechází přes lomy osy, aby se skupinky na krátkých úsecích nenahustily
        let next = rnd() * 2;
        for (let i = 0; i < p.length / 2 - 1; i++) {
          const ax = p[i * 2], az = p[i * 2 + 1], dx = p[i * 2 + 2] - ax, dz = p[i * 2 + 3] - az, len = Math.hypot(dx, dz);
          const nx = -dz / len * side, nz = dx / len * side, rise = b.heights[i + 1] - b.heights[i];
          let s = next;
          while (s < len) {
            const { members, reach } = company(rnd), at = Math.min(len, s + reach) / len;
            // skupinka se celá vejde mezi zábradlí a střed mostu
            const off = edge - reach - rnd() * 0.5;
            spots.push(...placeCompany(members, ax + dx * at + nx * off, az + dz * at + nz * off, Math.atan2(nx, nz), (x, z) => b.heights[i] + rise * Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (len * len)))));
            s += 2 * reach + 0.5 + rnd() * 1.4;
          }
          next = s - len;
        }
      }
    }
    // Staroměstské náměstí (mimo střed se stromem): zbytek do CROWD_SIZE
    const huts = temporaryFootprints().filter((f) => f.kind === 'market');
    const square = Math.max(380, CROWD_SIZE - spots.length);
    const taken = new Occupancy(), full = spots.length + square;
    for (let i = 0; i < square && spots.length < full; i++) {
      const ang = rnd() * Math.PI * 2, r = 12 + rnd() * (CROWD_R - 14);
      const group = placeCompany(company(rnd).members, SQUARE.x + Math.cos(ang) * r, SQUARE.z + Math.sin(ang) * r * 0.75, rnd() * 6.28, gy);
      // ne v Husově pomníku ani ve stáncích, na pódiu a v betlému vánočního trhu, ten stojí do 6. ledna
      if (group.some(([x, , z]) => inHusMonument(x, z, 0.6) || huts.some((f) => inFootprint(f, x, z)) || !taken.free(x, z))) continue;
      for (const g of group) taken.add(g[0], g[2]);
      spots.push(...group);
    }
    // o půlnoci krátce tleskají dvě třetiny těch, kdo mají volné ruce
    const crowd = makeCrowd(spots.slice(0, CROWD_SIZE), rnd, this.a.crowdOpts({ cheer: true, company: true }));
    if (shouldPrepareCheer(this.a.day, this.a.hour)) crowd.prepareCheer();
    return crowd;
  }

  private buildFireworks(): THREE.Points {
    const n = BURSTS * PER;
    const origin = new Float32Array(n * 3), dir = new Float32Array(n * 3), start = new Float32Array(n), color = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = this.rnd() * 2 - 1, th = this.rnd() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      dir.set([s * Math.cos(th), u, s * Math.sin(th)], i * 3);
      start[i] = -100;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(origin, 3));
    geo.setAttribute('aDir', new THREE.BufferAttribute(dir, 3));
    geo.setAttribute('aStart', new THREE.BufferAttribute(start, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(color, 3));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3((FW.x0 + FW.x1) / 2, 100, (FW.z0 + FW.z1) / 2), 1500);
    const mat = new THREE.ShaderMaterial({
      uniforms: this.fwU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `
        attribute vec3 aDir; attribute float aStart; attribute vec3 aColor;
        uniform float uTime; uniform float uMin;
        varying vec3 vC; varying float vA;
        void main() {
          float t = uTime - aStart;
          float on = step(0.0, t) * step(t, 2.6);
          vec3 p = position + aDir * 55.0 * (1.0 - exp(-1.8 * t)) + vec3(0.0, -2.2 * t * t, 0.0);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = on * max(uMin, 4000.0 / max(1.0, -mv.z));
          vC = aColor; vA = on * (1.0 - t / 2.6);
        }`,
      fragmentShader: `varying vec3 vC; varying float vA; void main() { vec2 d = gl_PointCoord - 0.5; float r = dot(d, d); if (r > 0.25) discard; gl_FragColor = vec4(vC * 1.6 * (1.0 - r * 2.5), vA);
        #include <display_color>
      }`,
    });
    const pts = new THREE.Points(geo, mat);
    pts.name = 'fireworks';
    return pts;
  }

  private spawnBurst(): void {
    const pts = this.fw!;
    const x = FW.x0 + this.rnd() * (FW.x1 - FW.x0), z = FW.z0 + this.rnd() * (FW.z1 - FW.z0);
    const y = this.a.ctx.collision.groundAt(x, z).y + 70 + this.rnd() * 80;
    const c = new THREE.Color().setHSL(this.rnd(), 0.9, 0.6);
    const g = pts.geometry;
    const o = g.getAttribute('position') as THREE.BufferAttribute, st = g.getAttribute('aStart') as THREE.BufferAttribute, col = g.getAttribute('aColor') as THREE.BufferAttribute;
    const i0 = this.slot * PER;
    for (let i = i0; i < i0 + PER; i++) { o.setXYZ(i, x, y, z); st.setX(i, this.fwU.uTime.value); col.setXYZ(i, c.r, c.g, c.b); }
    o.needsUpdate = st.needsUpdate = col.needsUpdate = true;
    this.slot = (this.slot + 1) % BURSTS;
    this.bursts++;
    const ac = this.a.ctx.audio.context, cam = this.a.ctx.camera.position;
    if (ac && !this.a.ctx.audio.muted) {
      const d = Math.hypot(x - cam.x, z - cam.z);
      for (let i = this.privateBangs.length - 1; i >= 0; i--) {
        if (this.privateBangs[i].until <= ac.currentTime) this.privateBangs.splice(i, 1);
      }
      if (this.privateBangs.length >= VOICES) return;
      const delay = Math.min(4, d / 343);
      const stop = boom(ac, Math.min(0.25, 300 / d) * this.a.ctx.audio.volumes.effects, delay);
      if (stop) this.privateBangs.push({ stop, until: ac.currentTime + delay + 0.6 });
    }
  }

  update(dt: number): void {
    const a = this.a, p = a.ctx.player.pos, phase = this.phase;
    this.crowds.update(p.x, p.z, a.ready, phase !== 'none');
    if (shouldPrepareCheer(a.day, a.hour)) this.crowd?.prepareCheer();
    this.crowd?.setCheer(a.day.m === 1 && a.day.d === 1 ? midnightCheer(a.hour * 3600) : 0);
    a.tickCrowd(this.crowd, dt);
    // odpočet a novoroční přání
    const min = Math.floor(a.hour * 60);
    if (min !== this.lastMin) {
      const prev = this.lastMin;
      this.lastMin = min;
      const d = a.day;
      if (prev >= 0 && d.m === 12 && d.d === 31 && prev < 23 * 60 + 59 && min >= 23 * 60 + 59) a.ctx.hud.notify(t('ny.lastMinute'), 'info', 5000);
      if (prev >= 0 && d.m === 1 && d.d === 1 && min < prev && min < 10) { // ne po návratu ke kartě ráno
        a.ctx.hud.notify(t('ny.happy', { year: d.y }), 'good', 9000);
        a.ctx.audio.chime(); a.ctx.audio.bell(0.12);
      }
    }
    // soukromé ohňostroje na obzoru (jen v noci a v čase výjimky)
    const show = showTime(a.day.m, a.day.d, a.hour * 3600);
    const aroundShow = show !== null && show >= -8 && show <= SHOW_SECONDS + 7;
    const allowed = this.runner.enabled && !aroundShow && privateFireworksAllowed(a.day, a.hour) && a.night > 0.4;
    if (allowed && !this.fw) { this.fw = this.buildFireworks(); a.ctx.scene.add(this.fw); }
    else if (!allowed && this.fw) {
      a.ctx.scene.remove(this.fw); disposeObject(this.fw); this.fw = null;
      for (const bang of this.privateBangs) bang.stop();
      this.privateBangs.length = 0;
    }
    if (!this.fw) return;
    this.fwU.uTime.value += dt;
    const h = a.hour, peak = (a.day.m === 12 && h >= 23.85) || (a.day.m === 1 && h < 0.35);
    const rate = peak ? 3 : 0.25;
    this.next -= dt * rate;
    while (this.next <= 0) { this.next += 0.4 + this.rnd(); this.spawnBurst(); }
  }
}

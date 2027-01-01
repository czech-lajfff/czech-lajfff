// Ptačí perspektiva (#1806): hráč stojí na místě, město se načítá kolem ptáka, kamera letí za ním nebo jeho očima.
import * as THREE from 'three';
import type { Game } from '../core/Game';
import type { Seg } from '../world/Collision';
import { fmtNum, t, type TKey } from '../i18n';
import { createBird, type BirdState } from './flight';
import { lampShare, lightBird, type BirdLight } from './light';
import { createBirdModel, type BirdModel } from './model';
import { birdInside, birdNear, BODY, canSit, CLEARANCE, control, fly, perchSpot, sit, takeOff, type BirdGround, type Stick } from './pilot';
import { BirdWind } from './sound';
import { BIRDS, type BirdId } from './species';

const IDS: readonly BirdId[] = ['peregrine', 'swift', 'kestrel'];
const BEATS: Readonly<Record<BirdId, number>> = { peregrine: 4.5, swift: 8, kestrel: 5.5 };
/** jak dlouho je na telefonu vidět rada (ms) */
const HINT_MS = 6000;
const DETAIL = { low: 0, medium: 1, high: 2, ultra: 3 } as const;
/** pomocné vektory kamery */
const pivot = new THREE.Vector3(), offset = new THREE.Vector3(), high = new THREE.Vector3();

export class BirdMode {
  private bird!: BirdState;
  private model: BirdModel | null = null;
  private light!: BirdLight;
  /** kdy se naposledy změnila rada v panelu (ms); na dotyku po chvíli zmizí */
  private hintSince = 0;
  private hint = '';
  private species: BirdId = 'peregrine';
  private perched = false;
  private heading = 0;
  private phase = 0;
  private flap = 0;
  private legs = 0;
  private eyes = false;
  private choosing = false;
  /** vzdálenost kamery, kolečkem myši */
  private zoom = 1;
  private input = control({ x: 0, y: 0 }, { x: 0, y: 0 }, { up: 0, down: 0, left: 0, right: 0, flap: false, fold: false, hover: false }, 0);
  private readonly stick: Stick = { x: 0, y: 0 };
  private readonly focus = new THREE.Vector3();
  private readonly wanted = new THREE.Vector3();
  private readonly hud = document.createElement('div');
  private readonly wind = new BirdWind();
  private readonly ground: BirdGround;
  private hudText = '';

  constructor(private readonly g: Game) {
    const out = { x: 0, z: 0, hit: false, nx: 0, nz: 0 }, edges: Seg[] = [];
    this.ground = {
      // nakreslený chodník a vozovka leží nad terénem: bez nich by prsty sedícího ptáka byly pod dlažbou
      surface: (x, z, below) => Math.max(g.terrain.heightAt(x, z), g.collision.solidSurfaceAt(x, z, below), g.collision.feetAt(x, z, below)),
      water: (x, z) => g.collision.groundAt(x, z).water,
      inside: (x, z, y) => birdInside(y, g.collision.buildingSurfaceAt(x, z), (feet, body) => g.collision.inside(x, z, feet, 400, body)),
      wall: (x, z, r, y) => g.collision.resolve(x, z, r, y - BODY / 2, BODY, out),
      edges: (x, z, r) => { edges.length = 0; return g.collision.segmentsNear(x, z, r, edges); },
    };
    const { pos, heading } = g.player;
    this.heading = heading;
    this.spawn(new THREE.Vector3(pos.x, pos.y + 60, pos.z));
    g.followSpectator(this.focus);
    // údaje o postavě (peníze, energie, minimapa a místo, nápověda chůze) za letu nedávají smysl, stejně jako v Jízdě
    document.body.classList.add('bird-mode');
    this.hud.id = 'bird-hud';
    document.body.appendChild(this.hud);
    this.choose();
  }

  get firstPerson(): boolean { return this.eyes; }

  /** Úvodní nabídka nad pozastaveným letem: pták i jeho poloha zůstávají, jen se schová panel s údaji. */
  suspend(away: boolean): void {
    this.hud.hidden = away;
    // po odchodu z letu dostane kamera zpátky ořez, který měla bez ptáka
    if (away && this.farNear !== null) this.setNear(this.g.camera, this.farNear);
  }

  /** ořez bez ptáka, dokud ho drží blíž */
  private farNear: number | null = null;

  private setNear(camera: THREE.PerspectiveCamera, near: number): void {
    if (near !== camera.near) { camera.near = near; camera.updateProjectionMatrix(); }
  }

  /** Volá Game po nastavení ořezu podle výšky: ve výšce začíná kamera až 1 m před sebou a rorýse by celého uřízla. */
  clipNear(camera: THREE.PerspectiveCamera): void {
    // nejbližší část ptáka je nejvýš o poloměr obalu blíž než jeho střed
    const free = camera.position.distanceTo(this.focus) - this.model!.mesh.boundingSphere!.radius;
    const { near, shown } = birdNear(camera.near, free, this.eyes);
    this.model!.group.visible = shown;
    this.farNear = near < camera.near ? camera.near : null;
    this.setNear(camera, near);
  }

  private spawn(at: THREE.Vector3): void {
    if (this.model) { this.g.scene.remove(this.model.group); this.model.dispose(); }
    const spec = BIRDS[this.species];
    this.model = createBirdModel(this.species, this.detail());
    this.light = lightBird(this.model.mesh.material as THREE.MeshLambertMaterial);
    this.g.scene.add(this.model.group);
    this.bird = createBird(spec, at, this.heading);
    this.perched = false;
    this.focus.copy(at);
    this.wanted.set(NaN, 0, 0);
    document.body.dataset.bird = this.species;
  }

  private detail(): 0 | 1 | 2 | 3 {
    const quality = this.g.settings.quality;
    return quality === 'custom' ? DETAIL.high : DETAIL[quality];
  }

  private choose(): void {
    this.choosing = true;
    this.g.hud.dialog(t('bird.choose'), `<p>${t('bird.chooseInfo')}</p>`, IDS.map((id) => ({
      label: t(`bird.${id}` as TKey),
      action: () => {
        if (id === this.species) return;
        this.species = id;
        // nový pták pokračuje z místa starého; sedící vzlétne o kus výš
        this.spawn(new THREE.Vector3(this.bird.pos.x, this.bird.pos.y + (this.perched ? 15 : 0), this.bird.pos.z));
      },
    })), () => { this.choosing = false; });
  }

  /** Volá Game po globálních klávesách: přečte povely a postavě vstup vezme. */
  readInput(): void {
    const input = this.g.input;
    if (input.uiOpen) {
      // otevřená mapa nebo telefon: řízení pustit, let stojí (viz update)
      this.stick.x = this.stick.y = 0;
      this.input = { pitch: 0, turn: 0, flap: 0, fold: 0, hover: false };
      return;
    }
    const spec = BIRDS[this.species];
    this.input = control(this.stick, { x: input.mouseDX, y: input.mouseDY }, {
      up: input.value('KeyW'), down: input.value('KeyS'), left: input.value('KeyA'), right: input.value('KeyD'),
      flap: input.value('Space') > 0.5, fold: input.value('ShiftLeft') > 0.5, hover: spec.hover && input.value('KeyF') > 0.5,
    }, this.g.time.step);
    if (input.pressed('KeyV')) this.eyes = !this.eyes;
    if (input.wheel) this.zoom = Math.max(0.35, Math.min(3, this.zoom * Math.exp(Math.sign(input.wheel) * 0.15)));
    if (input.pressed('KeyR')) this.choose();
    if (this.perched) {
      if (input.pressed('Space')) { takeOff(spec, this.bird, this.heading); this.perched = false; }
    } else if (input.pressed('KeyE')) {
      const spot = perchSpot(spec, this.bird, this.ground);
      if (spot) { sit(this.bird, spot); this.perched = true; }
      else this.g.hud.notify(t(canSit(spec) ? 'bird.noPerch' : 'bird.noSit'), 'info');
    }
    input.mute();
  }

  /** Volá Game po kameře postavy. */
  update(dt: number): void {
    const g = this.g, b = this.bird, spec = BIRDS[this.species], model = this.model!;
    // postava hráče zůstala na zemi: v tomto režimu se neukazuje (ani její stín)
    g.player.setVisible(false);
    const paused = this.choosing || g.hud.dialogOpen || g.input.uiOpen;
    if (!paused) {
      if (this.perched) {
        this.heading += this.input.turn * 2 * dt;
      } else {
        const weather = g.city.weather;
        const wind = { x: weather.windDir.x * weather.windNow, y: 0, z: weather.windDir.y * weather.windNow };
        this.perched = fly(spec, b, this.input, wind, dt, this.ground, g.world.bbox);
        if (Math.hypot(b.vel.x, b.vel.z) > 1.5) this.heading = Math.atan2(b.vel.x, b.vel.z);
      }
      const hovering = !this.perched && this.input.hover;
      this.phase = (this.phase + dt * BEATS[this.species] * Math.PI * 2) % (Math.PI * 2);
      this.flap += ((this.perched ? 0 : hovering ? 1 : b.effort) - this.flap) * Math.min(1, dt * 8);
      // za letu jsou nohy vždy schované, vysunou se jen do sedu
      this.legs += ((this.perched ? 1 : 0) - this.legs) * Math.min(1, dt * 8);
    }
    this.focus.set(b.pos.x, b.pos.y, b.pos.z);
    model.group.position.copy(this.focus);
    model.group.position.y += this.legs * (model.stand - CLEARANCE);
    const climb = this.perched ? 0 : Math.asin(Math.max(-1, Math.min(1, b.vel.y / Math.max(1, Math.hypot(b.vel.x, b.vel.y, b.vel.z)))));
    // skutečný sklon střemhlavu (až 70°) by ke kameře za ptákem obrátil břicho a z těla zbyl průřez
    const nose = climb < 0 ? climb * (1 - 0.75 * b.fold) : climb;
    model.group.rotation.set(this.input.hover && !this.perched ? -0.25 : -nose, this.heading, b.bank, 'YXZ');
    model.pose({ phase: this.phase, flap: this.flap, fold: b.fold, sit: this.legs, tail: this.perched ? 0 : this.input.hover ? 1 : 0.2 + Math.abs(b.bank) * 0.3, legs: this.legs });
    model.group.visible = !this.eyes;
    const above = b.pos.y - this.ground.surface(b.pos.x, b.pos.z, b.pos.y + 0.3);
    this.light.lamp.value = lampShare(above);
    // v Ultra by hřbet ve střemhlavu namodro svítil
    this.light.sky.value = g.sky.night * 0.55 * (g.settings.quality === 'ultra' ? 1 - 0.4 * b.fold : 1);
    this.placeCamera(dt, climb);
    this.wind.update(g.audio.context, paused || this.perched ? 0 : b.airspeed);
    this.writeHud();
  }

  private placeCamera(dt: number, climb: number): void {
    const camera = this.g.camera, p = this.focus, spec = BIRDS[this.species];
    const dx = Math.sin(this.heading), dz = Math.cos(this.heading), pitch = Math.max(-1.2, Math.min(1, climb));
    if (this.eyes) {
      const ahead = spec.length * 0.45;
      camera.position.set(p.x + dx * ahead, p.y + spec.length * 0.15, p.z + dz * ahead);
      camera.lookAt(camera.position.x + dx * Math.cos(pitch), camera.position.y + Math.sin(pitch), camera.position.z + dz * Math.cos(pitch));
    } else {
      // ve střemhlavém letu jde kamera blíž a dívá se shora na hřbet (tělo se kreslí méně skloněné, viz update)
      const stoop = this.bird.fold, far = (spec.span * 2.4 + 0.5) * this.zoom * (1 - 0.65 * stoop);
      const view = pitch < 0 ? pitch * (1 - 0.3 * stoop) : pitch;
      const x = p.x - dx * Math.cos(view) * far, y = p.y - Math.sin(view) * far + far * 0.35, z = p.z - dz * Math.cos(view) * far;
      // za ptákem se kamera zpožďuje jen natočením, vzdálenost drží i ve střemhlavém letu
      if (Number.isNaN(this.wanted.x)) this.wanted.set(x - p.x, y - p.y, z - p.z);
      else this.wanted.lerp(camera.position.set(x - p.x, y - p.y, z - p.z), 1 - Math.exp(-8 * dt));
      // paprsek začíná nad ptákem: sedící je jen 15 cm nad povrchem a kamera by se jinak přilepila na něj
      pivot.set(p.x, p.y + 0.3, p.z);
      let clear = this.g.collision.cameraClearFraction(pivot, camera.position.copy(pivot).add(this.wanted));
      offset.copy(this.wanted);
      // za ptákem je střecha nebo zeď: podívat se na něj víc shora, nakonec skoro kolmo; vzít nejvolnější pohled
      for (const [back, up] of [[0.5, 0.9], [0.05, 1]]) {
        if (clear >= 0.6) break;
        high.set(this.wanted.x * back, far * up, this.wanted.z * back);
        const other = this.g.collision.cameraClearFraction(pivot, camera.position.copy(pivot).add(high));
        if (other > clear) { clear = other; offset.copy(high); }
      }
      // nikdy dál než po ověřený volný úsek, jinak by kamera skončila za zdí
      camera.position.copy(pivot).addScaledVector(offset, clear);
      camera.position.y = Math.max(camera.position.y, this.g.terrain.heightAt(camera.position.x, camera.position.z) + 0.4);
      camera.lookAt(p.x, p.y + far * 0.08 * clear, p.z);
    }
    camera.updateMatrixWorld();
  }

  private writeHud(): void {
    const b = this.bird, spec = BIRDS[this.species];
    const above = Math.max(0, b.pos.y - this.ground.surface(b.pos.x, b.pos.z, b.pos.y + 0.3));
    // na dotyku t() vezme variantu `.touch`
    const touch = document.body.classList.contains('touch');
    const keys: TKey = this.perched ? 'bird.keys.perched'
        : perchSpot(spec, b, this.ground) ? 'bird.keys.land'
          : spec.hover && b.airspeed < 9 ? 'bird.keys.hover' : 'bird.keys.fly';
    if (keys !== this.hint) { this.hint = keys; this.hintSince = performance.now(); }
    // na výšku se delší popisek zalomí
    const readout = t(touch && innerHeight > innerWidth ? 'bird.readoutShort' : 'bird.readout', { speed: fmtNum(Math.round(b.airspeed * 3.6)), height: fmtNum(Math.round(above)) });
    // na telefonu jen jeden krátký řádek bez jména ptáka a rada po chvíli zmizí
    const state = touch ? readout : `${t(`bird.${this.species}` as TKey)} · ${readout}`;
    const help = touch && performance.now() - this.hintSince > HINT_MS ? '' : `<div class="keys">${t(keys)}</div>`;
    const text = `<div class="state">${state}</div>${help}`;
    if (text !== this.hudText) this.hud.innerHTML = this.hudText = text;
  }
}

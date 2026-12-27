import * as THREE from 'three';
import { RoofMap, SIZE, putRoofNodes, roofGLSL, roofGroundGLSL } from '../world/roofs';
import { WET_FRESNEL } from '../render/wetFresnel';
import { SNOW_HISTORY_H, type SnowHour } from './winterParkLogic';
import { mulberry32 } from '../core/util';
import { CABIN_GLSL, DryRoom } from './dryRoom';
import {
  WEATHER_TYPES, weatherLabel, weatherIcon, extendSegments, paramsAt, segmentAt, temperatureAt, forecast, roadGrip,
  type WeatherSegment, type WeatherType, type WeatherKind, type WeatherParams,
} from './weatherModel';
import { kindOf, modelSample, precipVis, realParams, sampleAt, stepSurface, surfaceAt, typeOf, usable, windVector, type RealWeather, type WeatherSample } from './realWeather';
import { CLOUD_BASE, CLOUD_TILE, cloudDensity, cloudSpeed, cloudThreshold, cloudUv } from './clouds';
import { flashAt, flashPower, nextStrike, strikeGap, type Strike } from './storm';
import { surfaceUniforms } from '../world/surfaceWeather';
import { whitecaps, windAt } from './wind';
import { CLOUD_NOISE, type Sky } from '../world/Environment';
import { nightOnly } from '../world/nightVariant';

const modelWind = (h: number): number => 0.7 + Math.sin(h * 0.13) * 0.6;

type ForcedWeather = { type: WeatherType; from: number; until: number };

export interface WeatherSave {
  seed: number;
  /** ploché pole [start, typeIndex, dt, ...] */
  segs: number[];
  wet: number;
  snowCover: number;
}

const RAIN_N = 12000;
const SNOW_N = 14000;
/** okolní světlo pod zataženou oblohou ve dne */
const OVERCAST = 1.9;
const WHITE = new THREE.Color('#ffffff'), FLASH = new THREE.Color('#dfe6ff');
const BOX = 40;
const SNOW_BOX = 26;

/** pod kolika nejbližšími deštníky v Ultra kapky nepadají */
export const DRY_MAX = 8;

function rainMaterial(u: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: u,
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute vec4 seed;
      uniform float uTime; uniform vec3 uCam; uniform vec2 uWind; uniform vec2 uDrift; uniform float uAhead;
      uniform vec4 uDry[${DRY_MAX}]; uniform int uDryN;
      varying float vA;
      ${roofGLSL}
      ${CABIN_GLSL}
      void main(){
        float box = ${BOX.toFixed(1)};
        float speed = 17.0 + seed.w * 6.0;
        vec3 p = seed.xyz * box;
        p.y -= uTime * speed;
        p.xz += uDrift;
        // pod střechou se krabice posune dopředu ke kraji, aby bylo vidět, jak venku padá
        float ahead = uAhead * 1.75;
        vec3 mid = uCam - vec3(viewMatrix[0][2], 0.0, viewMatrix[2][2]) / max(length(vec2(viewMatrix[0][2], viewMatrix[2][2])), 0.01) * ahead;
        p = mod(p - mid + box * 0.5, box) + mid - box * 0.5;
        // spodní vrchol úsečky = konec kapky, horní posunutý proti směru pádu
        float top = position.y;
        vec3 dir = normalize(vec3(uWind.x, -speed, uWind.y));
        p -= dir * top * 0.8;
        vec3 tail = p + dir * top * 0.8;
        if (uCabinN > 0 && (inCabin(tail) || inCabin(tail - dir * 0.8))) { vA = 0.0; gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        vA = 0.35 + 0.35 * top;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        vA *= smoothstep(0.5, 3.0, -mv.z) * (1.0 - smoothstep(box * 0.32 + ahead, box * 0.5 + ahead, -mv.z));
        // pod deštníkem je sucho: x, výška, z a poloměr střechy; kapka se vrátí po své dráze do výšky střechy
        for (int i = 0; i < uDryN; i++) {
          float under = uDry[i].y - p.y;
          if (under > 0.0 && under < 2.4 && distance(p.xz + dir.xz / dir.y * under, uDry[i].xz) < uDry[i].w) vA = 0.0;
        }
        if (vA > 0.0 && underRoof(p, uWind / speed)) vA = 0.0;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor; varying float vA;
      void main(){ if (vA < 0.01) discard; gl_FragColor = vec4(uColor, vA * 0.75);
        #include <display_color>
      }`,
  });
}

function snowMaterial(u: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: u,
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute vec4 seed;
      uniform float uTime; uniform vec3 uCam; uniform vec2 uWind; uniform vec2 uDrift; uniform float uScale, uAhead;
      varying float vA;
      ${roofGLSL}
      ${CABIN_GLSL}
      void main(){
        float box = ${SNOW_BOX.toFixed(1)};
        vec3 p = position * box;
        float t = uTime;
        p.y -= t * (0.9 + seed.w * 0.7);
        p.x += sin(t * (0.6 + seed.x) + seed.y * 20.0) * 0.8 + uDrift.x;
        p.z += cos(t * (0.5 + seed.z) + seed.x * 20.0) * 0.8 + uDrift.y;
        // pod střechou se krabice posune dopředu ke kraji, aby bylo vidět, jak venku padá
        float ahead = uAhead * 1.4;
        vec3 mid = uCam - vec3(viewMatrix[0][2], 0.0, viewMatrix[2][2]) / max(length(vec2(viewMatrix[0][2], viewMatrix[2][2])), 0.01) * ahead;
        p = mod(p - mid + box * 0.5, box) + mid - box * 0.5;
        if (uCabinN > 0 && inCabin(p)) { vA = 0.0; gl_PointSize = 0.0; gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        vec4 mv = viewMatrix * vec4(p, 1.0);
        vA = 1.0 - smoothstep(box * 0.32 + ahead, box * 0.5 + ahead, -mv.z);
        if (vA > 0.0 && underRoof(p, uWind / (0.9 + seed.w * 0.7))) vA = 0.0;
        gl_PointSize = clamp(uScale * (0.022 + seed.x * seed.x * 0.045) / -mv.z, 1.2, 9.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor; varying float vA;
      void main(){
        vec2 c = gl_PointCoord - 0.5;
        float a = smoothstep(0.5, 0.15, length(c)) * vA;
        if (a < 0.01) discard;
        gl_FragColor = vec4(uColor, a * 0.9);
        #include <display_color>
      }`,
  });
}

/**
 * Počasí: skutečné z Open-Meteo (`real`, když hodiny běží ve skutečném čase), jinak sled úseků podle pražského
 * klimatu v daném měsíci s plynulými přechody. Vliv na oblohu, světlo, mlhu, částice, mokré silnice, zvuk a jízdu.
 */
export class Weather {
  /** false = počasí vypnuté (vždy jasno, bez částic); napojí se na nastavení */
  enabled = true;
  /** hustota částic 0–1 (nastavení kvality) */
  particleDensity = 1;
  /** aktuální plynulé parametry */
  readonly p: WeatherParams = { cloud: 0, fog: 0, rain: 0, snow: 0, wind: 0 };
  type: WeatherType = 'clear';
  /** popis pro hráče (u skutečného počasí podrobnější než `type`) */
  kind: WeatherKind = 'clear';
  /** stažené skutečné počasí (weatherFeed.ts), null = jen klimatický model */
  real: RealWeather | null = null;
  /** právě použitý vzorek skutečného počasí (hodnoty v jednotkách pro aplikaci Počasí) */
  sample: WeatherSample | null = null;
  /** vlhkost povrchu 0–1 (po dešti pomalu schne) */
  wet = 0;
  /** sněhová pokrývka 0–1 */
  snowCover = 0;
  /** teplota °C */
  temp = 0;
  /** Přesná výška sněhu v cm ze skutečného vzorku; null při klimatickém odhadu. */
  get snowDepthCm(): number | null { return this.sample?.depth ?? null; }
  /** směr větru (jednotkový vektor x, z) */
  readonly windDir = new THREE.Vector2(0.8, 0.6).normalize();
  /** uniformy pro materiál země (mokro, sníh) */
  readonly groundUniforms = { uWet: { value: 0 }, uSnowCover: { value: 0 }, uWetSky: { value: new THREE.Color('#8a96a6') }, uWetNight: { value: 0 }, uRoof: surfaceUniforms.uRoof, uRoofAt: surfaceUniforms.uRoofAt, uRoofBase: surfaceUniforms.uRoofBase };
  readonly group = new THREE.Group();
  private segs: WeatherSegment[] = [];
  private _seed: number;
  private rnd: () => number;
  private forced: ForcedWeather | null = null;
  private forceHistory: readonly ForcedWeather[] = [];
  /** Božská relace: počasí scénáře platí, dokud ho hráč nezmění nebo neobnoví přirozený model. */
  private scenario: { type: WeatherType; from: number } | null = null;
  private lastHour = -1;
  private rain: THREE.LineSegments;
  private snow: THREE.Points;
  private uniforms: Record<string, THREE.IUniform>;
  private snowUniforms: Record<string, THREE.IUniform>;
  /** uzavřený vůz kolem kamery, ve kterém nesněží ani neprší */
  readonly cabin = new DryRoom();
  private t = 0;
  /** povrch podle skutečného počasí a čas a data, ze kterých vyšel */
  private surface = { wet: 0, snowCover: 0, at: -1, from: null as RealWeather | null };
  private tmpColor = new THREE.Color();
  /** zatažená obloha a opar; v noci mraky zespodu slabě osvětluje město */
  private grey = new THREE.Color('#a9b0b7');
  private greyNight = new THREE.Color('#201f22');
  /** posun mraků větrem v metrech (null = ještě neurčený) */
  private cloudOff: { x: number; z: number } | null = null;
  /** okamžitá rychlost větru v m/s (v poryvech) */
  windNow = 0;
  /** vlny na vodě (uniform uWave): posun x, z, síla, čepičky */
  readonly wave = new THREE.Vector4(0, 0, 0.3, 0);
  /** nezakryté Slunce 0–1 (mrak přes Slunce, zataženo) */
  sunVisible = 1;
  /** Ultra: jaká část kotouče je za nakresleným mrakem (render/ultraClouds.ts); dostane směr světla, posun mraků a oblačnost */
  sunCover: ((cam: THREE.Vector3, dir: THREE.Vector3, off: { x: number; z: number }, cloud: number) => number) | null = null;
  /** blesky: poslední úder a čas od něj, pauza do dalšího */
  private strikeNow: Strike | null = null;
  private strikeT = 0;
  private strikeIn = 4;
  /** úder blesku (hrom); bez záblesků u hráčů, kteří v systému omezili pohyb */
  onStrike: (s: Strike) => void = () => {};
  /** podíl dorovnání zakrytí Slunce v příštím apply (1 = hned) */
  private sunEase = 1;
  private calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** Slunce pod obzorem (poslední Sky v apply) */
  private nightNow = false;
  private currentSky: Sky | null = null;

  /** `isNight(absHour)` = Slunce pod obzorem v dané herní hodině (ikony předpovědi) */
  constructor(
    private monthAt: (absHour: number) => number,
    seed = (Math.random() * 1e9) | 0,
    private isNight: (absHour: number) => boolean = () => false,
    private sunElevationAt: (absHour: number) => number = () => 0,
  ) {
    this._seed = seed;
    this.rnd = mulberry32(this._seed);
    this.group.name = 'weather';
    this.uniforms = {
      ...this.cabin.uniforms,
      uTime: { value: 0 }, uAhead: { value: 0 }, uCam: { value: new THREE.Vector3() }, uWind: { value: new THREE.Vector2() },
      uDrift: { value: new THREE.Vector2() }, uColor: { value: new THREE.Color('#b9c4cf') },
      uDry: { value: Array.from({ length: DRY_MAX }, () => new THREE.Vector4()) }, uDryN: { value: 0 },
      uRoof: this.groundUniforms.uRoof, uRoofAt: this.groundUniforms.uRoofAt,
    };
    this.snowUniforms = { ...this.uniforms, uColor: { value: new THREE.Color('#ffffff') }, uScale: { value: 1500 } };
    const rng = mulberry32(99);
    // déšť: úsečky (2 vrcholy na kapku), poloha v náhodném seed atributu
    const rpos = new Float32Array(RAIN_N * 6), rseed = new Float32Array(RAIN_N * 8);
    for (let i = 0; i < RAIN_N; i++) {
      const s = [rng(), rng(), rng(), rng()];
      rpos[i * 6 + 4] = 1; // horní vrchol y = 1
      for (let k = 0; k < 2; k++) rseed.set(s, i * 8 + k * 4);
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(rpos, 3));
    rg.setAttribute('seed', new THREE.BufferAttribute(rseed, 4));
    this.rain = new THREE.LineSegments(rg, rainMaterial(this.uniforms));
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.rain.renderOrder = 3;
    const spos = new Float32Array(SNOW_N * 3), sseed = new Float32Array(SNOW_N * 4);
    for (let i = 0; i < SNOW_N; i++) {
      spos.set([rng(), rng(), rng()], i * 3);
      sseed.set([rng(), rng(), rng(), rng()], i * 4);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(spos, 3));
    sg.setAttribute('seed', new THREE.BufferAttribute(sseed, 4));
    this.snow = new THREE.Points(sg, snowMaterial(this.snowUniforms));
    this.snow.frustumCulled = false;
    this.snow.visible = false;
    this.snow.renderOrder = 3;
    this.group.add(this.rain, this.snow);
  }

  /** absolutní herní hodina */
  static absHour(day: number, seconds: number): number { return day * 24 + seconds / 3600; }

  /** stabilní semínko klimatického modelu (uložené spolu s počasím); systémy je mohou použít pro reprodukovatelné nabídky. */
  get seed(): number { return this._seed; }

  private ensure(h: number): void {
    if (!this.segs.length || this.segs[this.segs.length - 1].start < h + 30) extendSegments(this.segs, h + 36, this.rnd, this.monthAt, Math.floor(h));
    // Staré úseky zahodit až za oknem zimní historie. Volání předpovědi neposouvá historii.
    let drop = 0;
    while (drop < this.segs.length - 2 && this.segs[drop + 1].start < this.lastHour - SNOW_HISTORY_H - 2) drop++;
    if (drop) this.segs.splice(0, drop);
  }

  /** vynutí typ počasí (ladění, testy); immediate = bez přechodu */
  force(type: WeatherType, hours = 6, immediate = true): void {
    this.scenario = null;
    const from = this.lastHour;
    this.forced = { type, from, until: from + hours };
    this.forceHistory = [...this.forceHistory.filter((f) => f.from < from && f.until > from - SNOW_HISTORY_H)
      .map((f) => f.until > from ? { ...f, until: from } : f), this.forced];
    if (immediate) {
      this.sunEase = 1;
      const p = paramsAt([{ start: 0, type, dt: 0 }], 0);
      Object.assign(this.p, { cloud: p.cloud, fog: p.fog, rain: p.rain, snow: p.snow, wind: p.wind });
      if (type === 'rain') this.wet = Math.max(this.wet, 0.8);
      if (type === 'snow') this.snowCover = Math.max(this.snowCover, 0.4);
    }
  }

  get scenarioType(): WeatherType | null { return this.scenario?.type ?? null; }
  /** Vynucené počasí nebo scénář nesmí přepsat první skutečná data. */
  get holdReal(): boolean { return !!this.forced || !!this.scenario; }

  /** Nastaví počasí božské relace bez herního časového limitu; null obnoví běžný model. */
  setScenario(type: WeatherType | null, h: number): void {
    this.scenario = type ? { type, from: h } : null;
    this.forced = null;
    this.forceHistory = [];
    if (type) {
      this.ensure(h);
      this.sample = null;
      const p = paramsAt([{ start: 0, type, dt: 0 }], 0);
      Object.assign(this.p, { cloud: p.cloud, fog: p.fog, rain: p.rain, snow: p.snow, wind: p.wind });
      this.type = this.kind = type;
      this.temp = this.climateTemp(h, p.cloud);
      if (type === 'rain') this.wet = Math.max(this.wet, 0.8);
      if (type === 'snow') this.snowCover = Math.max(this.snowCover, 0.4);
    } else {
      this.snap(h);
    }
    this.groundUniforms.uWet.value = this.wet;
    this.groundUniforms.uSnowCover.value = this.snowCover;
  }

  /** dnešní stav počasí; vrácená funkce ho obnoví (náhled ve foťáku, průlet) */
  snapshot(): () => void {
    const { forced, forceHistory, scenario, wet, snowCover, sunEase, sunVisible, nightNow, kind } = this;
    const params = { ...this.p };
    return () => {
      Object.assign(this, { forced, forceHistory, scenario, wet, snowCover, sunEase, sunVisible, nightNow, kind });
      Object.assign(this.p, params);
      this.groundUniforms.uWet.value = wet;
      this.groundUniforms.uSnowCover.value = snowCover;
    };
  }

  /** Náhled trvá jen po dobu synchronního vykreslení; save ani živá předpověď ho neuvidí. */
  withPhotoPreview(type: WeatherType | null, draw: () => void): void {
    const restore = this.snapshot();
    try {
      if (type) { this.force(type); this.kind = type; }
      this.sunEase = 1;
      this.groundUniforms.uWet.value = this.wet;
      this.groundUniforms.uSnowCover.value = this.snowCover;
      draw();
    } finally {
      restore();
    }
  }

  /** dt = sekundy snímku, h = absolutní herní hodina, now = skutečný čas (s od 1. 1. 1970), null u ručně nastavených hodin */
  update(dt: number, h: number, now: number | null = null): void {
    this.ensure(h);
    const dh = this.lastHour < 0 ? 0 : Math.max(0, Math.min(24, h - this.lastHour));
    this.lastHour = h;
    let target: WeatherParams & { type: WeatherType };
    this.sample = null;
    if (!this.enabled) target = { ...paramsAt([{ start: 0, type: 'clear', dt: 0 }], 0) };
    else if (this.scenario) target = { ...paramsAt([{ start: 0, type: this.scenario.type, dt: 0 }], 0) };
    else if (this.forced && h < this.forced.until) target = { ...paramsAt([{ start: 0, type: this.forced.type, dt: 0 }], 0) };
    else {
      this.forced = null;
      this.sample = now !== null && usable(this.real, now) ? sampleAt(this.real, now) : null;
      target = this.sample ? this.realTarget(this.sample) : paramsAt(this.segs, h);
    }
    this.type = target.type;
    this.kind = this.sample ? kindOf(this.sample) : target.type;
    // jemné vyhlazení (skok po návratu z pauzy se dorovná během pár sekund, nová skutečná data během půl minuty)
    const k = 1 - Math.exp(-dt * (this.sample ? 0.1 : 0.8));
    for (const key of ['cloud', 'fog', 'rain', 'snow', 'wind'] as const) this.p[key] += (target[key] - this.p[key]) * k;
    if (this.sample && now !== null) {
      this.temp += (this.sample.temp - this.temp) * k;
      const s = this.realSurface(now);
      this.wet += (s.wet - this.wet) * k;
      this.snowCover += (s.snowCover - this.snowCover) * k;
    } else {
      this.temp = this.climateTemp(h, this.p.cloud);
      stepSurface(this, this.p, this.temp, dh, this.sunElevationAt(h), this.windSpeed);
    }
    if (!this.enabled) { this.wet = 0; this.snowCover = 0; }
    this.groundUniforms.uWet.value = this.wet;
    this.groundUniforms.uSnowCover.value = this.snowCover;
    this.t += dt;
    if (this.sunEase < 1) this.sunEase = 1 - Math.exp(-dt * 1.2);
    this.turnWind(h);
    this.windNow = windAt(this.t, this.windSpeed, this.gustSpeed);
    surfaceUniforms.uSnowTop.value = this.snowCover;
    surfaceUniforms.uWindVec.value.copy(this.windDir).multiplyScalar(this.windNow);
    surfaceUniforms.uWindTime.value = this.t;
    // vlny: posun po větru, síla podle průměrného větru (poryv vlny hned nezvedne)
    const wave = this.wave, ws = 0.3 + this.windSpeed * 0.16;
    wave.set((wave.x + this.windDir.x * ws * dt) % 1e5, (wave.y + this.windDir.y * ws * dt) % 1e5, 0.26 + Math.min(16, this.windSpeed) * 0.03, whitecaps((this.windSpeed + this.gustSpeed) / 2));
    // srážky a mraky unáší vítr (posun se sčítá, aby změna větru neskákala); společný násobek krabic deště a sněhu
    const d = this.uniforms.uDrift.value as THREE.Vector2, v = this.windNow * 0.6, wrap = BOX * SNOW_BOX;
    d.set((d.x + this.windDir.x * v * dt) % wrap, (d.y + this.windDir.y * v * dt) % wrap);
    const cs = cloudSpeed(this.windSpeed), off = (this.cloudOff ??= { x: (h * 5231) % CLOUD_TILE, z: (h * 3127) % CLOUD_TILE });
    off.x = (off.x + this.windDir.x * cs * dt) % CLOUD_TILE;
    off.z = (off.z + this.windDir.y * cs * dt) % CLOUD_TILE;
    this.strikeT += dt;
    if (this.kind === 'thunder' && (this.strikeIn -= dt) <= 0) {
      this.strikeIn = strikeGap(Math.random);
      this.strike(nextStrike(Math.random));
    }
  }

  /** průměrná rychlost větru u země a nárazy v m/s */
  get windSpeed(): number { return this.sample?.wind ?? this.p.wind * 12; }
  get gustSpeed(): number { return this.sample?.gust ?? this.p.wind * 18; }

  /** udeří blesk (náhodně za bouřky, v testech ručně) */
  strike(s: Strike): void { this.strikeNow = s; this.strikeT = 0; this.onStrike(s); }

  private realTarget(s: WeatherSample): WeatherParams & { type: WeatherType } {
    return { ...realParams(s), type: typeOf(kindOf(s), s.temp) };
  }

  /** povrch podle skutečných srážek, přepočet jednou za minutu nebo s novými daty */
  private realSurface(now: number): { wet: number; snowCover: number } {
    const c = this.surface, r = this.real!;
    if (c.from !== r || Math.abs(now - c.at) >= 60) Object.assign(c, surfaceAt(r, now), { at: now, from: r });
    return c;
  }

  private climateTemp(h: number, cloud: number): number {
    return temperatureAt(this.monthAt(h), ((h % 24) + 24) % 24, cloud, this.segs[Math.max(0, segmentAt(this.segs, h))]?.dt ?? 0);
  }

  /** Klimatický model jako řada počasí od `now` − 6 h do + 8 h, aby ho mohla mít celá skupina stejný (#1226). */
  modelSeries(h: number, now: number): RealWeather {
    this.ensure(h);
    const samples = Array.from({ length: 15 }, (_, i) => {
      const at = h + i - 6, p = paramsAt(this.segs, at), a = modelWind(at);
      return modelSample(now + (i - 6) * 3600, p, this.climateTemp(at, p.cloud), this.snowCover, { x: Math.cos(a), y: Math.sin(a) });
    });
    return { fetchedAt: now, samples };
  }

  /** směr větru: skutečný, v klimatickém modelu se pomalu stáčí */
  private turnWind(h: number): void {
    if (this.sample) this.windDir.set(...windVector(this.sample.dir));
    else { const a = modelWind(h); this.windDir.set(Math.cos(a), Math.sin(a)); }
  }

  /** aplikuje počasí na scénu (volat po Sky.update) */
  apply(sky: Sky, scene: THREE.Scene, cam: THREE.Vector3, covered = false): void {
    this.currentSky = sky;
    this.roofOver(cam);
    const { cloud, fog, rain, snow } = this.p;
    const night = sky.night;
    this.nightNow = night > 0.5;
    // obloha: mraky podle oblačnosti, opar u obzoru, v mlze jednolitá šeď
    const u = sky.skyUniforms, day = 1 - night;
    const dark = 1 - 0.22 * Math.max(rain, snow * 0.4) - (this.kind === 'thunder' ? 0.2 : 0);
    const grey = this.tmpColor.copy(this.grey).multiplyScalar(dark).lerp(this.greyNight, night);
    const haze = Math.min(1, fog * 1.1), low = cloud * cloud;
    const horizon = u.uHorizon.value as THREE.Color;
    (u.uTop.value as THREE.Color).lerp(grey, Math.max(low * 0.8, haze));
    horizon.lerp(grey, Math.max(low * 0.85, haze));
    u.uHaze.value = haze;
    u.uGlowK.value *= 1 - Math.max(low * 0.85, haze);
    u.uCover.value = cloudThreshold(cloud);
    const off = this.cloudOff ?? { x: 0, z: 0 };
    (u.uCloudCam.value as THREE.Vector3).set(cam.x - off.x, Math.max(400, CLOUD_BASE - cam.y), cam.z - off.z);
    (u.uCloudShade.value as THREE.Color).copy(grey).multiplyScalar(0.9);
    (u.uCloudLit.value as THREE.Color).copy(sky.sun.color).lerp(WHITE, 0.5).lerp(grey, low * 0.75).lerp(this.greyNight, night);
    // Slunce (v noci Měsíc): v polojasnu ho zakryje konkrétní mrak, při zatažené obloze celé
    const s = sky.lightDir;
    const hit = this.sunCover ? this.sunCover(cam, s, off, cloud) : cloud > 0.15 ? cloudDensity(CLOUD_NOISE, ...cloudUv(cam, s.x, s.y, s.z, off.x, off.z), cloud) : 0;
    this.sunVisible += ((1 - hit) * (1 - haze) - this.sunVisible) * this.sunEase;
    this.sunEase = 0;
    // zakryté Slunce nahradí rozptýlené světlo oblohy (bez něj by byl zatažený den tmavý jako soumrak)
    sky.sun.intensity *= 0.06 + 0.94 * this.sunVisible;
    sky.hemi.intensity = THREE.MathUtils.lerp(sky.hemi.intensity, OVERCAST * (0.5 + 0.5 * dark), low * day) * (1 + day * (1 - this.sunVisible) * 0.08);
    sky.hemi.color.lerp(grey, cloud * 0.4);
    sky.hemi.color.lerp(WHITE, low * 0.5 * day);
    // mlha (lineární Fog): tady jen barva, dohled podle výšky kamery a `viewScale` nastavuje Game
    const f = scene.fog as THREE.Fog;
    f.color.copy(horizon);
    this.flash(sky, f.color);
    this.groundUniforms.uWetSky.value.copy(f.color);
    this.groundUniforms.uWetNight.value = night;
    // částice
    const amount = (n: number, v: number) => Math.round(n * Math.min(1, v * this.particleDensity));
    this.uniforms.uTime.value = this.t;
    (this.uniforms.uCam.value as THREE.Vector3).copy(cam);
    (this.uniforms.uWind.value as THREE.Vector2).copy(this.windDir).multiplyScalar(this.windNow * 0.6);
    (this.uniforms.uColor.value as THREE.Color).setScalar(0.75 - night * 0.45);
    (this.snowUniforms.uColor.value as THREE.Color).setScalar(0.97 - night * 0.35);
    const drops = amount(RAIN_N, rain), flakes = amount(SNOW_N, snow);
    this.rain.geometry.setDrawRange(0, drops * 2);
    this.snow.geometry.setDrawRange(0, flakes);
    this.rain.visible = this.enabled && !covered && drops > 100;
    this.snow.visible = this.enabled && !covered && flakes > 100;
    this.updateCabin(cam);
  }

  /** Střechy kolem kamery: mapa se plní jen za mokra, sněhu a srážek; v interiéru (`roofed` = false) neplatí. */
  readonly roofs = new RoofMap((x, z) => this.decks?.at(x, z) ?? null, (x, z, size) => this.decks?.near(x, z, size) ?? false);
  decks?: { at(x: number, z: number): number | null; near(x: number, z: number, size: number): boolean };
  roofed = true;
  private roofVersion = -1;
  private aheadT = 0;
  private roofOver(cam: THREE.Vector3): void {
    const { uRoof, uRoofAt } = this.groundUniforms, on = this.roofed && (this.p.rain > 0 || this.p.snow > 0 || this.wet > 0.001 || this.snowCover > 0);
    const ahead = this.uniforms.uAhead, step = Math.min(1, Math.max(0, this.t - this.aheadT) * 3);
    uRoofAt.value.set(cam.x, cam.z, on ? 1 : 0);
    this.aheadT = this.t;
    if (!on) { ahead.value = 0; return; }
    this.roofs.update(cam.x, cam.z);
    const edge = this.roofs.edge(cam.x, cam.z, cam.y);
    ahead.value += ((edge === null ? 0 : 4 + edge) - ahead.value) * step;
    if (ahead.value < 0.01) ahead.value = 0;
    if (this.roofs.ground(cam.x, cam.z)) putRoofNodes(this.roofs.nodes);
    this.groundUniforms.uRoofBase.value.set(this.roofs.base.x, this.roofs.base.y);
    if (!uRoof.value) {
      const t = uRoof.value = new THREE.DataTexture(this.roofs.data, SIZE, SIZE);
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter;
    }
    if (this.roofVersion !== this.roofs.version) { this.roofVersion = this.roofs.version; uRoof.value.needsUpdate = true; }
  }

  /** střechy deštníků u kamery (`PedRender.dryNear`), pod kterými se kapky nekreslí */
  get dry(): { spots: THREE.Vector4[]; count: THREE.IUniform<number> } { return { spots: this.uniforms.uDry.value as THREE.Vector4[], count: this.uniforms.uDryN as THREE.IUniform<number> }; }

  /** Vločky pro Ultra (render/UltraSnow.ts): běžné body, jejich pohyb a síla sněžení 0–1. */
  get flakes(): { points: THREE.Points; uniforms: Record<string, THREE.IUniform>; amount: number } {
    return { points: this.snow, uniforms: this.snowUniforms, amount: this.snow.geometry.drawRange.count / SNOW_N };
  }

  /** Suchý vnitřek vozu, ze kterého se kamera dívá; volej každý snímek až po posunutí vozů. Za jasna nic nepočítá. */
  private updateCabin(cam: THREE.Vector3): void {
    // sníh se v Ultra kreslí jinou vrstvou a tahle bývá skrytá, proto podle počtu vloček
    if (this.rain.visible || this.flakes.amount > 0) this.cabin.update(cam); else this.cabin.clear();
  }

  /** Move only the weather-particle and cloud origins for a low-resolution window view. */
  setViewCamera(cam: THREE.Vector3): void {
    (this.uniforms.uCam.value as THREE.Vector3).copy(cam);
    this.updateCabin(cam);
    const off = this.cloudOff ?? { x: 0, z: 0 };
    this.currentSky?.skyUniforms.uCloudCam.value &&
      (this.currentSky.skyUniforms.uCloudCam.value as THREE.Vector3).set(cam.x - off.x, Math.max(400, CLOUD_BASE - cam.y), cam.z - off.z);
  }

  /** záblesk: mraky, okolní světlo a mlha */
  private flash(sky: Sky, fog: THREE.Color): void {
    const u = sky.skyUniforms, s = this.strikeNow;
    const k = s && !this.calm ? flashAt(this.strikeT) : 0;
    u.uFlash.value = 0;
    if (!s || k <= 0) return;
    const power = k * flashPower(s.dist);
    u.uFlash.value = k * (0.12 + 0.5 * flashPower(s.dist));
    (u.uBolt.value as THREE.Vector4).set(Math.cos(s.az), Math.sin(s.az), k, s.seed);
    sky.hemi.intensity += power * (1.2 + sky.night);
    fog.lerp(FLASH, power * 0.35);
  }

  /** V živém režimu rozhoduje změřená pokrývka, ne vyhlazená vizualizace ani klimatická náhrada. */
  winterCover(requireReal: boolean): number {
    if (!this.enabled) return 0;
    if (this.sample && !this.forced && !this.scenario) return Math.min(1, this.sample.depth / 6);
    return !requireReal || this.forced || this.scenario ? this.snowCover : 0;
  }

  /** Historie pro zimní park. Pouze již načtené vzorky; žádný nový síťový dotaz. */
  snowHistory(requireReal = false): SnowHour[] {
    const out: SnowHour[] = [];
    if (this.sample && this.real && !this.forced && !this.scenario) {
      // UTC: při změně letního času nepřeskočíme ani nezopakujeme hodinu oblevy.
      const end = this.sample.t;
      for (let t = Math.max(end - SNOW_HISTORY_H * 3600, this.real.samples[0].t); t < end; ) {
        const next = Math.min(end, t + 3600);
        const sample = sampleAt(this.real, (t + next) / 2);
        // Mezery v měření nepřemosťujeme vymyšleným počasím.
        if (!sample) out.length = 0;
        else out.push({ hours: (next - t) / 3600, snow: Math.min(1, sample.snow / 2),
          rain: Math.min(1, sample.rain / 8), temp: sample.temp, cover: Math.min(1, sample.depth / 6) });
        t = next;
      }
      return out;
    }

    if (requireReal && !this.forced && !this.scenario) return out;
    const end = this.lastHour, from = Math.min(this.segs[0]?.start ?? end, this.forceHistory[0]?.from ?? end, this.scenario?.from ?? end);
    for (let t = Math.max(end - SNOW_HISTORY_H, from); t < end; ) {
      let next = Math.min(end, Math.floor(t) + 1);
      const scenario = this.scenario && t >= this.scenario.from ? this.scenario : null;
      const force = scenario ? undefined : this.forceHistory.find((f) => t >= f.from && t < f.until);
      if (!scenario) {
        if (force) next = Math.min(next, force.until);
        else next = Math.min(next, this.forceHistory.find((f) => f.from > t)?.from ?? Infinity);
      }
      if (!scenario && this.scenario && this.scenario.from > t) next = Math.min(next, this.scenario.from);
      const h = (t + next) / 2;
      if (scenario || force || (!requireReal && h >= (this.segs[0]?.start ?? end))) {
        const type = scenario?.type ?? force?.type;
        const p = type ? paramsAt([{ start: 0, type, dt: 0 }], 0) : paramsAt(this.segs, h);
        out.push({ hours: next - t, snow: p.snow, rain: p.rain, temp: this.climateTemp(h, p.cloud) });
      } else out.length = 0;
      t = next;
    }
    return out;
  }

  /** podíl dohledu, který nechá počasí: jasno 1, hustá mlha 0,04 (u země ~130 m), silný déšť ~0,45, sněžení ~0,4 */
  get viewScale(): number { return Math.max(0.035, (1 - this.p.fog * 0.96) * precipVis(this.p.rain, this.p.snow)); }
  /** přilnavost pro vozidla */
  get grip(): number { return roadGrip(this.wet, this.snowCover); }
  get label(): string { return weatherLabel(this.kind); }
  get icon(): string { return weatherIcon(this.kind, this.nightNow); }

  /** předpověď: kroky po stepH hodinách od hodiny `from` (u skutečného počasí dokud sahají data) */
  forecast(from: number, steps = 8, stepH = 3): { hour: number; type: WeatherKind; temp: number; icon: string }[] {
    this.ensure(from + steps * stepH);
    let list: { hour: number; type: WeatherKind; temp: number }[] = forecast(this.segs, from, steps, stepH, this.monthAt);
    if (this.sample && this.real) {
      const t0 = this.sample.t - this.lastHour * 3600;
      list = [];
      for (let i = 0; i < steps; i++) {
        const hour = from + i * stepH, s = sampleAt(this.real, t0 + hour * 3600);
        if (s) list.push({ hour, type: kindOf(s), temp: Math.round(s.temp) });
      }
    }
    return list.map((f) => ({ ...f, icon: weatherIcon(f.type, this.isNight(f.hour)) }));
  }

  serialize(): WeatherSave {
    const segs: number[] = [];
    for (const s of this.segs) segs.push(Math.round(s.start * 100) / 100, WEATHER_TYPES.indexOf(s.type), Math.round(s.dt * 10) / 10);
    return { seed: this._seed, segs, wet: Math.round(this.wet * 100) / 100, snowCover: Math.round(this.snowCover * 100) / 100 };
  }

  /** načte stav uložený v hodině `savedH` a dopočítá počasí do hodiny `h` */
  restore(d: WeatherSave, h: number, savedH: number): void {
    this.scenario = null;
    this.forced = null;
    this.forceHistory = [];
    this._seed = d.seed | 0;
    this.rnd = mulberry32(this._seed + Math.floor(h));
    this.segs = [];
    for (let i = 0; i + 2 < d.segs.length; i += 3) {
      const type = WEATHER_TYPES[d.segs[i + 1]];
      if (type) this.segs.push({ start: d.segs[i], type, dt: d.segs[i + 2] });
    }
    // save z jiného dne: sled musí pokrývat aktuální hodinu, jinak začne nové počasí
    if (!this.segs.length || this.segs[0].start > h || this.segs[this.segs.length - 1].start < h - 12) {
      this.segs = [];
      this.snap(h);
      return;
    }
    this.wet = d.wet;
    this.snowCover = d.snowCover;
    this.ensure(h);
    // mezi uložením a načtením silnice schly a sníh přibýval nebo tál (sled pokrývá nejvýš pár dní)
    const step = 0.25;
    for (let t = Math.max(savedH, this.segs[0].start); t < h; t += step) {
      this.setAt(t);
      stepSurface(this, this.p, this.temp, Math.min(step, h - t), this.sunElevationAt(t), this.windSpeed);
    }
    this.setAt(h);
    this.lastHour = h;
  }

  /** parametry a teplota podle sledu v hodině h, bez vyhlazení */
  private setAt(h: number): void {
    const { cloud, fog, rain, snow, wind, type } = paramsAt(this.segs, h);
    Object.assign(this.p, { cloud, fog, rain, snow, wind });
    this.type = this.kind = type;
    this.temp = this.climateTemp(h, cloud);
  }

  /** Pozdní první data: hned jen teplota, déšť a povrch doběhnou plynule. */
  snapRealTemp(now: number): boolean {
    if (this.holdReal || !usable(this.real, now)) return false;
    this.temp = sampleAt(this.real, now)!.temp;
    return true;
  }

  /** start hry ve skutečném počasí bez přechodu; false = data nejsou */
  snapReal(h: number, now: number): boolean {
    if (!usable(this.real, now)) return false;
    const s = this.sample = sampleAt(this.real, now)!;
    const { type, ...p } = this.realTarget(s);
    Object.assign(this.p, p);
    this.type = type;
    this.kind = kindOf(s);
    this.temp = s.temp;
    const ground = this.realSurface(now);
    this.wet = ground.wet;
    this.snowCover = ground.snowCover;
    this.lastHour = h;
    this.sunEase = 1;
    return true;
  }

  /** Skok kalendáře nepřetáčí předpověď po hodinách přes vynechané roky. */
  jumpCalendar(h: number, live: number | null): void {
    const scenarioType = this.scenario?.type ?? null;
    this.scenario = null;
    this.segs = [];
    this.forced = null;
    this.forceHistory = [];
    this.wet = this.snowCover = 0;
    this.snap(h);
    if (live !== null) this.snapReal(h, live);
    if (scenarioType) this.setScenario(scenarioType, h);
  }

  /** okamžité nastavení parametrů podle sledu (start hry bez přechodu) */
  snap(h: number): void {
    this.ensure(h);
    this.setAt(h);
    if (this.p.rain > 0.5) this.wet = 0.8;
    if (this.p.snow > 0.5) this.snowCover = 0.3;
    this.lastHour = h;
  }
}

/**
 * Doplní materiál země o mokrý lesk silnic a sněhovou pokrývku. Řetězí existující onBeforeCompile,
 * takže funguje i pro dlaždicové materiály terénu (volat před první kompilací).
 */
export function applyGroundWeather(mat: THREE.MeshStandardMaterial, u: Weather['groundUniforms'], includeSnow = true): void {
  const prev = mat.onBeforeCompile;
  const snowChunk = includeSnow ? `
  float green = smoothstep(0.02, 0.1, diffuseColor.g - diffuseColor.r);
#ifdef SEASON_GREEN
  // trávník v zimě zelený není, sníh na něm ale leží stejně
  green = max(green, max(seasonGreen, seasonTurf));
  // tmavý a málo sytý umělý trávník by jinak podle barvy platil za silnici, na které sníh drží hůř
  road *= 1.0 - seasonTurf;
#endif
  snowMask = snowHere * mix(0.55, 1.0, green) * (1.0 - road * 0.6);
#if defined(SEASON_GREEN) && defined(USE_ENVMAP)
  // Ultra: trávu zakryje už pár centimetrů sněhu, zelené ostrůvky pod ním nezůstanou
  snowMask = max(snowMask, max(seasonGreen, seasonTurf) * smoothstep(0.03, 0.4, snowHere));
  // Ultra: v lese prosvítá mezi sněhem hrabanka a kmeny, zasněžená stráň tak zdálky není holá pláň
  snowMask *= 1.0 - 0.38 * seasonWood;
#endif
#ifdef GROUND_SNOW
  if (snowHere > 0.0) GROUND_SNOW(diffuseColor.rgb, snowMask, snowHere);
#endif
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.88, 0.92), snowMask);` : '';
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    sh.uniforms.uWet = u.uWet;
    sh.uniforms.uSnowCover = u.uSnowCover;
    sh.uniforms.uWetSky = u.uWetSky;
    sh.uniforms.uWetNight = u.uWetNight;
    sh.uniforms.uRoof = u.uRoof;
    sh.uniforms.uRoofAt = u.uRoofAt;
    sh.uniforms.uRoofBase = u.uRoofBase;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uWet; uniform float uSnowCover; uniform float uWetNight; uniform vec3 uWetSky;
float wetMask = 0.0, wetPuddleMask = 0.0, puddleWet = 0.0, wetSurfaceClass = 0.0, snowMask = 0.0;
float bridgeWetClass = 0.0;
// mokro a sníh v místě: pod střechou je sucho (world/roofs.ts)
float wetHere = 0.0, snowHere = 0.0;
${roofGLSL}
${roofGroundGLSL}
float wetSurfaceHash(vec2 p) { p = fract(p * vec2(0.1031, 0.11369)); p += dot(p, p + 34.56); return fract(p.x * p.y); }
float wetBasinNoise(vec2 p) {
  vec2 cell = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wetSurfaceHash(cell), wetSurfaceHash(cell + vec2(1.0, 0.0)), f.x),
    mix(wetSurfaceHash(cell + vec2(0.0, 1.0)), wetSurfaceHash(cell + vec2(1.0)), f.x), f.y);
}
float wetPuddleCoverage(vec2 worldXZ) {
  // Stejná prohlubeň přes hranici sousedních jízdních pásů, kolejí a ploch.
  float field = 0.82 * wetBasinNoise(worldXZ * 0.36) + 0.18 * wetBasinNoise(worldXZ * 1.45 + vec2(17.0, 31.0));
  return smoothstep(0.59, 0.63, field);
}`)
      .replace('void main() {', `void main() {
  wetHere = uWet; snowHere = uSnowCover;
  if (uWet + uSnowCover > 0.001) {
    vec3 roofAt = cameraPosition - vViewPosition * mat3(viewMatrix);
#ifdef TERRAIN_SURFACE_WET
    float open = 1.0 - roofDryGround(roofAt.xz); // noční terén v Ultra nemá volnou texturu
#else
    float open = 1.0 - roofDry(roofAt);
#endif
    wetHere *= open; snowHere *= open;
  }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
{
  float road = 0.0;
  if (wetHere > 0.001 || snowHere > 0.0) {
#ifdef ROAD_WET_SURFACE
    road = step(0.1, roadWetClass);
    wetSurfaceClass = roadWetClass;
#else
    float lumW = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
    float sat = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)) - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
    road = (1.0 - smoothstep(0.1, 0.2, lumW)) * (1.0 - smoothstep(0.03, 0.08, sat));
#if defined(TERRAIN_SURFACE_WET)
    wetSurfaceClass = terrainWetClass;
#elif defined(BRIDGE_SURFACE_WET)
    wetSurfaceClass = bridgeWetClass;
#else
    float paved = (1.0 - smoothstep(0.3, 0.6, lumW)) * (1.0 - smoothstep(0.05, 0.12, sat));
    wetSurfaceClass = max(road, paved * 0.45);
#endif
#endif
  }
  if (wetHere > 0.001 && wetSurfaceClass > 0.001) {
    wetMask = wetHere * wetSurfaceClass;
#ifdef ROAD_WET_SURFACE
    wetPuddleMask = roadPuddle;
#elif defined(TERRAIN_SURFACE_WET) || defined(BRIDGE_SURFACE_WET)
    vec3 upView = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
    float grade = 1.0 - abs(dot(normalize(vNormal), upView));
    float flatness = 1.0 - smoothstep(0.02, 0.105, grade);
#ifdef TERRAIN_SURFACE_WET
    wetPuddleMask = wetPuddleCoverage(vWPos.xz) * flatness;
#else
    wetPuddleMask = wetPuddleCoverage(vBW.xz) * flatness;
#endif
#endif
    wetPuddleMask *= step(0.001, wetMask);
    float standingWater = smoothstep(0.04, 0.34, wetHere);
    puddleWet = wetPuddleMask * standingWater * wetSurfaceClass;
    // A continuous film darkens stone and asphalt; standing water is darker still.
    diffuseColor.rgb *= 1.0 - wetMask * 0.36 - puddleWet * 0.16;
    roughnessFactor = mix(roughnessFactor, 0.58, wetMask);
#ifdef USE_ENVMAP
    // Ultra: samotný odraz dělá zrcadlení v obraze (konec shaderu), tady zbývá lesk přímého světla
    roughnessFactor = mix(roughnessFactor, 0.35, wetMask);
    roughnessFactor = mix(roughnessFactor, 0.16, puddleWet);
#else
    roughnessFactor = mix(roughnessFactor, 0.12, puddleWet);
#endif
  }
${snowChunk}
}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if (puddleWet > 0.001) {
  vec3 wetUp = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  normal = normalize(mix(normal, wetUp, clamp(puddleWet * 0.92, 0.0, 0.92)));
}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
#ifndef USE_ENVMAP
  if (puddleWet > 0.001 && uWetNight < 0.99) {
    vec3 wetUp = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
    float grazing = 1.0 - clamp(abs(dot(wetUp, normalize(vViewPosition))), 0.0, 1.0);
    float fresnel = 0.02 + 0.98 * pow(grazing, 5.0);
    // Hladina přebírá barvu oblohy, nejsilněji v odlesku směrem k obzoru. Mimo kaluž jen tmavne film.
    totalEmissiveRadiance += uWetSky * fresnel * puddleWet * 0.64 * (1.0 - uWetNight);
  }
#endif
}
${nightOnly(`if (wetMask > 0.01 && uLampK.x + uLampK.y > 0.001) {
  vec2 delta = cameraPosition.xz - vLampP;
  vec2 towardEye = delta / max(0.01, length(delta));
  vec2 sourcePoint = vLampP - towardEye * 2.8;
  vec3 reflected = lampAt(sourcePoint);
  vec3 luma = vec3(0.2126, 0.7152, 0.0722);
  float source = dot(reflected, luma);
  if (source > 0.035) {
    float local = dot(lampAt(vLampP), luma);
    float along = smoothstep(0.003, 0.055, source - local);
    if (along > 0.0) {
      // Pruh leží na ose maxima světla. Na filmu je širší a slabší než v kaluži.
      vec2 across = vec2(towardEye.y, -towardEye.x) * mix(1.3, 0.72, wetPuddleMask);
      float left = dot(lampAt(sourcePoint - across), luma);
      float right = dot(lampAt(sourcePoint + across), luma);
      float stripe = smoothstep(0.001, 0.018, source - max(left, right));
      float grazing = 0.42 + 0.58 * pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 2.0);
      float breakup = 1.0;
#ifdef ROAD_WET_SURFACE
      int roadCode = int(vRoad.w + 0.5);
      bool cobble = ((roadCode >> 8) == 0 || (roadCode >> 8) == 1 || (roadCode >> 8) == 2 || (roadCode >> 8) == 3 || (roadCode >> 8) == 6)
        && (roadCode & 128) != 0;
      if (cobble) breakup = mix(0.55 + 0.45 * wetSurfaceHash(floor(vRW * 8.0)), 1.0, wetPuddleMask);
#endif
#ifdef BRIDGE_SURFACE_WET
      breakup = mix(0.55 + 0.45 * wetSurfaceHash(floor(vBW.xz * 8.0)), 1.0, wetPuddleMask);
#endif
      totalEmissiveRadiance += reflected * along * stripe * wetMask * mix(0.14, 0.63, wetPuddleMask) * grazing * breakup;
    }
  }
}`)}
`)
      .replace('#include <fog_fragment>', `#include <fog_fragment>
#if defined(USE_ENVMAP) && defined(OPAQUE)
// Ultra: podíl odrazu v záporné alfě (−16×), obraz do něj doplní UltraPipeline. Kaluž zrcadlí ostře, vlhký povrch rozmazaně a protáhle.
if (wetMask > 0.001) {
  float wetGrazing = 1.0 - saturate(dot(normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), normalize(vViewPosition)));
  float wetGrain = saturate(0.5 + 3.5 * dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)));
  float wetMirror = ${WET_FRESNEL('wetGrazing')} * max(puddleWet, wetMask * 0.62 * wetGrain) * (1.0 - snowMask);
#ifdef USE_FOG
  wetMirror *= 1.0 - fogFactor;
#endif
  gl_FragColor = vec4(gl_FragColor.rgb * (1.0 - wetMirror), -16.0 * wetMirror);
}
#endif`);
  };
  mat.needsUpdate = true;
}

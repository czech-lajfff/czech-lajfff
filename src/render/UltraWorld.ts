// Světlo a odlesky města v Ultra. Modul se stahuje spolu s UltraPipeline jen v Ultra (SceneView.ts).
import { Color, Fog, MathUtils, RGFormat, Vector2, Vector3, type PerspectiveCamera, type Scene, type WebGLRenderer } from 'three';
import { colorToScene } from './displaySpace';
import { airLook, clearFogNear } from './ultraAir';
import type { AirFrame } from './UltraPipeline';
import { CLOUD_NOISE, cloudTexture, type Sky } from '../world/Environment';
import { cloudIsles, sunCover } from './ultraClouds';
import { floodFill, ultraFlood } from '../world/floodlight';
import { lampUniforms } from '../world/lampLight';
import { applyUltraLight, blueHour, blueLate, duskUniform, lateUniform } from './ultraLight';
import { UltraShadows } from './UltraShadows';
import { UltraSnow } from './UltraSnow';
import type { UltraPart } from '../settings/graphicsParts';
import type { Weather } from '../city/Weather';
import { SkyReflections, type ReflectionState } from './SkyReflections';

export interface UltraWorldState extends ReflectionState {
  /** 0–1 zatažená obloha nebo srážky */
  gloom: number;
  /** síla deště 0–1 (kroužky na kalužích) */
  rain: number;
  /** hodina 0–24 (zhasínání reflektorů) */
  hour: number;
  /** kalendářní den (Hrad na Nový rok nezhasíná) */
  month: number;
  day: number;
  /** výška země pod kamerou */
  ground: number;
  /** síla sněžení a sníh na zemi 0–1 */
  snowfall: number; snow: number;
  /** metry silničního tunelu mezi kamerou a ústím, na které hledí: opar začíná až za ním */
  tunnel?: number;
}
export interface UltraWorldContext { scene: Scene; camera: PerspectiveCamera; sky: Sky; weather: Weather; state: () => UltraWorldState }

export class UltraWorld {
  readonly reflections: SkyReflections;
  readonly shadows: UltraShadows;
  readonly snow: UltraSnow;

  private readonly frame: AirFrame = { look: airLook(30, 0), sunDir: new Vector3(), sunLight: new Color(), skyLight: new Color(), glow: new Color(), glowDir: new Vector3(), ground: 0, rain: 0, tunnel: 0, shadows: null };

  /** vzor mraků s hladinou ostrůvků; malé osamělé mraky jsou podle ní řídké a roztřepené */
  private readonly islesData = cloudIsles(CLOUD_NOISE);
  private readonly isles = cloudTexture(this.islesData, RGFormat);
  private readonly sunCover = sunCover(CLOUD_NOISE, this.islesData);
  private off: readonly UltraPart[] = [];
  private enabled = false;
  private readonly grey = new Color();
  private readonly fill = new Color();
  private readonly size = new Vector2();

  constructor(private renderer: WebGLRenderer, private ctx: UltraWorldContext) {
    ctx.sky.skyUniforms.uCloudIsles.value = this.isles; // odlesky kreslí oblohu hned při vzniku
    this.reflections = new SkyReflections(renderer, ctx.sky);
    this.shadows = new UltraShadows(ctx.scene, ctx.sky);
    this.snow = new UltraSnow(ctx.scene, ctx.weather);
  }

  /** přeloží shadery města v podobě pro Ultra; obraz se mezitím kreslí postaru, proto se scéna hned vrátí */
  prepare(): Promise<unknown> {
    const { scene, camera } = this.ctx;
    this.enable();
    this.shadows.update(camera);
    try { return this.renderer.compileAsync(scene, camera); } finally { this.enabled = false; this.syncSun(); scene.environment = null; this.shadows.remove(); this.snow.remove(); this.ctx.sky.setUltra(false); }
  }

  /** pozastaví kaskádové stíny po dobu úvodní obrazovky, světla ale zůstanou připojená kvůli klíči programů */
  setTitleLayers(on: boolean): void { this.shadows.setSuspended(on); }

  /** vypnuté prvky nastavení; podrobné stíny přidají nebo uberou světla, shadery města se proto při změně přeloží */
  setParts(off: readonly UltraPart[]): void {
    this.off = off;
    this.ctx.sky.skyUniforms.uDeepClouds.value = off.includes('clouds') ? 0 : 1;
    if (this.enabled) this.place();
    this.syncSun();
  }

  /** přímé světlo slábne s kotoučem, jak zachází za nakreslený mrak; ploché mraky a ostatní úrovně nechávají výpočet v počasí */
  private syncSun(): void {
    const w = this.ctx.weather;
    if (this.enabled && !this.off.includes('clouds')) w.sunCover = this.sunCover;
    else if (w.sunCover === this.sunCover) w.sunCover = null;
  }

  private place(): void {
    if (this.off.includes('fineShadows')) this.shadows.remove(); else this.shadows.add();
    if (this.off.includes('snow')) this.snow.remove(); else this.snow.add();
  }

  enable(): void {
    this.ctx.scene.environment = this.reflections.texture;
    this.enabled = true;
    this.place();
    this.syncSun();
    this.ctx.sky.setUltra(true);
  }

  /** jas povrchu s odrazivostí 0,5 ve světle oblohy bez Slunce a lamp */
  get ambient(): number {
    const { color: c, intensity } = this.ctx.sky.hemi;
    return (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) * intensity * 0.5 / Math.PI;
  }

  /** každý snímek před kreslením města */
  update(): void {
    const { sky, state } = this.ctx, s = state(), u = sky.skyUniforms;
    u.uBlue.value = this.blue;
    u.uBlueLate.value = lateUniform.value = blueLate(this.elevation);
    duskUniform.value = this.blue * lateUniform.value;
    u.uCityGlow.value = sky.night * s.snow * (0.35 + 0.65 * s.gloom) * (1 - 0.6 * this.blue);
    this.reflections.update(s);
    if (!this.off.includes('fineShadows')) this.shadows.update(this.ctx.camera);
  }

  private get elevation(): number { return MathUtils.radToDeg(Math.asin(MathUtils.clamp(this.ctx.sky.sunDir.y, -1, 1))); }
  /** modrá hodina 0–1 */
  private get blue(): number { return blueHour(this.elevation); }

  /** světla pro jeden snímek Ultra; vrácená funkce je vrátí */
  light(): () => void {
    const { sky, state } = this.ctx, s = state();
    const restore = applyUltraLight(sky.sun, sky.hemi, s.sunVisible * (1 - sky.night), 1 - MathUtils.smoothstep(sky.sunDir.y, 0.12, 0.42), s.sunVisible, s.snow, this.blue, floodFill(this.ctx.camera.position.x, this.ctx.camera.position.z, this.blue, this.fill));
    // na mostě je zem pod kamerou mostovka, ne dno řeky
    const flakes = this.off.includes('snow') ? () => {} : this.snow.swap(this.ctx.camera, sky.hemi, s.height < 16 ? this.ctx.camera.position.y - 1.7 : s.ground, this.renderer.getDrawingBufferSize(this.size).y, sky.night * (1 - this.blue));
    const flood = ultraFlood(s.hour, s.month, s.day, this.blue), fog = this.ctx.scene.fog, near = fog instanceof Fog ? fog.near : 0;
    if (fog instanceof Fog) fog.near = clearFogNear(near, fog.far, this.elevation, s.gloom);
    lampUniforms.uLampK.value.z = 1;
    return () => { lampUniforms.uLampK.value.z = 0; if (fog instanceof Fog) fog.near = near; flood(); flakes(); restore(); };
  }

  /** vzduch a barevné ladění; volá se s upravenými světly (`light`) */
  air(): AirFrame {
    const { sky, state } = this.ctx, s = state(), frame = this.frame;
    const { elevation } = this;
    frame.look = airLook(elevation, s.gloom, s.snowfall, s.snow);
    frame.tunnel = s.tunnel ?? 0;
    frame.ground = s.ground;
    frame.rain = s.rain;
    frame.sunDir.copy(sky.lightDir);
    frame.sunLight.copy(sky.sun.color).multiplyScalar(sky.sun.intensity * (1 - sky.night) / Math.PI);
    // opar má barvu obzoru, dole ho přibarví světlo odražené od města
    frame.skyLight.copy((sky.skyUniforms.uHorizon.value as Color));
    colorToScene(frame.skyLight).multiplyScalar(0.8 * (1 - 0.45 * this.blue));
    // Nízké Slunce barví jen vzduch ve svém směru; na ostatní strany je opar skoro šedý, jinak by celý obraz zrůžověl.
    const low = 1 - MathUtils.smoothstep(Math.abs(elevation - 1), 5, 14), c = frame.skyLight, grey = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    frame.glow.copy(c).multiply(sky.skyUniforms.uGlow.value as Color).multiplyScalar(0.9 * low);
    frame.glowDir.copy(sky.sunDir);
    c.lerp(this.grey.setRGB(grey * 0.95, grey, grey * 1.08), 0.55 * low);
    frame.shadows = !this.off.includes('fineShadows') && !this.shadows.isSuspended && sky.sun.castShadow && sky.sun.shadow.intensity > 0.5 && sky.sun.intensity > 0 ? [sky.sun, this.shadows.distant] : null;
    return frame;
  }

  dispose(): void {
    this.enabled = false;
    this.syncSun();
    this.ctx.scene.environment = null;
    this.ctx.sky.setUltra(false);
    this.reflections.dispose();
    this.shadows.dispose();
    this.snow.dispose();
    this.ctx.sky.skyUniforms.uCloudIsles.value = null;
    this.isles.dispose();
  }
}

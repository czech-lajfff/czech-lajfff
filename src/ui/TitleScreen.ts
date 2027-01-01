import { trail } from '../core/trail';
import { showPrivacy } from './Privacy';
import * as THREE from 'three';
import type { Game } from '../core/Game';
import { CLOUD_BASE } from '../city/clouds';
import { links } from '../core/links';
import { TitleIdle, titleClock } from './titleIdle';
import { reuseTitleMirror } from '../world/ultra/water/titleMirror';
import { getLanguage, t, type TKey } from '../i18n';
import { shouldPlayHourlyBell } from '../audio/titleAmbienceLogic';
import { modeEntry, modeHref, type sessionMode } from '../core/gameMode';
import { modeAction, modes, orbit, type TitleMode } from './titleModes';
import { titleFooterLinks, titleGridIndex } from './titleMenuLogic';
import { HeroBriefing } from './HeroBriefing';
import { bindTitleHelp } from './titleHelp';
import {
  TITLE_FLIGHT_DURATION_MS, titleFlightAllowed, titleFlightPosition, titleFlightProgress, titlePanoramaHeight,
} from './titleTransition';
import { version } from '../../package.json';
import { TITLE_FOCUS, titleDrawReady } from '../core/titleScene';
import { StepRunner } from '../city/ultra/ultraMarket';
import { uploadSteps } from '../render/uploadSteps';
import { drawnGeometries } from '../render/drawnGeometries';
import { pumpArrayUploads } from '../render/arrayUpload';
import { uploadBudget } from '../core/uploadBudget';
import { ultraMode } from '../render/ultraMode';
import './title.css';

interface PlayerStart {
  x: number;
  z: number;
  heading: number;
  height?: number;
  /** sklon kamery na konci přeletu (rad); bez něj výchozí */
  pitch?: number;
}

interface CameraPose {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
}

export interface TitleScreenHandle {
  close(): void;
  flyToPlayer(start: PlayerStart): Promise<void>;
}

function label<K extends keyof HTMLElementTagNameMap>(tag: K, key: TKey) {
  const el = document.createElement(tag);
  el.dataset.i18n = key;
  el.textContent = t(key);
  return el;
}

/** Rozšíří stávající načítací panel; nastavení, vzhled i licence sdílí stejné ovládací prvky. */
export function showTitle(g: Game, activeMode: ReturnType<typeof sessionMode>): TitleScreenHandle {
  const root = document.querySelector<HTMLElement>('#loading')!;
  const panel = root.querySelector<HTMLElement>('.loading-inner')!;
  const start = panel.querySelector<HTMLElement>('#start-btn')!;
  root.classList.add('title-ready');
  trail.add('title');
  const modeName = label('span', activeMode === 'god' ? 'title.god' : activeMode === 'sports' ? 'title.sports' : 'title.real');
  modeName.className = 'title-kicker';
  panel.prepend(modeName);
  const alpha = document.createElement('p');
  alpha.className = 'title-alpha';
  alpha.append(label('strong', 'title.alpha'), ' ', label('span', 'title.warning'));
  panel.querySelector('.sub')!.after(alpha);
  const controls = document.createElement('div');
  controls.className = 'title-controls';
  const settings = panel.querySelector('#settings-btn')!;
  settings.before(controls);
  const list = document.createElement('div');
  list.className = 'title-list';
  list.id = 'title-modes';
  list.setAttribute('role', 'group');
  const info = document.createElement('p');
  info.setAttribute('role','status');
  info.hidden = true;
  const heroBriefing = new HeroBriefing();
  // hratelné režimy jsou stále na očích, připravované se rozbalí až na vyžádání
  const planned = document.createElement('div');
  planned.className = 'title-planned';
  planned.id = 'title-planned';
  planned.setAttribute('role', 'group');
  planned.hidden = true;
  const plannedBtn = label('button', 'title.planned');
  plannedBtn.id = 'title-planned-button';
  plannedBtn.type = 'button';
  plannedBtn.setAttribute('aria-controls', planned.id);
  plannedBtn.setAttribute('aria-expanded', 'false');
  planned.setAttribute('aria-labelledby', plannedBtn.id);
  plannedBtn.onclick = () => {
    planned.hidden = !planned.hidden;
    plannedBtn.setAttribute('aria-expanded', String(!planned.hidden));
    if (planned.hidden) info.hidden = true;
  };
  for (const mode of modes) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'title-card';
    const icon = modeIcon(mode);
    icon.classList.add('title-card-icon');
    const copy = document.createElement('span');
    copy.className = 'title-card-copy';
    copy.append(label('span', mode.label), label('span', mode.detail));
    copy.children[0].classList.add('title-card-name');
    copy.children[1].classList.add('title-card-detail');
    row.append(icon, copy, label('small', mode.state));
    row.lastElementChild!.classList.add('title-card-state');
    row.dataset.mode = mode.id;
    const unavailable = mode.state !== 'title.available';
    // Karta Péráka otevírá náhled, i když samotný režim zatím není dostupný.
    row.setAttribute('aria-disabled', String(unavailable && mode.id !== 'hero'));
    row.classList.toggle('is-current', mode.id === activeMode);
    if (mode.id === activeMode && !unavailable) row.setAttribute('aria-current', 'true');
    row.onclick = () => {
      const action = modeAction(mode, activeMode);
      if (action === 'briefing') heroBriefing.open(row);
      else if (action === 'notice') { info.dataset.i18n = mode.detail; info.textContent = t(mode.detail); info.hidden = false; }
      else if (action === 'focus-start') { toggle(false); start.focus(); }
      else if (action === 'switch-session') g.god.switchSession(false);
      else location.assign(modeHref(location.href, modeEntry(mode.id)));
    };
    (unavailable ? planned : list).append(row);
  }
  list.append(plannedBtn, planned, info);
  list.addEventListener('keydown', (e) => {
    // každá skupina je vlastní mřížka; mezi nimi se přechází klávesou Tab
    const grid = (document.activeElement as HTMLElement).closest<HTMLElement>('.title-planned, .title-list')!;
    const cards = [...grid.querySelectorAll<HTMLButtonElement>(':scope > .title-card')];
    const current = cards.indexOf(document.activeElement as HTMLButtonElement);
    if (current < 0) return;
    const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length;
    const next = titleGridIndex(current, e.key, cards.length, columns);
    if (next === null) return;
    e.preventDefault();
    e.stopPropagation();
    cards[next].focus();
  });
  const modesBtn = label('button', 'title.modes');
  modesBtn.id = 'title-modes-button';
  modesBtn.setAttribute('aria-controls', list.id);
  list.setAttribute('aria-labelledby', modesBtn.id);
  function toggle(open: boolean) {
    list.hidden = !open;
    modesBtn.setAttribute('aria-expanded', String(open));
    if (open) list.querySelector('button')?.focus();
  }
  toggle(true);
  modesBtn.onclick = () => toggle(list.hidden);
  root.onkeydown = e => {
    if (e.key === 'Escape' && !list.hidden) { toggle(false); modesBtn.focus(); }
  };
  controls.append(modesBtn,list,settings,panel.querySelector('#look-btn')!);
  const credits = panel.querySelector<HTMLElement>('.credits')!;
  const help = document.createElement('p');
  const releaseHelp = bindTitleHelp(help, g);
  credits.before(help);
  function disclosure(key: TKey, body: HTMLElement, id: string) {
    body.id = id;
    body.hidden = true;
    const button = label('button', key);
    button.setAttribute('aria-controls', id);
    button.setAttribute('aria-expanded', 'false');
    button.onclick = () => {
      body.hidden = !body.hidden;
      button.setAttribute('aria-expanded', String(!body.hidden));
    };
    controls.append(button);
  }
  disclosure('menu.help', help, 'title-help');
  const creditsPanel = document.createElement('div');
  const authors = document.createElement('div');
  authors.dataset.i18nHtml = 'credits.authors';
  authors.innerHTML = t('credits.authors');
  const licences = document.createElement('p');
  licences.className = 'title-licences';
  credits.before(creditsPanel);
  creditsPanel.append(credits, authors, licences);
  for (const file of ['data/LICENSE-DATA.md', 'THIRD_PARTY_LICENSES.md']) {
    const link = document.createElement('a');
    link.href = './' + file;
    link.textContent = file.split('/').pop()!;
    link.target = '_blank';
    link.rel = 'noopener';
    if (licences.childElementCount) licences.append(' · ');
    licences.append(link);
  }
  disclosure('title.credits', creditsPanel, 'title-credits');
  // zdroje rozbalené už při načítání zůstanou rozbalené i na úvodní obrazovce
  if (panel.querySelector('.loading-sources details[open]')) controls.querySelector<HTMLButtonElement>('[aria-controls="title-credits"]')!.click();
  const privacy = label('button', 'privacy.title');
  privacy.id = 'title-privacy';
  privacy.onclick = showPrivacy;
  const report = label('a', 'report.button');
  report.className = 'title-report';
  report.href = links.bug;
  report.target = '_blank';
  report.rel = 'noopener';
  controls.append(privacy, report);
  const footer = root.appendChild(document.createElement('footer'));
  const versionLabel = document.createElement('span');
  versionLabel.className = 'title-version';
  versionLabel.textContent = 'v' + version;
  footer.append(versionLabel);
  for (const link of titleFooterLinks(links, location.href)) {
    const a = document.createElement('a');
    a.href = link.href; a.target = '_blank'; a.rel = 'noopener';
    if (link.key === 'repo') a.append(githubIcon());
    else a.classList.add('title-site-link');
    // data-i18n na vnitřním spanu: applyI18n přepíše jen text, ikonu v odkazu nechá.
    a.append(label('span', link.key === 'repo' ? 'title.repo' : 'title.site'));
    footer.append(a);
  }

  g.city.start();
  g.beginTitleStream();
  const restoreLayers = g.titleLayers();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let last = 0, seconds = 0, activeAt = performance.now();
  let titleAudioStarted = false, lastAudioAt = 0;
  let previousAudioTime: number | null = null;
  const activateTitleAudio = () => {
    if (titleAudioStarted) return;
    titleAudioStarted = true;
    g.time.update(0);
    previousAudioTime = g.time.abs;
    g.audio.resume();
    // The existing CityLife/Ambience mixer uses this panorama's altitude, live weather and fauna calendar.
    // Keep its distant bed below the in-game level; both mixers then continue through Game.start().
    g.audio.setAmbient(0.035);
  };
  const onVisibilityChange = () => {
    if (!titleAudioStarted) return;
    if (document.hidden) {
      previousAudioTime = null;
      g.audio.suspend();
    } else g.audio.resume();
  };
  root.addEventListener('pointerdown', activateTitleAudio);
  // Keep a click fallback for assistive/virtual clicks; pointerdown above unlocks WebAudio during a physical gesture.
  root.addEventListener('click', activateTitleAudio);
  root.addEventListener('keydown', activateTitleAudio);
  // Keep this listener after the title is removed: the same AudioContext and ambience continue in-game.
  document.addEventListener('visibilitychange', onVisibilityChange);
  const idle = new TitleIdle();
  let currentSettings = g.settings, language = getLanguage();
  const wake = () => { activeAt = performance.now(); };
  const orbiting = () => g.settings.quality === 'ultra' && !reduced.matches;
  const wakeUltra = () => { if (orbiting()) wake(); };
  const refresh = () => { wakeUltra(); idle.reset(); };
  root.addEventListener('pointermove', wake);
  root.addEventListener('keydown', wake);
  const inputs = ['pointermove', 'pointerdown', 'touchstart', 'keydown', 'wheel'] as const;
  for (const event of inputs) window.addEventListener(event, wakeUltra, { capture: true, passive: true });
  window.addEventListener('resize', refresh);
  document.addEventListener('visibilitychange', refresh);
  reduced.addEventListener('change', refresh);
  // Direct ?mode= starts use the same panorama, even though the menu itself is hidden.
  renderTitleFrame(g, seconds, 0);
  g.renderer.setAnimationLoop(now => {
    if (g.crashIfContextLost()) return;
    if (document.hidden) return;
    if (currentSettings !== g.settings || language !== getLanguage()) {
      currentSettings = g.settings;
      language = getLanguage();
      refresh();
    }
    const orbitUltra = orbiting();
    const age = now - activeAt;
    if (now-last < (!orbitUltra && age > 30000 ? 150 : 32)) return;
    if (orbitUltra && age >= 30000) g.updateTitleStream(now);
    const step = orbitUltra ? idle.step(age, g.world.visualRevision) : { speed: 1, reuse: false };
    const dt = last ? Math.min((now-last)/1000, 0.25) : 0;
    last = now;
    if (step) {
      if (titleFlightAllowed(currentSettings.quality, reduced.matches)) seconds += dt * step.speed;
      if (step.reuse) reuseTitleMirror.add(g.camera);
      try { renderTitleFrame(g, seconds, dt); } finally { reuseTitleMirror.delete(g.camera); }
    }
    if (!step?.speed) trail.rest();
    if (titleAudioStarted && (step || now - lastAudioAt >= 1000)) {
      lastAudioAt = now;
      const currentAudioTime = titleClock(g.time, !!step);
      if (shouldPlayHourlyBell(previousAudioTime, currentAudioTime)) g.audio.distantHourBell();
      previousAudioTime = currentAudioTime;
    }
  });
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    releaseHelp();
    heroBriefing.dispose();
    root.removeEventListener('pointermove', wake);
    root.removeEventListener('keydown', wake);
    for (const event of inputs) window.removeEventListener(event, wakeUltra, true);
    window.removeEventListener('resize', refresh);
    document.removeEventListener('visibilitychange', refresh);
    reduced.removeEventListener('change', refresh);
    root.removeEventListener('pointerdown', activateTitleAudio);
    root.removeEventListener('click', activateTitleAudio);
    root.removeEventListener('keydown', activateTitleAudio);
    g.renderer.setAnimationLoop(null);
    stopTitleUpload();
    g.endTitleStream();
    restoreLayers();
  };
  return {
    close,
    flyToPlayer: (start) => animateCamera(g, playerCameraPose(g, start), root, g.player.avatar.root),
  };
}

/** Invertocat podle pravidel GitHubu pro odkaz na vlastní projekt; v barvě textu, beze změny tvaru. */
const GITHUB_ICON = 'M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z';

function svgPath(d: string, className?: string): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', className ? '0 0 16 16' : '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  if (className) svg.classList.add(className);
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}

function githubIcon(): SVGSVGElement { return svgPath(GITHUB_ICON, 'title-repo-icon'); }

/** Jednoduché vlastní obrysové piktogramy, bez stažených značek či písem. */
function modeIcon(mode: TitleMode): SVGSVGElement {
  return svgPath(mode.icon);
}

/** Animate the pause-menu return before navigating back to the title screen. */
export function flyToPanorama(g: Game): Promise<void> {
  if (!g.outdoors) {
    // Interieurs and metro use their own scene. Begin the return from the last safe outdoor city position.
    const anchor = g.cityPos;
    const outside = playerCameraPose(g, { x: anchor.x, z: anchor.z, heading: g.rig.yaw });
    g.camera.position.copy(outside.position);
    g.camera.quaternion.copy(outside.quaternion);
  }
  const source = captureCamera(g.camera);
  const target = panoramaPose(g, 0);
  g.camera.position.copy(source.position);
  g.camera.quaternion.copy(source.quaternion);
  g.camera.updateMatrixWorld();
  return animateCamera(g, target, null, null);
}

/** Samostatný snímek panoramatu; stejnou dráhu měří rozpočtový test. */
export function renderTitleFrame(g: Game, seconds: number, dt: number): void {
  const pose = panoramaPose(g, seconds);
  g.camera.position.copy(pose.position);
  g.camera.quaternion.copy(pose.quaternion);
  g.updateTitleStream();
  renderSceneFrame(g, dt);
}

function panoramaPose(g: Game, seconds: number): CameraPose {
  const { x, z } = orbit(seconds);
  const ground = g.terrain.heightAt(x, z);
  const agl = Math.min(titlePanoramaHeight(g.city.weather.p.fog, g.city.weather.p.cloud), Math.max(20, CLOUD_BASE - ground - 120));
  const camera = g.camera;
  camera.position.set(x, ground + agl, z);
  camera.lookAt(TITLE_FOCUS.x, 10, TITLE_FOCUS.z);
  camera.updateMatrixWorld();
  return captureCamera(camera);
}

export function playerCameraPose(g: Game, start: PlayerStart): CameraPose {
  const camera = g.camera;
  const panorama = captureCamera(camera);
  g.input.endFrame();
  g.player.spawn(start.x, start.z, start.heading, start.height);
  g.rig.yaw = start.heading;
  if (start.pitch !== undefined) g.rig.pitch = start.pitch;
  g.rig.target.copy(g.player.pos);
  g.rig.snap();
  g.rig.update(0);
  const player = captureCamera(camera);
  g.rig.clearLens();
  camera.position.copy(panorama.position);
  camera.quaternion.copy(panorama.quaternion);
  camera.updateMatrixWorld();
  return player;
}

function captureCamera(camera: THREE.PerspectiveCamera): CameraPose {
  return { position: camera.position.clone(), quaternion: camera.quaternion.clone() };
}

function animateCamera(g: Game, to: CameraPose, root: HTMLElement | null, reveal?: THREE.Object3D | null): Promise<void> {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!titleFlightAllowed(g.settings.quality, reduced)) return Promise.resolve();

  const from = captureCamera(g.camera);
  const begin = performance.now();
  let last = begin;
  let finished = false;
  return new Promise(resolve => {
    const skip = label('button', 'title.skipFlight');
    skip.type = 'button';
    g.titleFlight = true;
    trail.add('flight');
    skip.id = 'title-flight-skip';
    skip.className = 'title-flight-skip';
    skip.setAttribute('aria-label', t('title.skipFlight'));
    document.body.append(skip);
    root?.classList.add('title-flight');

    const cleanup = () => {
      window.removeEventListener('keydown', stopEvent, true);
      window.removeEventListener('pointerdown', stopEvent, true);
      window.removeEventListener('touchstart', stopEvent, true);
      earlyBuffers?.return(); earlyBuffers = undefined;
      g.titleFlight = false;
      skip.remove();
      root?.classList.remove('title-flight');
    };
    const apply = (elapsed: number) => {
      const progress = titleFlightProgress(elapsed, TITLE_FLIGHT_DURATION_MS);
      const p = titleFlightPosition(from.position, to.position, progress);
      const surface = g.collision.groundAt(p.x, p.z, p.y);
      const floor = surface.water ? Math.max(surface.y + 0.6, surface.level + 0.35) : surface.y + 0.6;
      p.y = Math.max(p.y, floor + 24 * (1 - progress) ** 2);
      g.camera.position.set(p.x, p.y, p.z);
      g.camera.quaternion.slerpQuaternions(from.quaternion, to.quaternion, progress);
      if (reveal && progress >= 0.82) reveal.visible = true;
      g.camera.updateMatrixWorld();
    };
    const finish = (renderFinal: boolean) => {
      if (finished) return;
      finished = true;
      if (renderFinal) {
        apply(TITLE_FLIGHT_DURATION_MS);
        renderSceneFrame(g, 0);
      }
      cleanup();
      g.renderer.setAnimationLoop(null);
      g.input.endFrame();
      resolve();
    };
    function stopEvent(event: Event): void {
      event.preventDefault();
      event.stopImmediatePropagation();
      finish(true);
    }
    skip.addEventListener('click', stopEvent);
    window.addEventListener('keydown', stopEvent, true);
    window.addEventListener('pointerdown', stopEvent, true);
    window.addEventListener('touchstart', stopEvent, { capture: true, passive: false });

    g.renderer.setAnimationLoop(now => {
      if (g.crashIfContextLost()) return;
      const elapsed = Math.max(0, now - begin);
      const dt = Math.min((now - last) / 1000, 0.25);
      last = now;
      apply(elapsed);
      renderSceneFrame(g, dt);
      if (elapsed >= TITLE_FLIGHT_DURATION_MS) finish(false);
    });
  });
}

let titleUploadWaitAt = 0;
let earlyBuffers: ReturnType<typeof uploadSteps> | undefined;
/** nahrání geometrie před prvním snímkem v Ultra: null = ještě nezačalo */
let titleUpload: 'running' | 'done' | null = null;
let stopTitleUpload = (): void => {};

/** Ultra: geometrii prvního snímku pošle kartě po částech (dřív ~130 MB v jediné úloze, #1712). true = lze kreslit. */
function titleGeometryReady(g: Game, camera: THREE.Camera): boolean {
  if (g.titleFrameAt || !g.view.ultra || titleUpload === 'done') return true;
  // Hrát dřív, než je nahráno: přelet (2,4 s) by stál na místě; zbytek pošle první snímek naráz jako dřív
  if (g.titleFlight) { stopTitleUpload(); return true; }
  if (!titleUpload) {
    titleUpload = 'running';
    // po přerušení nebo chybě se kreslí tak jako tak, zbytek nahraje three.js
    const runner = new StepRunner(), steps = uploadSteps(g.renderer, drawnGeometries(g.scene, camera));
    const done = (): void => { titleUpload = 'done'; };
    stopTitleUpload = () => { if (titleUpload !== 'running') return; runner.pause(); steps.return(); };
    runner.run(steps, done, done);
  }
  return false;
}

function renderSceneFrame(g: Game, dt: number): void {
  // Game.frame na úvodní obrazovce neběží; bez pumpy by pole Ultra čekala na Start a ultraMode.loading by zůstalo
  uploadBudget.frame(performance.now());
  pumpArrayUploads();
  ultraMode.update();
  const camera = g.camera;
  const height = Math.max(0, camera.position.y - g.terrain.heightAt(camera.position.x, camera.position.z));
  g.time.update(dt);
  g.sky.update(g.time.dayFraction, camera.position, camera.position, g.city.solar(), g.city.moon(), height);
  g.city.update(dt, false, true);
  g.updateTitleLife(dt);
  g.applyViewLighting(camera, g.time.hours, dt);
  g.titleLod();
  if (!titleUploadWaitAt) titleUploadWaitAt = performance.now();
  // Čekat jen před prvním snímkem. Pozdější nahrávání (přehled, záplaty) kreslení nezastaví: textura se vymění až po dokončení.
  if (!g.titleFrameAt && !titleDrawReady(g.terrain.uploading, g.terrain.patching, performance.now() - titleUploadWaitAt)) {
    if (g.settings.quality === 'medium') {
      // Jeden celý atribut za snímek. Na první kreslení se nečeká, zbytek nahraje three.js.
      earlyBuffers ??= uploadSteps(g.renderer, drawnGeometries(g.scene, camera), [], true);
      earlyBuffers.next();
    }
    return;
  }
  if (earlyBuffers) { earlyBuffers.return(); earlyBuffers = undefined; }
  if (!titleGeometryReady(g, camera)) return;
  g.titleFrameAt = performance.now();
  trail.frame(g.titleFrameAt);
  g.view.render(g.scene, camera);
  // až po vykreslení: ztráta během prvního snímku hlásí 0
  g.titleFrames++;
}

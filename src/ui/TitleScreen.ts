import { trail } from '../core/trail';
import { showPrivacy } from './Privacy';
import * as THREE from 'three';
import type { Game } from '../core/Game';
import { CLOUD_BASE } from '../city/clouds';
import { links } from '../core/links';
import { TitleIdle, titleClock } from './titleIdle';
import { reuseTitleMirror } from '../world/ultra/water/titleMirror';
import { getLanguage, onLanguageChange, t, type TKey } from '../i18n';
import { shouldPlayHourlyBell } from '../audio/titleAmbienceLogic';
import { modeEntry, modeHref, type sessionMode } from '../core/gameMode';
import { modeAction, modes, orbit, type TitleMode } from './titleModes';
import { titleFooterLinks, titleGridIndex } from './titleMenuLogic';
import { HeroBriefing } from './HeroBriefing';
import { bindTitleHelp } from './titleHelp';
import {
  TITLE_FLIGHT_DURATION_MS, titleFlightAllowed, titleFlightPosition, titleFlightProgress, titlePanoramaHeight,
} from './titleTransition';
import { inspectSave } from '../save/Save';
import { savedDateText, savedMoment } from '../save/saveTime';
import { checkSlot } from '../save/saveGuard';
import { streetAt } from './HudContext';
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

const cardImages = new Map<string, HTMLImageElement>();

/** Rozšíří stávající načítací panel; nastavení, vzhled i licence sdílí stejné ovládací prvky. */
export function showTitle(g: Game, activeMode: ReturnType<typeof sessionMode>,
  parked?: { confirmModeChange(proceed: () => void): void }): TitleScreenHandle {
  const root = document.querySelector<HTMLElement>('#loading')!;
  const panel = root.querySelector<HTMLElement>('.loading-inner')!;
  const start = panel.querySelector<HTMLElement>('#start-btn')!;
  const header = panel.querySelector('.loading-header');
  if (header) {
    panel.prepend(header.querySelector('h1')!);
    panel.append(header.querySelector('#lang-switch')!);
  }
  root.classList.add('title-ready');
  trail.add('title');
  const settings = panel.querySelector<HTMLElement>('#settings-btn')!;
  const look = panel.querySelector<HTMLElement>('#look-btn')!;
  look.dataset.i18n = 'title.appearance';
  look.textContent = t('title.appearance');
  const controls = document.createElement('nav');
  controls.className = 'title-controls';
  const weather = document.createElement('div');
  weather.className = 'title-weather';
  const top = document.createElement('div');
  top.className = 'title-top';
  top.append(weather, controls);
  panel.prepend(top);
  const modeName = document.createElement('h2');
  modeName.className = 'title-kicker';
  modeName.setAttribute('aria-live', 'polite');
  const modeDetail = document.createElement('p');
  modeDetail.className = 'title-description';
  panel.querySelector('.sub')!.after(modeName, modeDetail);
  const alternate = document.createElement('button');
  alternate.type = 'button';
  alternate.id = 'title-launch-selected';
  alternate.hidden = true;
  const alternateFresh = label('button', 'title.startOver');
  alternateFresh.type = 'button';
  alternateFresh.id = 'title-reset-selected';
  alternateFresh.hidden = true;
  const actions = document.createElement('div');
  actions.className = 'title-actions';
  start.before(actions);
  actions.append(start, alternate, alternateFresh);
  const newRun = panel.querySelector<HTMLButtonElement>(':scope > #new-btn');
  if (newRun) {
    newRun.dataset.i18n = 'title.startOver';
    newRun.textContent = t('title.startOver');
    actions.append(newRun);
  }
  const saveInfo = document.createElement('p');
  saveInfo.className = 'title-save-info';
  actions.append(saveInfo);
  const support = panel.querySelector<HTMLElement>('#browser-support');
  if (support && !support.hidden && support.dataset.state === 'limited') {
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.append(support.querySelector('h2')!);
    const body = document.createElement('div');
    body.append(...support.children);
    details.append(summary, body);
    support.append(details);
    actions.after(support);
  }
  const artwork = new Image();
  artwork.alt = '';
  artwork.className = 'title-artwork';
  artwork.decoding = 'async';
  artwork.fetchPriority = 'low';
  artwork.hidden = true;
  const picture = document.createElement('picture');
  const portrait = document.createElement('source');
  portrait.media = '(orientation: portrait)';
  picture.append(portrait, artwork);
  root.prepend(picture);
  const list = document.createElement('div');
  list.className = 'title-list';
  list.id = 'title-modes';
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', t('title.modes'));
  let selected: TitleMode['id'] = activeMode;

  function describeSelection() {
    const mode = modes.find(item => item.id === selected);
    if (!mode) return;
    list.setAttribute('aria-label', t('title.modes'));
    modeName.textContent = t(mode.label);
    modeDetail.textContent = t(mode.detail);
    const selection = selected === activeMode && checkSlot().problem ? null : inspectSave(mode.id);
    const street = selection && g.roads.graph ? streetAt(g.roads.graph, ...selection.pos) : undefined;
    const place = street ?? (selection && g.world.has(...selection.pos) ? t('title.savedInPrague') : '');
    const moment = savedMoment(selection);
    const time = moment === null ? '' : savedDateText(moment);
    const summary = [place, time].filter(Boolean).join(' · ');
    root.classList.toggle('title-has-save-info', Boolean(summary));
    saveInfo.textContent = summary;
    saveInfo.hidden = !summary;
    alternateFresh.hidden = selected === activeMode || !selection;
    alternate.textContent = t(selection ? 'ui.continue'
      : selected === 'ride' ? 'title.chooseRide' : selected === 'bird-view' ? 'title.chooseBird' : 'ui.play');
  }

  function updateWeather() {
    const seconds = g.time.seconds;
    const time = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60].map(n => String(n).padStart(2, '0')).join(':');
    weather.textContent = `${time} · ${g.city.weather.label} · ${Math.round(g.city.weather.temp)} °C`;
  }

  function activate(mode: TitleMode) {
    const action = modeAction(mode, activeMode);
    const proceed = () => {
      if (action === 'switch-session') g.god.switchSession(false, 'play');
      else location.assign(modeHref(location.href, modeEntry(mode.id)));
    };
    if (parked) parked.confirmModeChange(proceed);
    else proceed();
  }

  function updateArtwork(mode: TitleMode | undefined) {
    root.classList.toggle('title-real-life', selected === 'real-life');
    const background = mode?.background ?? (selected !== activeMode ? mode?.image : undefined);
    artwork.hidden = selected === 'real-life' || !background;
    if (!artwork.hidden && background) {
      if (mode?.portrait) portrait.srcset = mode.portrait;
      else portrait.removeAttribute('srcset');
      artwork.src = background;
    }
  }

  function select(mode: TitleMode) {
    selected = mode.id;
    root.classList.toggle('title-mode-preview', selected !== activeMode);
    start.classList.toggle('title-start-inactive', selected !== activeMode);
    if (newRun) newRun.classList.toggle('title-start-inactive', selected !== activeMode);
    alternate.hidden = selected === activeMode;
    updateArtwork(mode);
    for (const card of list.querySelectorAll<HTMLButtonElement>('.title-card')) {
      const chosen = card.dataset.mode === selected;
      card.classList.toggle('is-current', chosen);
      card.setAttribute('aria-pressed', String(chosen));
    }
    alternate.onclick = () => activate(mode);
    // Výmaz patří až do otevřeného cílového slotu a zachovává jeho dosavadní potvrzení.
    alternateFresh.onclick = () => {
      const address = new URL(modeHref(location.href, modeEntry(mode.id)));
      address.searchParams.set('title', '1');
      const open = () => location.assign(address.href);
      if (parked) parked.confirmModeChange(open);
      else open();
    };
    describeSelection();
  }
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
  const orderedModes = ['real-life', 'ride', 'bird-view', 'free-camera', 'sports', 'god'];
  const rank = (mode: TitleMode) => {
    const index = orderedModes.indexOf(mode.id);
    return index < 0 ? orderedModes.length : index;
  };
  for (const mode of [...modes].sort((a, b) => rank(a) - rank(b))) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'title-card';
    const source = mode.image;
    if (source) {
      const picture = row.appendChild(document.createElement('span'));
      picture.className = 'title-card-picture';
      let image = cardImages.get(source);
      if (!image) {
        const next = new Image();
        next.alt = '';
        next.className = 'title-card-image';
        next.decoding = 'async';
        next.fetchPriority = 'low';
        const load = () => {
          next.src = source;
          void next.decode().then(() => next.classList.add('is-decoded'), () => {});
        };
        if (parked) load();
        else if (window.requestIdleCallback) window.requestIdleCallback(load);
        else setTimeout(load, 1500);
        image = next;
        cardImages.set(source, image);
      }
      picture.append(image);
    }
    const icon = modeIcon(mode);
    icon.classList.add('title-card-icon');
    const copy = document.createElement('span');
    copy.className = 'title-card-copy';
    const cardLabel = mode.id === 'real-life' ? 'title.realShort' : mode.id === 'sports' ? 'title.sportsShort' : mode.label;
    copy.append(label('span', cardLabel), label('span', mode.detail));
    copy.children[0].classList.add('title-card-name');
    copy.children[1].classList.add('title-card-detail');
    row.append(icon, copy, label('small', mode.state));
    row.lastElementChild!.classList.add('title-card-state');
    row.dataset.mode = mode.id;
    const unavailable = mode.state !== 'title.available';
    // Karta Péráka otevírá náhled, i když samotný režim zatím není dostupný.
    row.setAttribute('aria-disabled', String(unavailable && mode.id !== 'hero'));
    row.classList.toggle('is-current', mode.id === activeMode);
    if (!unavailable) row.setAttribute('aria-pressed', String(mode.id === activeMode));
    if (!unavailable && mode.id === activeMode) row.setAttribute('aria-current', 'true');
    row.onclick = () => {
      const action = modeAction(mode, activeMode);
      if (action === 'briefing') heroBriefing.open(row);
      else if (action === 'notice') { info.dataset.i18n = mode.detail; info.textContent = t(mode.detail); info.hidden = false; }
      else if (mode.id === selected) (selected === activeMode ? start : alternate).focus();
      else select(mode);
    };
    (unavailable ? planned : list).append(row);
  }
  const gridKeys = (e: KeyboardEvent) => {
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
  };
  list.addEventListener('keydown', gridKeys);
  planned.addEventListener('keydown', gridKeys);
  controls.append(look, settings);
  header?.remove();
  const more = document.createElement('div');
  more.className = 'title-more';
  const moreButton = label('button', 'title.more');
  moreButton.type = 'button';
  moreButton.setAttribute('aria-expanded', 'false');
  moreButton.setAttribute('aria-controls', 'title-more-actions');
  more.id = 'title-more-actions';
  more.hidden = true;
  moreButton.onclick = () => {
    more.hidden = !more.hidden;
    moreButton.setAttribute('aria-expanded', String(!more.hidden));
  };
  root.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || more.hidden || document.querySelector('dialog[open]')) return;
    moreButton.click();
    moreButton.focus();
    event.stopPropagation();
  });
  panel.append(list, more);
  more.append(plannedBtn, planned, info);
  updateArtwork(modes.find(mode => mode.id === activeMode));
  describeSelection();
  updateWeather();
  const clock = window.setInterval(updateWeather, 15_000);
  onLanguageChange.push(describeSelection, updateWeather);
  const refreshSaved = () => describeSelection();
  window.addEventListener('storage', refreshSaved);
  const releaseSelection = () => {
    window.clearInterval(clock);
    window.removeEventListener('storage', refreshSaved);
    compact.removeEventListener('change', placeControls);
    for (const refresh of [describeSelection, updateWeather]) {
      const i = onLanguageChange.indexOf(refresh);
      if (i !== -1) onLanguageChange.splice(i, 1);
    }
  };
  const credits = panel.querySelector<HTMLElement>('.credits')!;
  const help = document.createElement('div');
  const releaseHelp = bindTitleHelp(help, g);
  function openInDialog(key: TKey, body: HTMLElement, id: string, controls: HTMLElement) {
    const opener = label('button', key);
    opener.type = 'button';
    opener.setAttribute('aria-haspopup', 'dialog');
    opener.setAttribute('aria-controls', id);
    controls.append(opener);

    const dialog = document.createElement('dialog');
    dialog.className = 'title-info-dialog';
    dialog.id = id;
    const header = dialog.appendChild(document.createElement('header'));
    const heading = label('h2', key);
    heading.id = id + '-heading';
    dialog.setAttribute('aria-labelledby', heading.id);
    const close = label('button', 'report.close');
    close.type = 'button';
    close.autofocus = true;
    header.append(heading, close);
    body.classList.add('title-info-body');
    body.tabIndex = 0;
    dialog.append(body);
    root.append(dialog);
    opener.onclick = () => {
      dialog.showModal();
      body.scrollTop = 0;
    };
    close.onclick = () => dialog.close();
    dialog.onkeydown = event => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      event.preventDefault();
      dialog.close();
    };
    dialog.onclose = () => { if (dialog.isConnected) opener.focus({ preventScroll: true }); };
    return opener;
  }
  openInDialog('menu.help', help, 'title-help', controls);
  controls.append(moreButton);
  const creditsPanel = document.createElement('div');
  const authors = document.createElement('div');
  authors.dataset.i18nHtml = 'credits.authors';
  authors.innerHTML = t('credits.authors');
  const licences = document.createElement('p');
  licences.className = 'title-licences';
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
  const openCredits = openInDialog('title.credits', creditsPanel, 'title-credits', more);
  const creditsOpenOnLoad = !parked && !root.classList.contains('title-direct')
    && !!panel.querySelector('.loading-sources details[open]');
  const privacy = label('button', 'privacy.title');
  privacy.id = 'title-privacy';
  privacy.onclick = () => showPrivacy(parked ? root : undefined);
  const report = label('a', 'report.button');
  report.className = 'title-report';
  report.href = links.bug;
  report.target = '_blank';
  report.rel = 'noopener';
  more.append(privacy, report, panel.querySelector('#lang-switch')!, label('p', 'title.warning'));
  const reset = panel.querySelector('#title-reset-btn');
  if (reset) more.append(reset);
  const footer = root.appendChild(document.createElement('footer'));
  const versionLabel = document.createElement('span');
  versionLabel.className = 'title-version';
  versionLabel.textContent = 'v' + version;
  const footerMeta = document.createElement('span');
  footerMeta.className = 'title-footer-meta';
  footerMeta.append(label('span', 'title.alpha'), ' · ', versionLabel);
  footer.append(footerMeta);
  const attribution = label('a', 'title.licence');
  attribution.href = './data/LICENSE-DATA.md';
  attribution.target = '_blank';
  attribution.rel = 'noopener';
  footer.append('© OpenStreetMap · ', attribution);
  for (const link of titleFooterLinks(links, location.href)) {
    const a = document.createElement('a');
    a.href = link.href; a.target = '_blank'; a.rel = 'noopener';
    if (link.key === 'repo') {
      a.append(githubIcon());
      a.classList.add('title-repo-link');
    }
    else a.classList.add('title-site-link');
    // data-i18n na vnitřním spanu: applyI18n přepíše jen text, ikonu v odkazu nechá.
    a.append(label('span', link.key === 'repo' ? 'title.repo' : 'title.site'));
    footer.append(a);
    const mobileLink = a.cloneNode(true) as HTMLAnchorElement;
    mobileLink.className = 'title-mobile-meta';
    more.append(mobileLink);
  }
  const mobileMeta = footerMeta.cloneNode(true) as HTMLSpanElement;
  mobileMeta.className = 'title-mobile-meta';
  more.append(mobileMeta);
  const compact = matchMedia('(max-width: 640px)');
  const placeControls = () => {
    const focused = document.activeElement;
    if (compact.matches) {
      modeName.before(weather);
      actions.before(list);
      panel.append(top, more);
    } else {
      top.prepend(weather);
      panel.prepend(top);
      panel.append(list, more);
    }
    if (focused instanceof HTMLElement && document.activeElement !== focused && root.contains(focused)) {
      focused.focus({ preventScroll: true });
    }
  };
  placeControls();
  if (creditsOpenOnLoad) {
    moreButton.click();
    openCredits.click();
  }
  compact.addEventListener('change', placeControls);

  if (parked) {
    return {
      close: () => { heroBriefing.dispose(); releaseHelp(); releaseSelection(); root.remove(); },
      flyToPlayer: () => Promise.resolve(),
    };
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
  updateWeather();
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
    releaseSelection();
    heroBriefing.dispose();
    root.querySelectorAll('dialog.title-info-dialog').forEach(dialog => dialog.remove());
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
      if (event.type === 'keydown') g.input.holdSwallowed(event as KeyboardEvent);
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
  if (++g.titleFrames === 1) document.getElementById('loading')?.classList.add('title-live');
}

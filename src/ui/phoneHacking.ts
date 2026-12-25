import type { Traffic } from '../roads/Traffic';
import { terminalSignalTarget } from '../roads/terminalSignals';
import * as THREE from 'three';
import { pursuitDirection } from '../missions/pursuitLogic';
import type { GameCtx } from '../core/ctx';
import { modeRules } from '../core/gameMode';
import { fmtDist, fmtNum, t, type TKey } from '../i18n';
import { LAMP_HACK_DURATION, LAMP_HACK_RANGE, lampPuzzle, lampPuzzleSeed, matchesLampPuzzle } from '../city/lampHackLogic';
import type { HackAction, Hackable } from '../city/hackable';
import { CAMERA_EFFECT_DURATION } from '../city/cameraHackLogic';
import type { StreetCameras } from '../city/StreetCameras';
import type { StreetLamps } from '../city/StreetLamps';
import type { StreetFurniture } from '../city/StreetFurniture';
import { FLOODLIT } from '../data/floodlit';
import { floodUniforms, floodlightEffectRemaining, nearestFloodZonePoint, setFloodlightColorEffect } from '../world/floodlight';
import { shopShutterIsActive, shopShutterRemaining, setShopShutter, shopShutterTarget } from '../world/shopShutters';
import type { PhoneApp } from './Phone';

const GLYPHS = ['●', '▲', '■', '◆'] as const;
const ACTION_LABEL: Record<string, string> = {
  'direction': 'hack.signal.direction',
  'all-red': 'hack.signal.allRed',
  'flash': 'hack.signal.flash',
  'lamp-off': 'hack.action.lampOff',
  'lamp-blink': 'hack.action.lampBlink',
  'flood-cool': 'hack.action.floodCool',
  'camera:disable': 'camera.disable',
  'camera:loop': 'camera.loop',
  'bollard-lower': 'hack.action.bollardLower',
  'shutter-close': 'hack.action.shutterClose',
};
const tKey = (key: string) => t(key as TKey);
const actionLabel = (id: string) => tKey(ACTION_LABEL[id] ?? 'hack.action.unknown');
const symbolName = (n: number) => t(`hack.symbol.${n}` as `hack.symbol.${0 | 1 | 2 | 3}`);

const escapeAttribute = (value: string) => value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

interface PuzzleSession { id: string; actionId: string; expected: number[]; answer: number[] }
interface Nearby { all: Hackable[]; seen: Hackable[] }

/** Local, fictional practice terminal. Every adapter rechecks the owner state before executing an effect. */
export function phoneHacking(
  ctx: GameCtx,
  lamps: StreetLamps,
  cameras: StreetCameras,
  furniture: StreetFurniture,
  onDisruption: (x: number, z: number) => void = () => {},
  orlojPos: { x: number; z: number } | null = null,
  refreshPhone: () => void = () => {},
  traffic: () => Traffic,
): PhoneApp {
  let session: PuzzleSession | null = null;
  let notice = '';
  let timer: number | undefined;
  let liveEffects = false;
  let marker: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial> | undefined;
  const clearMarker = () => { if (marker) marker.visible = false; };
  const showMarker = (target: Hackable) => {
    if (!marker) {
      marker = new THREE.Mesh(new THREE.RingGeometry(0.52, 0.66, 24), new THREE.MeshBasicMaterial({ color: '#58e5ba', side: THREE.DoubleSide }));
      marker.rotation.x = -Math.PI / 2;
      ctx.scene.add(marker);
    }
    marker.position.set(target.x, ctx.collision.standAt(target.x, target.z) + 0.08, target.z);
    marker.visible = true;
  };

  const canUse = () => modeRules[ctx.gameMode].terminal && ctx.outdoors && ctx.player.mode === 'foot';
  const eyeY = () => ctx.player.pos.y + 1.55;
  const night = () => lamps.on.value >= 0.08 && floodUniforms.uFloodNight.value >= 0.08;
  const pos = () => ctx.cityPos;
  const distance = (x: number, z: number, yx = pos().x, yz = pos().z) => Math.hypot(x - yx, z - yz);
  const visible = (target: Pick<Hackable, 'x' | 'z'>) => {
    const p = pos(), d = distance(target.x, target.z, p.x, p.z);
    return d < 0.01 || ctx.collision.rayDistance(p.x, p.z, target.x, target.z, eyeY()) >= d - 0.85;
  };

  const lampDevices = (x: number, z: number): Hackable[] => lamps.terminalTargets(x, z, LAMP_HACK_RANGE, ctx.time.abs).map((lamp) => ({
    id: lamp.id, kind: 'lamp', labelKey: 'hack.device.streetLamp', x: lamp.x, z: lamp.z,
    state: (now) => {
      const current = lamps.terminalTargets(x, z, LAMP_HACK_RANGE, now).find((candidate) => candidate.id === lamp.id);
      const remaining = current?.remaining ?? 0;
      const busy = current?.busy ?? true;
      const actions: HackAction[] = [
        { id: 'lamp-off', duration: 0, effectDuration: LAMP_HACK_DURATION },
        { id: 'lamp-blink', duration: 0, effectDuration: LAMP_HACK_DURATION },
      ];
      const reasonKey = !night() ? 'hack.nightOnly' : undefined;
      return { active: remaining > 0, remaining, actions: remaining > 0 || busy || !night() ? [] : actions,
        reasonKey, blockedRemaining: current?.busy ? lamps.effectRemaining(now) : 0 };
    },
    activate: (actionId, now) => night() && (actionId === 'lamp-off' || actionId === 'lamp-blink')
      && lamps.temporarilySet(lamp.id, actionId === 'lamp-off' ? 'off' : 'blink', now, LAMP_HACK_DURATION),
  }));

  // The Týn towers are a real floodlit historic landmark in the map data; identity is not inferred from a company name.
  const floodZones = FLOODLIT.filter((zone) => zone.name === 'Týnský chrám');
  const floodDevices = (x: number, z: number): Hackable[] => floodZones.map((zone) => {
    const point = nearestFloodZonePoint(zone, x, z), id = `floodlight:${zone.name}`;
    return {
      id, kind: 'floodlight', labelKey: 'hack.device.floodlight', x: point.x, z: point.z,
      state: (now) => {
        const remaining = floodlightEffectRemaining(now), same = floodUniforms.uFloodHackOn.value > 0 && sameZone(zone);
        const reasonKey = !night() ? 'hack.nightOnly' : undefined;
        return { active: same && remaining > 0, remaining: same ? remaining : 0,
          actions: !night() || remaining > 0 ? [] : [{ id: 'flood-cool', duration: 0, effectDuration: 90 }], reasonKey, blockedRemaining: same ? 0 : remaining };
      },
      activate: (actionId, now) => actionId === 'flood-cool' && night() && setFloodlightColorEffect(zone, now, 90),
    };
  });

  const shopDevices = (x: number, z: number): Hackable[] => {
    const found = new Map<string, ReturnType<typeof shopShutterTarget>>();
    for (const tile of ctx.world.tilesNear(x, z, LAMP_HACK_RANGE)) {
      for (const front of tile.shutters ?? []) {
        const target = shopShutterTarget(front);
        if (distance(target.x, target.z, x, z) <= LAMP_HACK_RANGE) found.set(target.id, target);
      }
    }
    return [...found.values()].map((target) => ({
      id: target.id, kind: 'shutter', labelKey: 'hack.device.shopfront', x: target.x, z: target.z,
      state: (now) => {
        const remaining = shopShutterRemaining(now), active = shopShutterIsActive(target.id, now);
        const reasonKey = !night() ? 'hack.nightOnly' : undefined;
        return { active, remaining: active ? remaining : 0,
          actions: !night() || remaining > 0 ? [] : [{ id: 'shutter-close', duration: 0, effectDuration: 60 }], reasonKey, blockedRemaining: active ? 0 : remaining };
      },
      activate: (actionId, now) => actionId === 'shutter-close' && night() && setShopShutter(target, now, 60),
    }));
  };

  const cameraDevices = (x: number, z: number): Hackable[] => cameras.targets(x, z, ctx.time.abs).map((camera) => ({
    id: camera.id, kind: 'camera', x: camera.x, z: camera.z,
    labelKey: camera.kind === 'metro' ? 'camera.kind.metro' : 'camera.kind.junction',
    state: (now) => {
      const current = cameras.state(camera.id, now);
      return {
        active: current.state !== 'active', remaining: current.remaining,
        actions: current.state === 'active' ? [
          { id: 'camera:disable', duration: 0, effectDuration: CAMERA_EFFECT_DURATION },
          { id: 'camera:loop', duration: 0, effectDuration: CAMERA_EFFECT_DURATION },
        ] : [],
        reasonKey: current.state === 'active' ? 'camera.status.active'
          : current.state === 'loop' ? 'camera.status.loop' : 'camera.status.disabled',
      };
    },
    activate: (actionId, now) => (actionId === 'camera:disable' || actionId === 'camera:loop')
      && cameras.apply(camera.id, actionId === 'camera:disable' ? 'disable' : 'loop', now),
  }));

  const scan = (): Nearby => {
    const p = pos(), r = LAMP_HACK_RANGE;
    const signal = terminalSignalTarget(ctx, traffic(), r);
    const all = [...(signal ? [signal] : []), ...lampDevices(p.x, p.z), ...furniture.terminalTargets(p.x, p.z, r), ...floodDevices(p.x, p.z), ...shopDevices(p.x, p.z)];
    const within = all.filter((target) => distance(target.x, target.z, p.x, p.z) <= r);
    const seen = visibleHackables(within, p.x, p.z, visible, r);
    const cameraTargets = cameraDevices(p.x, p.z);
    return { all: [...within, ...cameraTargets], seen: [...seen, ...cameraTargets] };
  };
  const validTarget = (id: string, actionId: string) => {
    if (!canUse()) return null;
    const target = scan().seen.find((candidate) => candidate.id === id);
    return target && target.state(ctx.time.abs).actions.some((action) => action.id === actionId) ? target : null;
  };
  const symbol = (n: number) => `<span class="hack-symbol" aria-label="${symbolName(n)}">${GLYPHS[n]}</span>`;
  const targetLabel = (target: Hackable) => {
    const label = tKey(target.labelKey);
    if (target.kind !== 'shutter') return label;
    const bearing = pursuitDirection(Math.atan2(target.x - pos().x, target.z - pos().z));
    const direction = t(`police.pursuit.direction.${bearing}`);
    return `${label} · ${direction}`;
  };
  const targetRow = (id: string, actionId: string): string => {
    const target = scan().seen.find((item) => item.id === id);
    if (!target) return `<p role="status">${t('hack.outOfRange')}</p><button data-a="hack:list">${t('hack.back')}</button>`;
    const state = target.state(ctx.time.abs), remaining = state.remaining > 0
      ? `<small>${t('hack.disabledFor', { seconds: fmtNum(state.remaining, 0) })}</small>` : '';
    const action = state.actions.find((item) => item.id === actionId);
    return `<p>${t('hack.deviceLine', { distance: fmtDist(distance(target.x, target.z)) })} ${remaining}</p>
      <p class="hack-selected">${targetLabel(target)} · ${action ? actionLabel(actionId) : state.reasonKey ? tKey(state.reasonKey) : ''}</p>`;
  };
  const puzzlePage = (): [string, string] => {
    if (!session) return listPage();
    const fields = session.answer.map((n, i) => `<button type="button" class="hack-slot" data-a="hack:cycle" data-v="${i}"
      aria-label="${t('hack.slot', { slot: i + 1, total: session!.answer.length, symbol: symbolName(n) })}" data-choice="${n}">${symbol(n)}</button>`).join('');
    const target = session.expected.map(n => `<span class="hack-target">${symbol(n)}</span>`).join('');
    return [t('hack.title'), `${targetRow(session.id, session.actionId)}<h3>${t('hack.puzzleTitle')}</h3>
      <p>${t('hack.puzzleHint')}</p><div class="hack-code" aria-label="${t('hack.targetPattern')}" data-pattern="${session.expected.join(',')}">${target}</div>
      <p>${t('hack.answer')}</p><div class="hack-code" aria-label="${t('hack.answer')}">${fields}</div>
      <button type="button" data-a="hack:submit">${t('hack.confirm')}</button>
      <p role="status" aria-live="polite">${notice}</p>`];
  };
  const viewPage = (): [string, string] => {
    const site = cameras.sites.find((x) => x.id === cameras.viewId);
    if (!site) { cameras.stopView(); return listPage(); }
    const controls = ([
      ['left', 'camera.turn.left', '←'], ['up', 'camera.turn.up', '↑'],
      ['down', 'camera.turn.down', '↓'], ['right', 'camera.turn.right', '→'],
    ] as const).map(([dir, label, glyph]) => `<button type="button" class="camera-turn" data-a="camera:turn" data-v="${dir}" aria-label="${t(label)}">${glyph}</button>`).join('');
    return [t('camera.viewTitle'), `<p class="camera-feed-note">${t('camera.viewing', { kind: t(site.kind === 'metro' ? 'camera.kind.metro' : 'camera.kind.junction') })}</p>
      <div class="camera-turns" role="group" aria-label="${t('camera.controls')}">${controls}</div>
      <p class="hack-note">${t('camera.viewFiction')}</p>
      <button type="button" class="secondary" data-a="camera:stop">${t('camera.return')}</button>`];
  };
  const listPage = (): [string, string] => {
    if (!canUse()) return [t('hack.title'), `<p role="status">${t('hack.modeOnly')}</p>`];
    liveEffects = false;
    const { all, seen } = scan();
    const rows = seen.map((target) => {
      const state = target.state(ctx.time.abs);
      const waiting = state.blockedRemaining ?? 0;
      liveEffects ||= state.remaining > 0 || waiting > 0;
      const seconds = fmtNum(Math.ceil(state.remaining), 0);
      const stateText = target.kind === 'signal' && state.reasonKey ? tKey(state.reasonKey)
        : target.kind === 'camera' && state.reasonKey
        ? t(state.reasonKey as 'camera.status.active' | 'camera.status.loop' | 'camera.status.disabled', { seconds })
        : state.active ? t('hack.disabledFor', { seconds })
          : state.reasonKey ? tKey(state.reasonKey)
            : waiting > 0 ? t('hack.effectWait', { seconds: fmtNum(Math.ceil(waiting), 0) }) : '';
      const status = stateText ? `<small> · ${stateText}</small>` : '';
      const actions = target.kind === 'camera'
        ? `<button type="button" data-a="camera:view" data-v="${escapeAttribute(target.id)}" ${state.active ? 'disabled' : ''}>${t('camera.view')}</button>`
          + ['camera:disable', 'camera:loop'].map(id => `<button type="button" data-a="${id}" data-v="${escapeAttribute(target.id)}" ${state.active ? 'disabled' : ''}>${actionLabel(id)}</button>`).join('')
        : state.actions.map((action) => `<button type="button" data-a="hack:select" data-v="${escapeAttribute(target.id)}|${action.id}">${actionLabel(action.id)}<br><small>${t('hack.duration', { seconds: fmtNum(action.effectDuration) })}</small></button>`).join('');
      const active = state.active ? `<button type="button" disabled>${t('hack.active')}</button>` : '';
      const unavailable = !state.actions.length && !state.active && !state.reasonKey ? `<button type="button" disabled>${t('hack.wait')}</button>` : '';
      return `<div class="row hack-device"><span>${targetLabel(target)}<br><small>${fmtDist(distance(target.x, target.z))}${status}</small></span><span class="hack-actions">${actions}${active}${unavailable}</span></div>`;
    }).join('');
    const empty = all.length ? t('hack.blocked') : t('hack.none');
    const clockNote = orlojPos && distance(orlojPos.x, orlojPos.z) <= LAMP_HACK_RANGE ? `<p class="hack-note">${t('hack.orloj')}</p>` : '';
    return [t('hack.title'), `${notice ? `<p role="status" aria-live="polite">${notice}</p>` : ''}
      <p>${t('hack.intro', { range: fmtDist(LAMP_HACK_RANGE) })}</p>${rows || `<p role="status">${empty}</p>`}${clockNote}
      <p class="hack-note">${t('hack.fiction')}</p>`];
  };
  const page = (): [string, string] => cameras.viewId ? viewPage() : session ? puzzlePage() : listPage();

  return {
    id: 'terminal', icon: '⌘', get label() { return t('hack.title'); },
    open() {
      cameras.stopView();
      session = null;
      notice = '';
      window.clearInterval(timer);
      timer = window.setInterval(() => { if (liveEffects && !session && !cameras.viewId) refreshPhone(); }, 1000);
      return listPage();
    },
    close() { cameras.stopView(); clearMarker(); session = null; window.clearInterval(timer); },
    refresh: page,
    act(action, value) {
      if (action === 'hack:list') { cameras.stopView(); clearMarker(); session = null; return listPage(); }
      if (action === 'camera:view') {
        const target = value && canUse() ? scan().seen.find(item => item.kind === 'camera' && item.id === value) : null;
        if (!target || target.state(ctx.time.abs).active || !cameras.startView(target.id, ctx.time.abs)) { notice = t('hack.outOfRange'); return listPage(); }
        session = null; notice = '';
        return viewPage();
      }
      if (action === 'camera:turn' && value) {
        const amount = 0.22;
        const turn = value === 'left' ? [-amount, 0] : value === 'right' ? [amount, 0] : value === 'up' ? [0, -0.11] : [0, 0.11];
        cameras.rotateView(turn[0], turn[1]);
        return viewPage();
      }
      if (action === 'camera:stop') { cameras.stopView(); return listPage(); }
      if (action === 'hack:select' || action === 'camera:disable' || action === 'camera:loop') {
        const input = value ?? '', split = input.lastIndexOf('|');
        const targetId = action === 'hack:select' ? input.slice(0, Math.max(0, split)) : input;
        const actionId = action === 'hack:select' ? input.slice(split + 1) : action;
        const selected = targetId && actionId ? validTarget(targetId, actionId) : null;
        if (!selected) { session = null; clearMarker(); notice = t('hack.outOfRange'); return listPage(); }
        showMarker(selected);
        const seed = lampPuzzleSeed(`${targetId}|${actionId}`), expected = lampPuzzle(seed);
        const answer = expected.map((n, i) => (n + 1 + i) % GLYPHS.length);
        session = { id: targetId, actionId, expected, answer };
        notice = '';
        return puzzlePage();
      }
      if (action === 'hack:cycle' && session) {
        const slot = Number(value);
        if (Number.isInteger(slot) && slot >= 0 && slot < session.answer.length) session.answer[slot] = (session.answer[slot] + 1) % GLYPHS.length;
        return puzzlePage();
      }
      if (action === 'hack:submit' && session) {
        const { id, actionId } = session;
        const target = validTarget(id, actionId);
        if (!target) { session = null; clearMarker(); notice = t('hack.outOfRange'); return listPage(); }
        if (!matchesLampPuzzle(session.expected, session.answer)) { notice = t('hack.tryAgain'); return puzzlePage(); }
        const selected = target.state(ctx.time.abs).actions.find((item) => item.id === actionId);
        if (!selected || !target.activate(actionId, ctx.time.abs)) {
          session = null; clearMarker(); notice = t('hack.busy'); return listPage();
        }
        session = null;
        clearMarker();
        if (target.kind !== 'camera') onDisruption(target.x, target.z);
        notice = t('hack.success', { device: tKey(target.labelKey), action: actionLabel(selected.id), seconds: fmtNum(selected.effectDuration) });
        return listPage();
      }
    },
  };
}

/** Nearest visible devices are stable by distance and id, not by world loading order. */
function visibleHackables(targets: readonly Hackable[], x: number, z: number,
  canSee: (target: Hackable) => boolean, radius: number): Hackable[] {
  return targets.filter((target) => Math.hypot(target.x - x, target.z - z) <= radius && canSee(target))
    .sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z) || a.id.localeCompare(b.id));
}

function sameZone(zone: typeof FLOODLIT[number]): boolean {
  const a = floodUniforms.uFloodHackA.value;
  return Math.abs(a.x - zone.x) < 0.1 && Math.abs(a.y - zone.z) < 0.1;
}

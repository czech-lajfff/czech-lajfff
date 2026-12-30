import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { TOWERS } from '../../src/world/landmarkRules';
import { ORLOJ } from '../../src/world/orlojModel';
import { PhotoPass } from '../../src/activities/Activities';
import type { GameCtx } from '../../src/core/ctx';
import { dialHint, orlojPhotoHint, projectedDialHint } from '../../src/activities/orlojPhoto';

const center = { x: 50, y: 50 };
const rim = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];
const frame = { top: 0, left: 0, bottom: 100, right: 100 };

it('uzná právě 60 % plochy, překryvy karet odečte jen jednou', () => {
  const panel = { ...frame, right: 40 };
  expect(dialHint(center, rim, frame, [panel, panel, { ...panel, left: 10 }])).toBeNull();
  expect(dialHint(center, rim, frame, [{ ...panel, right: 41 }])).toBe('covered');
  expect(dialHint(center, rim, frame, [frame])).toBe('covered');
});

it('počítá společný výřez rámečku i karet včetně šikmých hran', () => {
  const crop = { ...frame, left: 20 };
  expect(dialHint(center, rim, crop, [{ ...frame, right: 40 }])).toBeNull();
  expect(dialHint(center, rim, crop, [{ ...frame, left: 79 }])).toBe('covered');
  expect(dialHint(center, rim, { ...frame, bottom: 59 }, [])).toBe('back');
  const diamond = [{ x: 0, y: 50 }, { x: 50, y: 0 }, { x: 100, y: 50 }, { x: 50, y: 100 }];
  expect(dialHint(center, diamond, { ...frame, left: 43 }, [])).toBeNull();
  expect(dialHint(center, diamond, { ...frame, left: 45 }, [])).toBe('back');
});

it('i při dostatku viditelné plochy vyžaduje střed v rámečku a poradí směr', () => {
  expect(dialHint({ ...center, x: -1 }, rim, frame, [])).toBe('left');
  expect(dialHint({ ...center, x: 101 }, rim, frame, [])).toBe('right');
  expect(dialHint({ ...center, y: -1 }, rim, frame, [])).toBe('up');
  expect(dialHint({ ...center, y: 101 }, rim, frame, [])).toBe('down');
  expect(dialHint(center, [], frame, [])).toBe('back');
});

it('použije umístění a natočení orloje ve světě, zpoza radnice jej nelze vyfotit', () => {
  const site = TOWERS.find(s => s.key === 'orloj')!;
  const model = { site, origin: 5 };
  const { c: [x, z], a } = site;
  const camera = new PerspectiveCamera(65, 360 / 740, 0.1, 1000);
  const box = { top: 0, left: 0, width: 360, height: 740 };
  const border = { top: 40, left: 40, right: 320, bottom: 700 };
  const aim = (d: number) => {
    camera.position.set(x - d * Math.sin(a), 6.7, z + d * Math.cos(a));
    camera.lookAt(x, model.origin + ORLOJ.dialY, z);
  };
  aim(18);
  expect(projectedDialHint(camera, model, box, border, [])).toBeNull();
  expect(projectedDialHint(camera, model, box, border, [border])).toBe('covered');
  aim(-18);
  expect(projectedDialHint(camera, model, box, border, [])).toBe('front');
});

it('v úzkém okně 640×360 karta v horním rohu ciferník nezakrývá, plná šířka pod mapou ano', () => {
  const site = TOWERS.find(s => s.key === 'orloj')!;
  const model = { site, origin: 5 };
  const { c: [x, z], a } = site;
  const camera = new PerspectiveCamera(65, 640 / 360, 0.1, 1000);
  const box = { top: 0, left: 0, width: 640, height: 360 };
  const border = { top: 40, left: 40, right: 600, bottom: 320 };
  camera.position.set(x - 11.1 * Math.sin(a), 6.9, z + 11.1 * Math.cos(a));
  camera.lookAt(x, model.origin + ORLOJ.dialY, z);
  // původní rozložení: pod skrytou minimapou (top 136 px) přes celou šířku
  expect(projectedDialHint(camera, model, box, border, [{ left: 12, right: 628, top: 136, bottom: 204 }])).toBe('covered');
  // opravené rozložení v hledáčku: horní pravý roh (top 12 px, max 24 rem)
  expect(projectedDialHint(camera, model, box, border, [{ left: 244, right: 628, top: 12, bottom: 118 }])).toBeNull();
  const css = readFileSync('src/ui/hud.css', 'utf8');
  expect(css).toMatch(/@media \(max-width: 700px\)[\s\S]*?&\.camera \{[\s\S]*?& #hud-top-right \{[^}]*top: var\(--edge\);/);
  // rámeček hledáčku drží inset 40 px a leží pod kartou průvodce i hodinami
  expect(css).toMatch(/#hud\.camera > #hud-top-left, #hud\.camera > #hud-top-right \{[^}]*z-index: 1;/);
  expect(css).toMatch(/#hud\.camera > #hud-viewfinder \{[^}]*inset: 40px;[^}]*border: 2px solid var\(--paper\);[^}]*z-index: 0;/);
});

it('ciferník za zády neotočí radu zrcadlově', () => {
  const site = TOWERS.find(s => s.key === 'orloj')!;
  const model = { site, origin: 5 };
  const { c: [x, z], a } = site;
  const camera = new PerspectiveCamera(65, 360 / 740, 0.1, 1000);
  const box = { top: 0, left: 0, width: 360, height: 740 };
  const border = { top: 40, left: 40, right: 320, bottom: 700 };
  const d = 18, eye = [x - d * Math.sin(a), z + d * Math.cos(a)] as const;
  const turned = (angle: number) => {
    camera.position.set(eye[0], 6.7, eye[1]);
    camera.lookAt(x, model.origin + ORLOJ.dialY, z);
    camera.rotateOnWorldAxis(new Vector3(0, 1, 0), angle);
    camera.updateMatrixWorld();
    return projectedDialHint(camera, model, box, border, []);
  };
  // kladný úhel kolem svislé osy = otočení doleva, cíl je pak vpravo
  expect(turned(2.6)).toBe('right');
  expect(turned(-2.6)).toBe('left');
});

it('první fotka zohlední skutečný spodní okraj hledáčku nad radami', () => {
  const site = TOWERS.find(s => s.key === 'orloj')!;
  const model = { site, origin: 5 };
  const { c: [x, z], a } = site;
  const camera = new PerspectiveCamera(65, 390 / 844, 0.1, 1000);
  camera.position.set(x - 18 * Math.sin(a), 6.7, z + 18 * Math.cos(a));
  camera.lookAt(x, model.origin + ORLOJ.dialY, z);
  const viewport = { top: 0, left: 0, right: 390, bottom: 844, width: 390, height: 844 };
  const border = { top: 40, left: 40, right: 350, bottom: 405 };
  vi.stubGlobal('document', {
    getElementById: (id: string) => ({ getBoundingClientRect: () => id === 'hud' ? viewport : border }),
    querySelectorAll: () => [],
  });
  vi.stubGlobal('getComputedStyle', () => ({ top: '40px' }));
  try {
    expect(orlojPhotoHint(camera, model)).toBe('down');
    border.bottom = 590;
    expect(orlojPhotoHint(camera, model)).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});

it('opakovaná spoušť zkontroluje rámeček před odebráním předchozí rady', () => {
  const site = TOWERS.find(s => s.key === 'orloj')!;
  const model = { site, origin: 5 };
  const { c: [x, z], a } = site;
  const camera = new PerspectiveCamera(65, 390 / 844, 0.1, 1000);
  camera.position.set(x - 18 * Math.sin(a), 6.7, z + 18 * Math.cos(a));
  camera.lookAt(x, model.origin + ORLOJ.dialY, z);
  const viewport = { top: 0, left: 0, right: 390, bottom: 844, width: 390, height: 844 };
  let adviceShown = true;
  const earn = vi.fn(), notify = vi.fn();
  const ctx = {
    camera, outdoors: true, world: { tilesNear: () => [] },
    collision: { groundAt: () => ({ y: 0 }) },
    hud: { notify, dismissNotice: () => { adviceShown = false; } },
    economy: { earn }, audio: { shutter: () => {}, coin: () => {} },
  } as unknown as GameCtx;
  const photo = new PhotoPass(ctx, { placed: new Map([['orloj', model]]) } as never);
  Object.assign(photo, { lastHint: 'Předchozí rada' });
  vi.useFakeTimers();
  vi.stubGlobal('document', {
    getElementById: (id: string) => {
      if (id === 'fade') return { style: {}, classList: { add() {}, remove() {} } };
      return { getBoundingClientRect: () => id === 'hud' ? viewport
        : { top: 40, left: 40, right: 350, bottom: adviceShown ? 405 : 590 } };
    },
    querySelectorAll: () => [],
  });
  try {
    photo.shoot();
    expect(photo.taken.has('orloj')).toBe(false);
    expect(earn).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith(expect.stringMatching(/níž|lower/), 'info');
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

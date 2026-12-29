import { describe, expect, it, vi } from 'vitest';
import type { Scene } from 'three';
import { Performance } from '../../src/attractions/Performance';
import { MunicipalVisit, MUNICIPAL_INTERIOR } from '../../src/interiors/municipalVisit';
import type { GameCtx } from '../../src/core/ctx';
import type { Interiors } from '../../src/interiors/Interiors';

describe('Návazné kroky po exit() při zablokovaných dveřích ven', () => {
  it('Performance.leave() uvolní opakovaný pokus a nehlásí konec, dokud je hráč uvnitř', async () => {
    let blocked = true;
    let offered: { action: () => void } | null = null;
    const notify = vi.fn();
    const scene = {} as Scene;
    const time = { abs: 1000 };
    const ctx = {
      outdoors: false,
      time,
      player: {
        mode: 'foot',
        pos: { set() {} },
        vel: { set() {} },
        heading: 0,
        avatar: { height: 1.7, animate: vi.fn() },
        sync: vi.fn(),
      },
      rig: { setMode: vi.fn(), firstPerson: false, yaw: 0, pitch: 0, target: { copy() {} }, snap: vi.fn() },
      hud: { notify, dialogOpen: false, closeDialog: vi.fn() },
      offerInteraction: (o: { action: () => void }) => { offered = o; },
    } as unknown as GameCtx;
    const perf = new Performance(ctx, async () => {
      if (!blocked) perf.clear();
    });
    perf.start(scene, 'theatre', { x: 0, y: 0, z: 0, pitch: 0 }, vi.fn(), undefined, 1000);
    perf.update(scene, 0.016);
    notify.mockClear();
    offered!.action();
    await Promise.resolve();
    await Promise.resolve();
    expect(perf.active).toBe(true);
    expect(notify).not.toHaveBeenCalled();

    blocked = false;
    offered!.action();
    await Promise.resolve();
    await Promise.resolve();
    expect(perf.active).toBe(false);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('Performance.update() po skončení představení a zablokovaných dveřích nespustí smyčku exit()', async () => {
    let exits = 0;
    let offered: { action: () => void } | null = null;
    const scene = {} as Scene;
    const time = { abs: 1000 };
    const ctx = {
      outdoors: false,
      time,
      player: {
        mode: 'foot',
        pos: { set() {} },
        vel: { set() {} },
        heading: 0,
        avatar: { height: 1.7, animate: vi.fn() },
        sync: vi.fn(),
      },
      rig: { setMode: vi.fn(), firstPerson: false, yaw: 0, pitch: 0, target: { copy() {} }, snap: vi.fn() },
      hud: { notify: vi.fn(), dialogOpen: false, closeDialog: vi.fn() },
      offerInteraction: (o: { action: () => void }) => { offered = o; },
    } as unknown as GameCtx;
    const perf = new Performance(ctx, async () => { exits++; });
    perf.start(scene, 'theatre', { x: 0, y: 0, z: 0, pitch: 0 }, vi.fn(), undefined, 0);
    time.abs = 100_000;
    perf.update(scene, 0.016);
    await Promise.resolve();
    await Promise.resolve();
    perf.update(scene, 0.016);
    await Promise.resolve();
    await Promise.resolve();
    expect(exits).toBe(1);
    expect(offered).not.toBeNull();
  });

  it('MunicipalVisit.close() nezničí vstupenku ani nehlásí konec, dokud exit() neodejde z Obecního domu', async () => {
    let blocked = true;
    const notify = vi.fn();
    const interiors = {
      current: { type: MUNICIPAL_INTERIOR, name: 'Obecní dům' } as { type: string; name: string } | null,
      exit: async () => { if (!blocked) interiors.current = null; },
    } as unknown as Interiors;
    const ctx = {
      hud: { notify, closeDialog: vi.fn() },
      time: { abs: 10_000 },
      input: { uiOpen: false },
      player: { pos: { x: 0, z: 0 } },
    } as unknown as GameCtx;
    const visit = new MunicipalVisit(ctx, interiors);
    (visit as unknown as { ticket: unknown }).ticket = { start: 0, admitted: true, price: 300, kind: 'adult' };

    (visit as unknown as { close: (f: boolean) => void }).close(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(visit.serialize()).toBeDefined();
    expect(notify).not.toHaveBeenCalled();

    blocked = false;
    (visit as unknown as { close: (f: boolean) => void }).close(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(visit.serialize()).toBeUndefined();
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('Performance.leave() ošetří odmítnutý příslib exit() a dovolí odchod zopakovat', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);
    try {
      let fail = true;
      let offered: { action: () => void } | null = null;
      const notify = vi.fn();
      const scene = {} as Scene;
      const ctx = {
        outdoors: false,
        time: { abs: 1000 },
        player: {
          mode: 'foot',
          pos: { set() {} },
          vel: { set() {} },
          heading: 0,
          avatar: { height: 1.7, animate: vi.fn() },
          sync: vi.fn(),
        },
        rig: { setMode: vi.fn(), firstPerson: false, yaw: 0, pitch: 0, target: { copy() {} }, snap: vi.fn() },
        hud: { notify, dialogOpen: false, closeDialog: vi.fn() },
        offerInteraction: (o: { action: () => void }) => { offered = o; },
      } as unknown as GameCtx;
      const perf = new Performance(ctx, async () => {
        if (fail) throw new Error('exit failed');
        perf.clear();
      });
      perf.start(scene, 'theatre', { x: 0, y: 0, z: 0, pitch: 0 }, vi.fn(), undefined, 1000);
      perf.update(scene, 0.016);
      notify.mockClear();
      offered!.action();
      await new Promise((r) => setTimeout(r, 10));
      expect(perf.active).toBe(true);
      expect(notify).not.toHaveBeenCalled();
      expect(unhandled).toHaveLength(0);

      fail = false;
      offered!.action();
      await Promise.resolve();
      await Promise.resolve();
      expect(perf.active).toBe(false);
      expect(notify).toHaveBeenCalledTimes(1);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('MunicipalVisit.close() ošetří odmítnutý příslib exit(), zachová vstupenku a dovolí odchod zopakovat', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);
    try {
      let fail = true;
      const notify = vi.fn();
      const interiors = {
        current: { type: MUNICIPAL_INTERIOR, name: 'Obecní dům' } as { type: string; name: string } | null,
        exit: async () => {
          if (fail) throw new Error('exit failed');
          interiors.current = null;
        },
      } as unknown as Interiors;
      const ctx = {
        hud: { notify, closeDialog: vi.fn() },
        time: { abs: 10_000 },
        input: { uiOpen: false },
        player: { pos: { x: 0, z: 0 } },
      } as unknown as GameCtx;
      const visit = new MunicipalVisit(ctx, interiors);
      (visit as unknown as { ticket: unknown }).ticket = { start: 0, admitted: true, price: 300, kind: 'adult' };

      (visit as unknown as { close: (f: boolean) => void }).close(true);
      await new Promise((r) => setTimeout(r, 10));
      expect(visit.serialize()).toBeDefined();
      expect(notify).not.toHaveBeenCalled();
      expect(unhandled).toHaveLength(0);

      fail = false;
      (visit as unknown as { close: (f: boolean) => void }).close(true);
      await Promise.resolve();
      await Promise.resolve();
      expect(visit.serialize()).toBeUndefined();
      expect(notify).toHaveBeenCalledTimes(1);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });
});

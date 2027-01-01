import { afterEach, describe, expect, it, vi } from 'vitest';
import { PoliceCustody } from '../../src/law/PoliceCustody';
import { createCustodyCase, type CustodyState } from '../../src/law/custodyLogic';
import { CUSTODY_LEDGER_KEY } from '../../src/save/custodyLedger';

const data = new Map<string, string>();
vi.mock('../../src/settings/device', () => ({ safeStorage: () => ({ getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value) }) }));
const empty: CustodyState = { v: 1, revision: 0, recordUntil: null, active: null, communityServiceDue: false };
function instance() {
  const custody: PoliceCustody = Object.create(PoliceCustody.prototype);
  const ctx = { wanted: { clear: vi.fn() }, cityPos: { x: 0, z: 0 }, player: { mode: 'foot', setVisible: vi.fn() }, hud: { notify: vi.fn() } };
  Object.assign(custody, { state: empty, ctx, saveGame: () => true, policeSites: async () => [] });
  return { custody, ctx };
}
afterEach(() => data.clear());
describe('custody restoration', () => {
  it('clears the ledger for a new game but retains it for an older save', () => {
    const active = createCustodyCase({ wantedLevel: 4, severity: 'serious' }, empty, Date.now());
    const durable = { ...empty, revision: 4, active, communityServiceDue: true };
    data.set(CUSTODY_LEDGER_KEY, JSON.stringify(durable));
    const old = instance(); old.custody.load(undefined); expect(old.custody.currentState.active?.id).toBe(active.id);
    const fresh = instance(); fresh.custody.load(undefined, true);
    expect(fresh.custody.currentState).toEqual(empty);
    expect(JSON.parse(data.get(CUSTODY_LEDGER_KEY) ?? 'null')).toEqual(empty);
  });
  it('relace bez ukládání trvalý záznam nečte ani nepřepíše', () => {
    const durable = { ...empty, revision: 4, recordUntil: Date.now() + 1e9 }, raw = JSON.stringify(durable);
    data.set(CUSTODY_LEDGER_KEY, raw);
    const w = instance(); w.custody.load(undefined, true, true);
    expect(w.custody.record.clean).toBe(true);
    Object.assign(w.ctx, { economy: { spend: vi.fn() } });
    w.custody.identifyFromFootage('brawl');
    expect(w.custody.record.clean).toBe(false);
    expect(data.get(CUSTODY_LEDGER_KEY)).toBe(raw);
  });
  it('zavřené projednání na ulici se znovu otevře a případ nezůstane viset', () => {
    const active = { ...createCustodyCase({ wantedLevel: 2, severity: 'ordinary' }, empty, Date.now()), stage: 'decision' as const, disposition: 'hearing' as const };
    const w = instance(), dialog = vi.fn();
    Object.assign(w.ctx, { hud: { notify: vi.fn(), dialog, closeDialog: vi.fn(), dialogOpen: false }, economy: { spend: vi.fn() }, wanted: { clear: vi.fn() } });
    Object.assign(w.custody, { state: { ...empty, active }, interiors: { current: null } });
    expect(w.custody.isStreetHearing).toBe(true);
    w.custody.update(0.1); w.custody.update(0.1);
    expect(dialog).toHaveBeenCalledTimes(2);
    dialog.mock.lastCall![2][0].action();
    expect(w.custody.currentState.active).toBeNull();
  });
  it('cancels the active case if the station list is unavailable', async () => {
    const active = createCustodyCase({ wantedLevel: 4, severity: 'serious' }, empty, Date.now());
    const w = instance(); Object.assign(w.custody, { state: { ...empty, active } });
    expect(w.custody.restoreAfterLoad()).toBe(true);
    await vi.waitFor(() => expect(w.custody.currentState.active).toBeNull());
    expect(w.ctx.player.mode).toBe('foot'); expect(w.ctx.player.setVisible).toHaveBeenCalledWith(true);
  });
  it.each([
    ['odmítnutí', () => Promise.reject(new Error('síť'))],
    ['404 nebo náhradní HTML', () => Promise.resolve(null)],
  ])('po výpadku stažení služeben uložený případ zůstane a stanice se zkusí znovu (%s)', async (_kind, fail) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const active = createCustodyCase({ wantedLevel: 4, severity: 'serious' }, empty, Date.now());
    const load = vi.fn()
      .mockImplementationOnce(fail)
      .mockResolvedValue({ version: 1, sites: [{ kind: 'police', id: 'p', name: 'stanice', x: 0, z: 0, door: [0, 0], drive: { x: 0, z: 0 } }] });
    const interiors = { scene: null, current: null, busy: false, exitForTransfer: vi.fn(async () => {}), enter: vi.fn() };
    const w = instance();
    // bez náhrady z instance(): zkouší se skutečné načtení seznamu
    delete (w.custody as unknown as { policeSites?: unknown }).policeSites;
    Object.assign(w.ctx, { canTravel: false, outdoors: true, hud: { notify: vi.fn(), dialogOpen: false } });
    Object.assign(w.custody, { state: { ...empty, active }, interiors, loadServices: load, sites: null, sitesLoading: null, sitesFails: 0, sitesRetryAt: 0, awaitingStation: null });
    expect(w.custody.restoreAfterLoad()).toBe(true);
    await vi.waitFor(() => expect(w.ctx.hud.notify).toHaveBeenCalled());
    expect(w.custody.currentState.active?.id).toBe(active.id);
    w.custody.update(0.1);
    expect(load).toHaveBeenCalledOnce();
    vi.setSystemTime(Date.now() + 60_000);
    w.custody.update(0.1);
    await vi.waitFor(() => expect(interiors.enter).toHaveBeenCalledOnce());
    expect(w.custody.currentState.active?.id).toBe(active.id);
    vi.useRealTimers();
  });
  it('načtený seznam bez stanic případ zruší', async () => {
    const active = createCustodyCase({ wantedLevel: 4, severity: 'serious' }, empty, Date.now());
    const w = instance();
    delete (w.custody as unknown as { policeSites?: unknown }).policeSites;
    Object.assign(w.custody, { state: { ...empty, active }, loadServices: async () => ({ version: 1, sites: [] }), sites: null, sitesLoading: null, sitesFails: 0 });
    expect(w.custody.restoreAfterLoad()).toBe(true);
    await vi.waitFor(() => expect(w.custody.currentState.active).toBeNull());
  });
  it('veřejně prospěšná práce počká, až člověk dokončí jinou službu', () => {
    const w = instance(), start = vi.fn(() => true);
    let working = true;
    Object.assign(w.ctx, { canTravel: true, outdoors: false, hud: { notify: vi.fn(), dialogOpen: false } });
    Object.assign(w.custody, { state: { ...empty, communityServiceDue: true }, interiors: { current: null }, jobs: { shift: null, startCommunityService: start }, working: () => working });
    w.custody.update(0.1);
    expect(start).not.toHaveBeenCalled();
    working = false; w.custody.update(0.1);
    expect(start).toHaveBeenCalledOnce();
  });
  it('vstup na stanici je na F, E u stejných dveří patří nástupu do služby', () => {
    const w = instance(), offerInteraction = vi.fn();
    Object.assign(w.ctx, { canTravel: true, outdoors: true, offerInteraction, player: { pos: { x: 1, z: 0 } }, hud: { notify: vi.fn(), dialogOpen: false } });
    Object.assign(w.custody, { sites: [{ kind: 'police', door: [0, 0] }], interiors: { current: null } });
    w.custody.update(0.1);
    // přednost: F „začít rvačku“ s chodcem blíž než dveře vstup nepřebije
    expect(offerInteraction.mock.calls.map(([o]) => [o.key, o.priority])).toEqual([['KeyF', true]]);
  });
  it.each(['už stojí uvnitř', 'interiér se teprve připravuje'])('převoz po načtení nezmizí, když člověk vešel do dveří (%s)', async (kind) => {
    const active = createCustodyCase({ wantedLevel: 4, severity: 'serious' }, empty, Date.now());
    const site = { kind: 'police' as const, id: active.stationId ?? 'p', name: 'stanice', x: 0, z: 0, door: [0, 0], drive: [0, 0] };
    const interiors = {
      scene: kind === 'už stojí uvnitř' ? {} : null as object | null,
      current: null as { type: string } | null,
      entering: kind !== 'už stojí uvnitř',
      get busy() { return !!this.scene || this.entering; },
      exitForTransfer: vi.fn(async () => { interiors.scene = null; }),
      enter: vi.fn(() => { expect(interiors.busy).toBe(false); }),
    };
    const w = instance(); Object.assign(w.custody, { state: { ...empty, active }, interiors, policeSites: async () => [site] });
    expect(w.custody.restoreAfterLoad()).toBe(true);
    if (interiors.entering) {
      await new Promise(resolve => setTimeout(resolve, 20));
      expect(interiors.enter).not.toHaveBeenCalled();
      Object.assign(interiors, { entering: false, scene: {} });
    }
    await vi.waitFor(() => expect(interiors.enter).toHaveBeenCalledOnce());
    expect(interiors.exitForTransfer).toHaveBeenCalledOnce();
    expect(interiors.enter.mock.calls[0]![0 as never]).toBe('police-station');
  });
});

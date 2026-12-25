import { describe, expect, it } from 'vitest';
import {
  addUtcMonths, createCustodyCase, decideCustodyCase, dispositionFor, expireCustodyState,
  markCommunityServiceDone, mergeCustodyStates, nearestPoliceSite, POLICE_CUSTODY_LIMIT_MS, readCustodyState,
  type CustodyState,
} from '../../src/law/custodyLogic';
import { CUSTODY_LEDGER_KEY, readCustodyLedger, writeCustodyLedger } from '../../src/save/custodyLedger';

const empty: CustodyState = { v: 1, revision: 0, recordUntil: null, active: null, communityServiceDue: false };

describe('zadržení po policejním zásahu', () => {
  it('obránce ani při nejvyšší pozornosti neskončí v cele', () => {
    const defender = createCustodyCase({ wantedLevel: 4, severity: 'serious', role: 'defender' }, empty, 1000);
    const initiator = createCustodyCase({ wantedLevel: 4, severity: 'serious', role: 'initiator' }, empty, 1000);
    expect(defender.stage).toBe('street');
    expect(defender.wantedLevel).toBe(3);
    expect(initiator.stage).toBe('transporting');
  });
  it('při nejvyšším stupni zvolí zajištění a nikdy nepřekročí zákonnou mez', () => {
    const now = Date.UTC(2026, 11, 18, 12);
    const low = createCustodyCase({ wantedLevel: 4, severity: 'minor' }, empty, now, 'node/1');
    const serious = createCustodyCase({ wantedLevel: 4, severity: 'serious' }, empty, now, 'node/1');
    expect(low.stage).toBe('transporting');
    expect(low.disposition).toBe('explanation');
    expect(low.releaseAt - now).toBe(2 * 60 * 1000);
    expect(createCustodyCase({ wantedLevel: 4, severity: 'ordinary' }, empty, now).releaseAt - now).toBe(5 * 60 * 1000);
    expect(createCustodyCase({ wantedLevel: 4, severity: 'minor' }, { ...empty, recordUntil: now + 1 }, now).releaseAt - now).toBe(10 * 60 * 1000);
    expect(serious.releaseAt - now).toBe(10 * 60 * 1000);
    expect(serious.legalDeadline - now).toBe(POLICE_CUSTODY_LIMIT_MS);
    expect(serious.releaseAt).toBeLessThanOrEqual(serious.legalDeadline);
  });

  it('při načtení ponechá kratší dobu a starší dlouhou omezí na deset minut od začátku', () => {
    const active = createCustodyCase({ wantedLevel: 4, severity: 'minor' }, empty, 1000);
    expect(readCustodyState({ ...empty, active })?.active?.releaseAt).toBe(active.releaseAt);
    expect(readCustodyState({ ...empty, active: { ...active, releaseAt: 1000 + 30 * 60_000 } })?.active?.releaseAt).toBe(1000 + 10 * 60_000);
  });

  it('odstupňuje vysvětlení, souhlas s pokutou a jednání podle závažnosti i opakování', () => {
    expect(dispositionFor('minor', false)).toBe('explanation');
    expect(dispositionFor('ordinary', false)).toBe('fine');
    expect(dispositionFor('serious', false)).toBe('hearing');
    expect(dispositionFor('minor', true)).toBe('hearing');
  });

  it('po skutečném čase uvolní celu a jako pojistku dodrží 24hodinový strop', () => {
    const now = Date.UTC(2026, 11, 18);
    const active = createCustodyCase({ wantedLevel: 4, severity: 'ordinary' }, empty, now, 'node/1');
    const held: CustodyState = { ...empty, revision: 1, active: { ...active, stage: 'detained' } };
    expect(expireCustodyState(held, active.releaseAt - 1).active?.stage).toBe('detained');
    expect(expireCustodyState(held, active.releaseAt).active?.stage).toBe('decision');
    const overLimit = { ...held, active: { ...held.active!, releaseAt: active.legalDeadline } };
    expect(expireCustodyState(overLimit, active.legalDeadline).active?.stage).toBe('decision');
  });

  it('při jednání uloží herní záznam na 12 kalendářních měsíců a odpracování úklidu', () => {
    const now = Date.UTC(2024, 1, 29, 12);
    const active = createCustodyCase({ wantedLevel: 4, severity: 'serious' }, empty, now, 'node/1');
    const pending = { ...empty, revision: 1, active: { ...active, stage: 'decision' as const } };
    const decided = decideCustodyCase(pending, 'community-service', now);
    expect(decided.recordUntil).toBe(Date.UTC(2025, 1, 28, 12));
    expect(decided.communityServiceDue).toBe(true);
    expect(decided.active).toBeNull();
    expect(markCommunityServiceDone(decided)).toMatchObject({ communityServiceDue: false, revision: decided.revision + 1 });
  });

  it('nepovažuje přestupek za opakovaný po vypršení roční herní lhůty', () => {
    const now = Date.UTC(2027, 0, 1);
    const expired = { ...empty, recordUntil: now - 1 };
    expect(createCustodyCase({ wantedLevel: 4, severity: 'minor' }, expired, now).repeated).toBe(false);
    expect(expireCustodyState(expired, now).recordUntil).toBeNull();
    expect(addUtcMonths(Date.UTC(2024, 1, 29), 12)).toBe(Date.UTC(2025, 1, 28));
  });

  it('zvolí nejbližší OSM služebnu podle vstupu a ignoruje jiné složky IZS', () => {
    const site = (id: string, kind: 'police' | 'fire', x: number, z: number) => ({
      id, kind, door: [x, z] as [number, number], doorSource: 'osm' as const,
      drive: { edge: 1, s: 0, x, z },
    });
    const sites = [site('fire/near', 'fire', 0, 0), site('node/12', 'police', 5, 0), site('node/9', 'police', -5, 0)];
    expect(nearestPoliceSite(sites, { x: 0, z: 0 })?.id).toBe('node/12');
  });

  it('chrání aktivní případ před načtením starší pozice a validuje poškozená data', () => {
    const now = Date.UTC(2026, 11, 18);
    const active = createCustodyCase({ wantedLevel: 4, severity: 'ordinary' }, empty, now, 'node/1');
    const durable: CustodyState = { ...empty, revision: 3, active };
    expect(mergeCustodyStates(empty, durable)).toEqual(durable);
    expect(readCustodyState({ ...durable, active: { ...active, releaseAt: active.legalDeadline + 1 } })).toBeNull();
    expect(readCustodyState({ ...durable, communityServiceDue: 'yes' })).toBeNull();
  });
});

describe('trvalý záznam zajištění', () => {
  it('ověří zápis do odděleného úložiště', () => {
    const entries = new Map<string, string>();
    const storage = {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => { entries.set(key, value); },
      removeItem: (key: string) => { entries.delete(key); },
      clear: () => entries.clear(),
      key: (index: number) => [...entries.keys()][index] ?? null,
      get length() { return entries.size; },
    } as Storage;
    expect(writeCustodyLedger(storage, { ...empty, revision: 1 })).toBe(true);
    expect(storage.getItem(CUSTODY_LEDGER_KEY)).not.toBeNull();
    expect(readCustodyLedger(storage)).toEqual({ ...empty, revision: 1 });
  });
});

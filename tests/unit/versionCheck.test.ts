import { describe, expect, it, vi } from 'vitest';
import { saveAndReload, VersionCheck } from '../../src/ui/versionCheck';

const client = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const update = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const response = (commit: string) => ({ commit, version: `alfa-${commit.slice(0, 9)}` });

describe('nabídka aktualizace', () => {
  it('přeskočí neplatné údaje i neplatný commit otevřené stránky', () => {
    const check = new VersionCheck(client);
    for (const data of [null, 42, { commit: 'unknown' }, { ...response(update), version: '<html>' }]) {
      expect(check.observe(data)).toBeUndefined();
      expect(check.observe(data)).toBeUndefined();
    }
    const invalid = new VersionCheck('unknown');
    expect(invalid.observe(response(update))).toBeUndefined();
    expect(invalid.observe(response(update))).toBeUndefined();
  });

  it('potvrdí jen dva shodné commity za sebou', () => {
    const check = new VersionCheck(client);
    expect(check.observe(response(update))).toBeUndefined();
    expect(check.observe(response('cccccccccccc'))).toBeUndefined();
    expect(check.observe(response(update))).toBeUndefined();
    expect(check.observe(response(update))).toBe(update);
  });

  it('při návratu ke commitu stránky čeká na dvě platné odpovědi i po výpadku', () => {
    const check = new VersionCheck(client.slice(0, 12));
    expect(check.observe(response(client))).toBeUndefined();
    expect(check.observe(response(client))).toBeNull();
    expect(check.observe(response(update))).toBeUndefined();
    expect(check.observe(response(update))).toBe(update);
    expect(check.observe(response(client))).toBeUndefined();
    expect(check.observe(null)).toBeUndefined();
    expect(check.observe(response(client))).toBeUndefined();
    expect(check.observe(response(client))).toBeNull();
  });

  it('po selhání zdroje nabídne novější commit a stejný commit či výpadek ponechá bez hlášky', () => {
    const check = new VersionCheck(client.slice(0, 12));
    expect(check.afterFailure(response(client))).toBeUndefined();
    expect(check.afterFailure(null)).toBeUndefined();
    expect(check.afterFailure(response(update))).toBe(update);
    expect(check.observe(response(client))).toBeUndefined();
    expect(check.observe(response(client))).toBeNull();
  });

  it('stránku obnoví pouze po ověřeném zápisu', async () => {
    const reload = vi.fn(async (prepare: () => boolean) => prepare());
    expect(await saveAndReload(() => false, reload)).toBe('save-failed');
    expect(await saveAndReload(() => { throw Error('plné úložiště'); }, reload)).toBe('save-failed');
    expect(reload).not.toHaveBeenCalled();
    expect(await saveAndReload(() => true, reload)).toBe('reloading');
    expect(reload).toHaveBeenCalledOnce();
  });

  it('těsně před obnovením uloží i postup během čekání', async () => {
    let progress = 1;
    const saves: number[] = [];
    const result = saveAndReload(() => { saves.push(progress); return true; }, async prepare => {
      await Promise.resolve();
      progress = 2;
      return prepare();
    });
    expect(await result).toBe('reloading');
    expect(saves).toEqual([1, 2]);
  });

  it('rozliší selhání posledního zápisu a selhání obnovení', async () => {
    const save = vi.fn(() => true).mockReturnValueOnce(true).mockReturnValueOnce(false);
    expect(await saveAndReload(save, async prepare => prepare())).toBe('save-failed');
    expect(await saveAndReload(save, async prepare => { prepare(); return false; })).toBe('reload-failed');
  });
});

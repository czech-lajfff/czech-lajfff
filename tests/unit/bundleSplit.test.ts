import { webcrypto } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import rawBuildingTiles from '../../src/data/iprBuildingTiles.json';
import { packIprRegistry, unpackIprRegistry, type IprBuildingRegistry } from '../../src/data/iprRegistryPack.mjs';
import { iprDigest } from '../../src/data/iprDigest';
import { iprDigest as iprDigestReexport } from '../../src/data/ipr3d';
import { bootCs, bootEn } from '../../src/i18n/bootStrings';
import { cs, en } from '../../src/i18n/dict';
import { ensureLanguage, getLanguage, setLanguage, t, type TKey } from '../../src/i18n';

describe('iprRegistryPack (kompaktní registr IPR budov pro worldWorker)', () => {
  it('zabalí a rozbalí všechny dlaždice a záznamy beze ztráty dat pro běh hry', () => {
    const src = rawBuildingTiles as unknown as IprBuildingRegistry;
    const packed = packIprRegistry(src);
    const jsonSize = JSON.stringify(src).length;
    // Kompaktní binární tvar musí ušetřit přes 80 % velikosti oproti JSONu
    expect(packed.length).toBeLessThan(jsonSize * 0.2);

    const unpacked = unpackIprRegistry(packed);
    const srcKeys = Object.keys(src);
    expect(Object.keys(unpacked).sort()).toEqual([...srcKeys].sort());

    let total = 0;
    let withSecond = 0;
    for (const file of srcKeys) {
      const orig = src[file] ?? [];
      const out = unpacked[file] ?? [];
      expect(out.length).toBe(orig.length);
      for (let i = 0; i < orig.length; i++) {
        total++;
        expect(out[i].slot).toBe(orig[i].slot);
        expect(out[i].id).toBe(orig[i].id);
        expect(out[i].secondIprId).toBe(orig[i].secondIprId);
        expect(out[i].secondOsmId).toBe(orig[i].secondOsmId);
        if (orig[i].secondIprId !== undefined || orig[i].secondOsmId !== undefined) {
          withSecond++;
          expect(out[i].iprId).toBe(orig[i].iprId);
        }
      }
    }
    expect(srcKeys.length).toBeGreaterThan(500);
    expect(total).toBeGreaterThan(19_000);
    expect(withSecond).toBeGreaterThan(0);
  });

  it('je deterministický a správně ošetří prázdný registr', () => {
    const src = rawBuildingTiles as unknown as IprBuildingRegistry;
    expect(packIprRegistry(src)).toBe(packIprRegistry(src));
    expect(unpackIprRegistry(packIprRegistry({}))).toEqual({});
  });

  it('iprDigest z iprDigest.ts je totožný s re-exportem v ipr3d.ts', async () => {
    expect(iprDigest).toBe(iprDigestReexport);
    vi.stubGlobal('crypto', webcrypto);
    try {
      const sample = new Uint8Array([1, 2, 3, 4]);
      expect(await iprDigest(sample)).toBe('9f64a747e1b97f131fabb6b447296c9b6f0201e79fb3c5356e6c77e89b6a806a');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('i18n bootStrings a líné načítání jazyka', () => {
  it('každý klíč v bootCs a bootEn přesně odpovídá hlavnímu slovníku dict.ts', () => {
    expect(Object.keys(bootCs).sort()).toEqual(Object.keys(bootEn).sort());
    for (const [k, v] of Object.entries(bootCs)) {
      expect(v, `bootCs["${k}"] neodpovídá dict.ts`).toEqual((cs as Record<string, unknown>)[k]);
    }
    for (const [k, v] of Object.entries(bootEn)) {
      expect(v, `bootEn["${k}"] neodpovídá dict.ts`).toEqual((en as Record<string, unknown>)[k]);
    }
  });

  it('ensureLanguage a setLanguage přepínají jazyk konzistentně', async () => {
    const prev = getLanguage();
    try {
      await ensureLanguage('en');
      setLanguage('en');
      expect(getLanguage()).toBe('en');
      expect(t('ui.play')).toBe('Start');
      await ensureLanguage('cs');
      setLanguage('cs');
      expect(getLanguage()).toBe('cs');
      expect(t('ui.play')).toBe('Spustit');
    } finally {
      setLanguage(prev);
    }
  });

  it('všechny literální klíče z tIn(\'cs\'|\'en\', …) v src/ jsou v bootCs i bootEn', () => {
    const keys = new Set<string>();
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) { walk(full); continue; }
        if (!name.endsWith('.ts') && !name.endsWith('.mjs')) continue;
        const src = readFileSync(full, 'utf8');
        for (const m of src.matchAll(/\btIn\(\s*['"](?:cs|en)['"]\s*,\s*['"]([^'"]+)['"]/g)) {
          keys.add(m[1]);
        }
      }
    };
    walk(join(process.cwd(), 'src'));
    expect(keys.size).toBeGreaterThanOrEqual(12);
    for (const k of keys) {
      expect(k in bootCs, `klíč "${k}" z tIn() chybí v bootCs`).toBe(true);
      expect(k in bootEn, `klíč "${k}" z tIn() chybí v bootEn`).toBe(true);
    }
  });

  it('v režimu produkčního zavaděče (jen jeden jazyk načtený) tIn pro druhý jazyk nikdy nevrátí klíč', async () => {
    const checkSingleLangMode = async (activeLang: 'cs' | 'en') => {
      vi.resetModules();
      const loadedLangs: string[] = [];
      vi.doMock('../../src/i18n/dictLoader', () => ({
        initialDicts: {},
        loadLangDict: async (lang: 'cs' | 'en') => {
          loadedLangs.push(lang);
          return lang === 'cs' ? cs : en;
        },
      }));
      try {
        const i18n = await import('../../src/i18n');
        const { VENUES } = await import('../../src/attractions/calendar');
        const { spokenDistance } = await import('../../src/roads/navLogic');

        i18n.setLanguage(activeLang);
        // Upozornění se vykreslí synchronně, než se dokončí načtení slovníku.
        expect(i18n.t('ui.compat.cellular')).toBe((activeLang === 'cs' ? cs : en)['ui.compat.cellular']);
        await i18n.ensureLanguage(activeLang);
        expect(loadedLangs).toEqual([activeLang]);

        // Všechny vstupenky v calendar.ts i districtVisitSites.ts musí mít oba jazyky bez dotažení druhého chunku
        for (const [id, venue] of Object.entries(VENUES)) {
          expect(venue.ticket, `${id}.ticket v režimu ${activeLang}`).not.toMatch(/^[a-z]+\.[a-zA-Z.]+$/);
          expect(venue.ticketEn, `${id}.ticketEn v režimu ${activeLang}`).not.toMatch(/^[a-z]+\.[a-zA-Z.]+$/);
          expect(venue.ticket.length).toBeGreaterThan(3);
          expect(venue.ticketEn.length).toBeGreaterThan(3);
        }

        // Česká hlášení přívozů i při aktivní angličtině (bez dotažení cs chunku)
        expect(i18n.tIn('cs', 'ferry.announceNext', { name: 'Podbaba' })).toBe('Příští přístaviště: Podbaba.');
        expect(i18n.tIn('cs', 'ferry.announceHere', { name: 'Podbaba' })).toBe('Přístaviště: Podbaba.');
        expect(loadedLangs).toEqual([activeLang]);

        // Hlasová navigace v aktivním jazyce
        expect(spokenDistance(300)).not.toContain('nav.say.');

        // Neznámý (ne-boot) klíč pro druhý jazyk nesmí vrátit syrový klíč a spustí načtení na pozadí
        const otherLang = activeLang === 'cs' ? 'en' : 'cs';
        const fallbackKey: TKey = 'ui.saveExport';
        const immediate = i18n.tIn(otherLang, fallbackKey);
        expect(immediate).not.toBe(fallbackKey);
        expect(immediate).toBe(activeLang === 'cs' ? cs[fallbackKey] : en[fallbackKey]);
        await i18n.ensureLanguage(otherLang);
        expect(loadedLangs).toEqual([activeLang, otherLang]);
        expect(i18n.tIn(otherLang, fallbackKey)).toBe(otherLang === 'cs' ? cs[fallbackKey] : en[fallbackKey]);
      } finally {
        vi.doUnmock('../../src/i18n/dictLoader');
        vi.resetModules();
      }
    };

    await checkSingleLangMode('en');
    await checkSingleLangMode('cs');
  });
});

import { afterEach, describe, expect, it } from 'vitest';
import { crashPrimaryText } from '../../src/ui/CrashScreen';
import { setLanguage, t } from '../../src/i18n';
import { applyPreset, defaultSettings } from '../../src/settings/Settings';
import { lowerAfterFailure, nextStart, NO_FALLS, saferLevel } from '../../src/settings/startGuard';

afterEach(() => setLanguage('cs'));

describe('obrazovka pádu po ztrátě grafiky', () => {
  it('po pádu Ultra při načítání nabídne pokračování ve Vysoké', () => {
    const settings = applyPreset(defaultSettings(), 'ultra');
    const next = nextStart(settings, { level: 'ultra', state: 'failed' }, NO_FALLS, 'ultra', 1);
    expect(next.lowering?.to).toBe('high');
    expect(saferLevel('ultra', 'ultra')).toBe('high');
    expect(crashPrimaryText(next.lowering!.to)).toBe('Pokračovat ve Vysoké');
    expect(crashPrimaryText(next.lowering!.to)).not.toBe(t('crash.reload'));
  });

  it('po ztrátě ověřené Ultra slíbí Vysokou i když zařízení doporučuje Střední', () => {
    const settings = applyPreset(defaultSettings(), 'ultra');
    const lost = { level: 'ultra' as const, state: 'lost' as const };
    // samotné saferLevel by tu vzalo doporučenou Střední, příští start ale jde jen o stupeň níž
    expect(saferLevel('ultra', 'medium')).toBe('medium');
    expect(lowerAfterFailure(settings, lost, 'medium')?.to).toBe('high');
    expect(nextStart(settings, lost, NO_FALLS, 'medium', 1).lowering?.to).toBe('high');
    expect(crashPrimaryText(lowerAfterFailure(settings, lost, 'medium')!.to)).toBe('Pokračovat ve Vysoké');
  });

  it('nižší náhradní úroveň pojmenuje a bez snížení nechá obnovení stránky', () => {
    expect(crashPrimaryText('medium')).toBe('Pokračovat v úrovni Střední');
    expect(crashPrimaryText(null)).toBe(t('crash.reload'));
    setLanguage('en');
    expect(crashPrimaryText('high')).toBe('Continue at High quality');
  });
});

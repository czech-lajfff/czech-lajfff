import { describe, expect, it } from 'vitest';
import { GameTime } from '../core/GameTime';
import { sanitizeSave } from '../save/Save';
import { MUNICIPAL_DURATION, MUNICIPAL_LATE, MUNICIPAL_MAYOR_OPEN, municipalPhase, municipalStop, municipalTicket } from './municipalTour';

const start = Date.UTC(2026, 11, 11, 12) / 1000;
const ticket = municipalTicket(start - 123.45, 13 * 3600 - 123.45, [780, 'en']);
const admitted = { ...ticket, admitted: true };

describe('Prohlídka Obecního domu', () => {
  it('váže nákup na konkrétní sekundu a jazyk termínu, nikoli na okamžik platby', () => {
    expect(ticket).toEqual({ start, minute: 780, language: 'en', admitted: false });
    expect(municipalPhase(ticket, start - 0.01)).toBe('waiting');
    expect(municipalPhase(ticket, start)).toBe('boarding');
    expect(municipalPhase(ticket, start + MUNICIPAL_LATE - 0.01)).toBe('boarding');
    expect(municipalPhase(ticket, start + MUNICIPAL_LATE)).toBe('missed');
    expect(municipalPhase(ticket, start + 86400)).toBe('missed');
  });

  it('vede skupinu nejdřív do síně, potom do sálu, a končí hodinu od termínu', () => {
    expect(municipalStop(0)).toMatchObject({ cue: 'welcome', walking: false });
    expect(municipalStop(125)).toMatchObject({ cue: 'followHall', walking: true });
    expect(municipalStop(133)).toMatchObject({ z: 1, cue: 'hall', walking: false });
    expect(municipalStop(MUNICIPAL_MAYOR_OPEN - 0.01).cue).toBe('lobby');
    expect(municipalStop(MUNICIPAL_MAYOR_OPEN + 10)).toMatchObject({ z: 19.7, cue: 'mayor' });
    expect(municipalStop(3599).cue).toBe('farewell');
    expect(municipalPhase(admitted, start + MUNICIPAL_DURATION - 0.01)).toBe('tour');
    expect(municipalPhase(admitted, start + MUNICIPAL_DURATION)).toBe('finished');
  });

  it('neztratí plynulý postup přes půlnoc (hypotetický noční termín)', () => {
    const clock = new GameTime(undefined, () => Date.UTC(2026, 11, 11, 22, 49));
    const night = { ...municipalTicket(clock.abs, clock.seconds, [23 * 60 + 50, 'fr']), admitted: true };
    const day = clock.day;
    clock.seconds = 23 * 3600 + 50 * 60;
    clock.advance(15 * 60);
    expect(clock.day).toBe(day + 1);
    expect(clock.abs - night.start).toBe(15 * 60);
    expect(municipalPhase(night, clock.abs)).toBe('tour');
    clock.advance(45 * 60);
    expect(municipalPhase(night, clock.abs)).toBe('finished');
  });

  it('načte zakoupený i rozpracovaný termín; starý či poškozený save funguje bez něj', () => {
    const def = { pos: [0, 0] as [number, number], heading: 0, money: 500 };
    expect(sanitizeSave({ v: 4, photos: ['obecni'] }, def)).toMatchObject({ photos: ['obecni'], municipal: undefined });
    for (const municipal of [ticket, admitted])
      expect(sanitizeSave({ v: 5, municipal }, def)?.municipal).toEqual(municipal);
    expect(sanitizeSave({ v: 5, municipal: { ...ticket, start: NaN } }, def)?.municipal).toBeUndefined();
  });
});

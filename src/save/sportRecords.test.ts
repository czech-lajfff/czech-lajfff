import { describe, expect, it } from 'vitest';
import { sanitizeSave, SAVE_VERSION, type SaveDefaults } from './Save';
import { readSportRecords, recordSportGhost, recordSportResult } from './sportRecords';
import { SportSession } from '../sports/SportSession';

const def: SaveDefaults = { pos: [0, 0], heading: 0, money: 1500 };

describe('místní sportovní rekordy', () => {
  it('chybějící tabulky ze starého i současného uložení se načtou jako prázdné', () => {
    const sport = new SportSession({ simTime: 0, canTravel: true, player: { pos: { x: 0, y: 0, z: 0 }, godMode: false } });
    for (const v of [1, SAVE_VERSION]) {
      const save = sanitizeSave({ v, pos: [1, 2] }, def)!;
      expect(save.pos).toEqual([1, 2]);
      sport.load(save.sportRecords);
      expect(sport.serialize()).toEqual({ routeTimes: {}, disciplineScores: {}, routeGhosts: {} });
    }
  });

  it('nejkratší čas je po trasách, nejvyšší skóre po disciplínách; přežijí JSON uložení', () => {
    let records = readSportRecords();
    const add = (routeId: string, discipline: string, seconds: number, score: number) => {
      records = recordSportResult(records, { routeId, discipline, seconds, score });
    };
    add('letna', 'beh', 25, 100);
    add('letna', 'beh', 27, 150);
    add('letna', 'beh', 23, 85);
    add('stromovka', 'beh', 18, 30);
    add('prazacka', 'prkno', 30, 200);
    expect(records).toEqual({ routeTimes: { letna: 23, stromovka: 18, prazacka: 30 }, disciplineScores: { beh: 150, prkno: 200 }, routeGhosts: {} });
    const serialized = JSON.stringify({ v: SAVE_VERSION, sportRecords: records });
    expect(sanitizeSave(JSON.parse(serialized), def)?.sportRecords).toEqual(records);
  });

  it('běh bez záznamu pohybu obnoví čas i nulové skóre, nevytvoří ducha', () => {
    const records = recordSportResult(readSportRecords(), { routeId: 'letna-test', discipline: 'beh-test', seconds: 1.4, score: 0 });
    const sport = new SportSession({ simTime: 0, canTravel: true, player: { pos: { x: 0, y: 0, z: 0 }, godMode: false } });
    sport.load(JSON.parse(JSON.stringify(records)));
    expect(sport.serialize()).toEqual({ routeTimes: { 'letna-test': 1.4 }, disciplineScores: { 'beh-test': 0 }, routeGhosts: {} });
  });

  it('basketbalové utkání připíše skóre bez falešného času na trase', () => {
    const source = { simTime: 0, canTravel: true, player: { pos: { x: 0, y: 0, z: 0 }, godMode: false } };
    const sport = new SportSession(source);
    expect(sport.startScore('basketball-433244966', 'basketball_1v1')).toBe(true);
    sport.trick('basketball-shot', 2); sport.land(true);
    source.simTime = 0.5;
    sport.update();
    expect(sport.finishScore()).toBe(true);
    expect(sport.serialize()).toEqual({ routeTimes: {}, disciplineScores: { basketball_1v1: 2 }, routeGhosts: {} });
  });

  it('známka doplněná po průjezdu cílem se uloží přes stejnou SportSession a ponechá nejlepší čas', () => {
    const source = { simTime: 0, canTravel: true, player: { pos: { x: 0, y: 1, z: 0 }, godMode: false } };
    const sport = new SportSession(source);
    const route = { id: 'stvanice-swim', discipline: 'swim', maxStep: 10, gates: [
      { a: { x: 2, z: 2 }, b: { x: 2, z: -2 }, minY: 0, maxY: 2 },
    ] };
    expect(sport.start(route)).toBe(true);
    source.simTime = 4;
    source.player.pos.x = 4;
    sport.update();
    expect(sport.current).toMatchObject({ state: 'done', result: { seconds: 2 } });
    sport.grade(82);
    expect(sport.current).toMatchObject({ state: 'done', result: { score: 82 } });
    expect(sport.serialize()).toEqual({ routeTimes: { 'stvanice-swim': 2 }, disciplineScores: { swim: 82 }, routeGhosts: {} });
    sport.grade(70);
    expect(sport.serialize().disciplineScores.swim).toBe(82);
  });

  it('vyřadí poškozené hodnoty a ID přitom nezamění za vlastnosti prototypu', () => {
    const records = readSportRecords({
      routeTimes: { a: 10, b: -1, c: Infinity, d: '20', e: NaN, f: 0, 'a<b': 11 },
      disciplineScores: { run: 0, a: 1.5, b: -1, c: NaN },
    });
    expect(records).toEqual({ routeTimes: { a: 10 }, disciplineScores: { run: 0 }, routeGhosts: {} });
    const withRecord = recordSportResult(records, { routeId: 'constructor', discipline: 'constructor', seconds: 1, score: 2 });
    expect(withRecord.routeTimes.constructor).toBe(1);
    expect(withRecord.disciplineScores.constructor).toBe(2);
  });

  it('uchovává ducha a mezičasy jen tehdy, když odpovídají současnému osobnímu rekordu', () => {
    let records = recordSportResult(readSportRecords(), { routeId: 'loop', discipline: 'beh', seconds: 12, score: 0 });
    const ghost = { seconds: 12, samples: [0, 0, 0, 0, 3, 5, 0, 0, 12, 0, 0, 0], splits: [{ distanceMeters: 1000, seconds: 3 }] };
    records = recordSportGhost(records, 'loop', ghost);
    expect(records.routeGhosts.loop).toEqual(ghost);
    const saved = sanitizeSave({ v: SAVE_VERSION, pos: [1, 2], sportRecords: records }, def)!;
    expect(saved.sportRecords).toEqual(records);
    records = recordSportResult(records, { routeId: 'loop', discipline: 'beh', seconds: 11, score: 0 });
    expect(records.routeGhosts.loop).toBeUndefined();
    const older = readSportRecords({ routeTimes: { loop: 11 }, routeGhosts: { loop: ghost } });
    expect(older.routeGhosts.loop).toBeUndefined();
  });
});

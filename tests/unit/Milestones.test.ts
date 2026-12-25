import { describe, expect, it, vi } from 'vitest';
import { Milestones } from '../../src/activities/Milestones';
import type { GameCtx } from '../../src/core/ctx';
import { LANDMARKS, isGameplayTarget } from '../../src/data/landmarks';
import { toLocal } from '../../src/geo/proj';
import { fmtDate, t, type TKey } from '../../src/i18n';
import type { Phone } from '../../src/ui/Phone';
import type { Job } from '../../src/activities/jobs/shift';

function setup(enabled = true) {
  const notify = vi.fn();
  const raw = {
    player: { godMode: false, pos: { x: 0, z: 0 }, speed: 3 },
    time: { today: { y: 2026, m: 12, d: 10, wd: 4 }, seconds: 12 * 3600 },
    canTravel: true,
    hud: { notify },
  };
  const phone = { extraApps: [] as unknown[] };
  const app = new Milestones(raw as unknown as GameCtx, phone as unknown as Phone, enabled, () => ({ weather: 'clear' }));
  return { raw, phone, app, notify };
}

const unlocked = (name: string) => [t('progress.unlocked', { name }), 'good', 5000] as const;

describe('Milestones', () => {
  it('zapnutá aplikace se registruje do telefonu, vypnutá ne', () => {
    const on = setup(true);
    expect(on.phone.extraApps).toEqual([on.app]);
    const off = setup(false);
    expect(off.phone.extraApps).toEqual([]);
    expect(on.app.id).toBe('milestones');
  });

  it('načtení zahodí neplatné záznamy, migruje kariéry a sporty a připraví dnešní úkoly', () => {
    const s = setup();
    s.app.load(null, {
      careers: [
        { kind: 'taxi', completed: 3 },
        { kind: 'bus', completed: 0 },
        { kind: 'not-a-career', completed: 2 },
      ],
      sports: ['race', 'race', 'Bad Sport!', 'swim_2'],
    });
    const state = s.app.serialize();
    expect(state.careers).toEqual(['taxi']);
    expect(state.sports).toEqual(['race', 'swim_2']);
    expect(state.shifts).toEqual([]);
    expect(state.daily?.date).toBe('2026-12-10');
    expect(state.daily?.challenges).toHaveLength(3);
  });

  it('kariéra, sport a jejich volání jako race odemknou hlášení jen poprvé; neznámý druh nic nezaznamená', () => {
    const s = setup();
    s.app.onCareerComplete('taxi');
    expect(s.app.serialize().careers).toEqual(['taxi']);
    expect(s.notify).toHaveBeenCalledWith(...unlocked(t('progress.career.taxi')));
    s.app.onCareerComplete('taxi');
    expect(s.app.serialize().careers).toEqual(['taxi']);
    expect(s.notify.mock.calls.filter(c => c[0] === t('progress.unlocked', { name: t('progress.career.taxi') }))).toHaveLength(1);

    s.app.onCareerComplete('not-a-career');
    expect(s.app.serialize().careers).toEqual(['taxi']);

    s.app.onCareerComplete('race');
    expect(s.app.serialize().sports).toEqual(['race']);
    expect(s.notify).toHaveBeenCalledWith(...unlocked(t('progress.badge.sports')));
    s.app.onSportComplete('race');
    expect(s.app.serialize().sports).toEqual(['race']);
    s.app.onSportComplete('Bad Sport!');
    expect(s.app.serialize().sports).toEqual(['race']);
  });

  it('start směny plní denní úkol, odznak dá až dokončení; denní fotka úkol rovněž splní', () => {
    const s = setup();
    s.app.load(null);
    const board = s.app.serialize().daily!;
    const shift = board.challenges.find(c => c.kind === 'shift')!;
    const photo = board.challenges.find(c => c.kind === 'photo')!;

    s.app.onShiftStart(shift.target as Job);
    expect(s.app.serialize().shifts).toEqual([]);
    expect(s.app.serialize().daily!.challenges.find(c => c.id === shift.id)?.done).toBe(true);

    s.app.onShiftComplete(shift.target as Job);
    expect(s.app.serialize().shifts).toEqual([shift.target]);
    expect(s.notify).toHaveBeenCalledWith(...unlocked(t(`jobs.${shift.target}` as TKey)));

    s.app.onPhoto(photo.target);
    expect(s.app.serialize().daily!.challenges.find(c => c.id === photo.id)?.done).toBe(true);
  });

  it('v božském režimu a při vypnuté aplikaci se nic nezaznamenává', () => {
    const god = setup();
    god.raw.player.godMode = true;
    god.app.onCareerComplete('taxi');
    god.app.onSportComplete('race');
    god.app.onShiftComplete('stall');
    god.app.onPhoto('orloj');
    god.app.update(0.016, 0);
    expect(god.app.serialize()).toMatchObject({ careers: [], sports: [], shifts: [], seasons: [], daily: null });
    expect(god.notify).not.toHaveBeenCalled();

    const off = setup(false);
    off.app.onCareerComplete('taxi');
    off.app.onShiftComplete('stall');
    expect(off.app.serialize()).toMatchObject({ careers: [], shifts: [] });
  });

  it('běžná chůze se počítá, teleport ne a ztráta možnosti cestovat nebo nulový krok polohu resetuje', () => {
    const s = setup();
    s.app.load(null);
    const winter = () => s.app.serialize().seasonMeters.winter;

    s.raw.player.pos.x = 0;
    s.app.update(0.016, 0);
    expect(winter()).toBe(0);
    s.raw.player.pos.x = 1;
    s.app.update(0.016, 0);
    expect(winter()).toBe(1);

    s.raw.player.pos.x = 101;
    s.app.update(0.016, 0);
    expect(winter()).toBe(1);
    s.raw.player.pos.x = 102;
    s.app.update(0.016, 0);
    expect(winter()).toBe(2);

    s.raw.canTravel = false;
    s.raw.player.pos.x = 103;
    s.app.update(0.016, 0);
    s.raw.canTravel = true;
    s.raw.player.pos.x = 104;
    s.app.update(0.016, 0);
    expect(winter()).toBe(2);
    s.raw.player.pos.x = 105;
    s.app.update(0.016, 0);
    expect(winter()).toBe(3);

    s.raw.player.pos.x = 106;
    s.app.update(0, 0);
    s.raw.player.pos.x = 107;
    s.app.update(0.016, 0);
    expect(winter()).toBe(3);
    s.raw.player.pos.x = 108;
    s.app.update(0.016, 0);
    expect(winter()).toBe(4);
  });

  it('dosažení 250 m v sezóně a 100 m v noci odemkne sezónní i noční odznak', () => {
    const s = setup();
    s.app.load({ seasonMeters: { winter: 249, spring: 0, summer: 0, autumn: 0 }, nightMeters: 99 });
    s.app.update(0.016, 0.6);
    s.raw.player.pos.x = 1;
    s.app.update(0.016, 0.6);
    const state = s.app.serialize();
    expect(state.seasonMeters.winter).toBe(250);
    expect(state.seasons).toEqual(['winter']);
    expect(state.nightMeters).toBe(100);
    expect(state.night).toBe(true);
    expect(s.notify).toHaveBeenCalledWith(...unlocked(t('progress.season.winter')));
    expect(s.notify).toHaveBeenCalledWith(...unlocked(t('progress.badge.night')));
  });

  it('příchod k dennímu místu návštěvy úkol splní až druhým snímkem, kdy už je pohyb změřený', () => {
    const s = setup();
    s.app.load(null);
    const visit = s.app.serialize().daily!.challenges.find(c => c.kind === 'visit')!;
    const target = LANDMARKS.find(l => l.id === visit.target)!;
    const [x, z] = toLocal(target.lat, target.lon);
    s.raw.player.pos = { x, z };
    s.app.update(0.016, 0);
    expect(s.app.serialize().daily!.challenges.find(c => c.id === visit.id)?.done).toBe(false);
    s.raw.player.pos.x += 0.5;
    s.app.update(0.016, 0);
    expect(s.app.serialize().daily!.challenges.find(c => c.id === visit.id)?.done).toBe(true);
    expect(s.notify).toHaveBeenCalledWith(t('progress.challengeDone', { done: 1, total: 3 }), 'good', 4000);
  });

  it('otevření aplikace ukáže dnešní úkoly a průběh a po změně dne desku přegeneruje', () => {
    const s = setup();
    s.app.load(null);
    const [title, body] = s.app.open();
    expect(title).toBe(t('progress.title'));
    expect(body).toContain('<b>0/3</b>');
    expect(body).toContain(fmtDate(new Date('2026-12-10T12:00:00'), { dateStyle: 'full' }));
    expect(body).toContain(t('progress.noReward'));

    s.raw.time.today.d = 11;
    const [, nextBody] = s.app.refresh();
    expect(s.app.serialize().daily?.date).toBe('2026-12-11');
    expect(nextBody).toContain(fmtDate(new Date('2026-12-11T12:00:00'), { dateStyle: 'full' }));
    expect(nextBody).toContain('<b>0/3</b>');
  });

  // Dříve chyba: odznak i denní fotka počítaly všechny LANDMARKS včetně
  // noGameplayTarget hřbitova, zatímco PhotoPass takové místo nikdy nevezme do taken.
  it('odznak za všechny fotky a denní fotka počítají jen hratelné památky', () => {
    const s = setup();
    const gameplay = LANDMARKS.filter(isGameplayTarget);
    const last = gameplay[gameplay.length - 1];
    const taken = new Set(gameplay.map(l => l.id));
    s.app.setPhotoTaken(taken);
    s.app.onPhoto(last.id);
    expect(s.notify).toHaveBeenCalledWith(t('progress.unlocked', { name: t('progress.badge.allPhotos') }), 'good', 6500);
    const [, body] = s.app.open();
    // Získaný odznak ukazuje „Získáno“ místo zlomku; před opravou by tu bylo 60/61 a „Zatím nezískáno“.
    expect(body).toContain(t('progress.badge.allPhotos'));
    expect(body).toContain(t('progress.earned'));
    expect(body).not.toContain(`${gameplay.length}/${LANDMARKS.length}`);

    // Denní fotka nesmí nikdy cílit na památku, kterou PhotoPass nevezme.
    const daily = setup();
    for (let offset = 0; offset < 365; offset++) {
      const date = new Date(Date.UTC(2027, 0, 1 + offset));
      daily.raw.time.today = { y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate(), wd: date.getUTCDay() };
      daily.app.load(null);
      const photo = daily.app.serialize().daily!.challenges.find(c => c.kind === 'photo')!;
      const target = LANDMARKS.find(l => l.id === photo.target)!;
      expect(isGameplayTarget(target)).toBe(true);
    }
  });
});

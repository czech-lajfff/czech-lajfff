import { Scene } from 'three';
import { expect, it, vi } from 'vitest';
import { Fountain } from '../../src/attractions/Fountain';
import type { Attractions } from '../../src/attractions/Attractions';
import { FOUNTAIN_RENT } from '../../src/attractions/calendar';

/** Otevře dialog pronájmu u budky večer ve 22 h a vrátí potvrzovací tlačítko. */
function opened() {
  const options: { action: () => void }[] = [];
  const spend = vi.fn(() => true);
  const a = {
    hour: 22, night: 1, day: new Date(2027, 6, 10),
    ctx: {
      scene: new Scene(), canTravel: true, player: { mode: 'foot', pos: { x: 0, y: 0, z: 0 } },
      economy: { spend }, hud: { notify: vi.fn(), dialog: (_: string, __: string, o: typeof options) => options.push(...o) },
      audio: { coin() {}, context: null, muted: true },
    },
  };
  const fountain = new Fountain(a as unknown as Attractions);
  Object.assign(a.ctx.player.pos, fountain.booth);
  fountain.rent();
  expect(options).toHaveLength(1);
  return { a, fountain, spend, confirm: options[0].action };
}

it('pronájem potvrzený u budky strhne cenu a spustí show', () => {
  const { fountain, spend, confirm } = opened();
  confirm();
  expect(spend).toHaveBeenCalledWith(FOUNTAIN_RENT, expect.any(String));
  expect(fountain.running).toBe(true);
});

it.each([
  ['po 23:30', (s: ReturnType<typeof opened>) => { s.a.hour = 23.75; }],
  ['za běžící show', (s: ReturnType<typeof opened>) => { s.fountain.startShow(); }],
  ['uvnitř budovy', (s: ReturnType<typeof opened>) => { s.a.ctx.canTravel = false; }],
  ['po odchodu od budky', (s: ReturnType<typeof opened>) => { s.a.ctx.player.pos.x += 20; }],
])('dialog potvrzený %s nic nestrhne', (_, change) => {
  const state = opened();
  change(state);
  state.confirm();
  expect(state.spend).not.toHaveBeenCalled();
});

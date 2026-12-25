import { expect, it } from 'vitest';
import { offerMarketSale, saleCounter, type SaleCtx } from '../../src/city/marketSale';
import { isAlcoholicDrink } from '../../src/player/alcohol';
import { HUT_GOODS } from '../../src/city/ultra/ultraHut';
import type { Interaction } from '../../src/core/ctx';
import type { MarketSite } from '../../src/world/Landmarks';
import type { TKey } from '../../src/i18n';

/** čtyři stánky v řadě, každý jiný druh zboží, pultem k jihu (+z) */
const all = [0, 1, 2, 3].map((i) => ({ x: i * 6, y: 0, z: 0, heading: 0, length: 2.5, width: 3.6, bottom: 0, top: 3.3 }));
const site = { all, stalls: all, counters: null, shown: () => true } as unknown as MarketSite;
const keys = (x: number, z = 2, s = site) => saleCounter(s, { x, y: 0, z })?.items.map((i) => i.key) ?? null;

function shop(hours: number, { money = 1000, refuse = null as TKey | null, x = 0 } = {}) {
  const offers: Interaction[] = [], bought: TKey[] = [], notes: string[] = [], state = { money, hours };
  let choices: { label: string; action: () => void }[] = [];
  const player = { mode: 'foot', stamina: 0.2, pos: { x, y: 0, z: 2 } };
  const ctx = {
    outdoors: true, canTravel: true, player, audio: { coin: () => {} }, time: { today: { y: 2026, m: 12, d: 22 }, get hours() { return state.hours; } },
    economy: { spend: (n: number) => state.money >= n && (state.money -= n, true) },
    hud: { notify: (s: string) => notes.push(s), dialog: (_: string, __: string, list: typeof choices) => { choices = list; } },
    offerInteraction: (i: Interaction) => offers.push(i),
  } as unknown as SaleCtx;
  offerMarketSale(ctx, site, { refuse: (k) => (isAlcoholicDrink(k) ? refuse : null), onBuy: (k) => bought.push(k) });
  offers[0]?.action();
  return { offers, choices, bought, notes, state, player };
}

it('stánek prodává jen to, co má na pultu; ozdoby nic neslibují', () => {
  expect(HUT_GOODS).toEqual(['svarak', 'pecivo', 'ozdoby', 'uzeniny']);
  expect([0, 6, 12, 18].map((x) => keys(x))).toEqual([['item.mulledWine', 'item.punch', 'item.tea'], ['item.trdelnik'], null, ['item.sausage', 'item.tea', 'item.lemonade']]);
});
it('kupuje se jen před pultem, ne za stánkem ani z dálky', () => {
  expect([keys(0, -2), keys(0, 5), keys(3, 2)]).toEqual([null, null, null]);
});
it('v nízké kvalitě neprodávají stánky, které tam nestojí', () => {
  expect(keys(18, 2, { ...site, stalls: all.slice(0, 2) })).toBeNull();
});
it('nákup strhne cenu a ohlásí se jednou, výdrž doplní až snědené jídlo', () => {
  const s = shop(15, { x: 18 });
  s.choices[0].action();
  expect([s.state.money, s.bought, s.player.stamina]).toEqual([820, ['item.sausage'], 0.2]);
});
it('zavřený stánek neprodává, ani když trh zavře s otevřenou nabídkou', () => {
  expect(shop(23).offers).toHaveLength(0);
  const s = shop(21.9);
  s.state.hours = 22.1; s.choices[0].action();
  expect([s.state.money, s.bought]).toEqual([1000, []]);
});
it('opilému svařák nenalejí, bez peněz se nic nekoupí', () => {
  const drunk = shop(15, { refuse: 'condition.refused' });
  drunk.choices[0].action();
  expect([drunk.state.money, drunk.bought, drunk.notes.length]).toEqual([1000, [], 1]);
  drunk.choices[1].action();
  expect(drunk.bought).toEqual([]);
  drunk.choices[2].action();
  expect(drunk.bought).toEqual(['item.tea']);
  const poor = shop(15, { money: 50 });
  poor.choices[0].action();
  expect([poor.state.money, poor.bought]).toEqual([50, []]);
});

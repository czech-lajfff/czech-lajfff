// Pro page.evaluate. Přejezdy zkrátíme, vyzvednutí i předání potvrzuje skutečná nabídka E.
export async function courierRun(impact = false) {
  const g = window.game, c = g.roads.courier, vm = g.vehicles;
  await g.roads.ready;
  const bike = vm.vehicles.find(v => v.kind === 'ebike' && !v.occupied);
  vm.enter(bike);
  c.makeOffers();
  if (!c.offers.length) throw Error('Chybí nabídka kurýra');
  c.accept(c.offers[0]);
  const wallet = g.economy.money, n = c.stats.deliveries, count = 1 + c.pending.length;
  const { shop, limit, base } = c.order;
  g.missions.cancel('taxi:1'); // opožděné odhlášení nesmí zrušit rozvoz
  const confirm = ({ x, z }, dt) => {
    g.player.pos.set(x, g.collision.groundAt(x, z, g.terrain.heightAt(x, z) + 1).y, z);
    const standNear = person => {
      for (let i = 0; i < 16; i++) {
        const a = i * Math.PI / 8;
        const spot = g.collision.freeSpot(person.x + Math.cos(a), person.z + Math.sin(a), 0.45, 0.1);
        if (!spot || Math.hypot(spot.x - person.x, spot.z - person.z) < 0.6 || Math.hypot(spot.x - person.x, spot.z - person.z) > 1.4) continue;
        g.player.pos.set(spot.x, g.collision.groundAt(spot.x, spot.z, g.terrain.heightAt(spot.x, spot.z) + 1).y, spot.z);
        return;
      }
      throw Error('Chybí volné místo pro předání kurýra');
    };
    const interaction = () => {
      const offers = [], original = g.offerInteraction;
      try {
        g.offerInteraction = i => offers.push(i);
        g.missions.update(0.02);
      } finally { g.offerInteraction = original; }
      return offers.find(i => i.key === 'KeyE');
    };
    let e = interaction();
    if (c.order.stage === 'pickup' && c.pickupPositions[0]) { standNear(c.pickupPositions[0]); e = interaction(); }
    if (!e) throw Error('Chybí potvrzení kurýra u dveří');
    if (c.order.stage === 'deliver' && c.customer === null) {
      e.action();
      g.missions.update(0.02);
      g.missions.update(0.82);
      if (c.customerSpot) standNear(c.customerSpot);
      e = interaction();
      if (!e || c.customer === null) throw Error('Zákazník po zazvonění neotevřel');
    }
    e.action();
    if (c.order.stage === 'pickup') {
      g.missions.update(0.02);
      g.missions.update(Math.max(dt, 0.82));
    } else g.missions.update(dt);
  };
  g.missions.update(c.prepLeft + 0.02);
  if (impact) vm.impact(bike, 8, 1);
  vm.tryExit();
  confirm(shop, 0.02);
  const stage = c.order.stage;
  let expected = 0;
  for (let i = 0; i < count; i++) {
    expected += c.order.base + (impact && i === 0 ? -16 : 13);
    confirm(c.order.drop, 2.3);
    g.missions.update(0);
    if (g.economy.money - wallet !== expected || c.stats.deliveries - n !== i + 1)
      throw Error('Chybné vyúčtování zastávky ' + i);
    if (impact) break;
  }
  g.missions.update(1);
  return { reward: g.economy.money - wallet, expected, base, count, limit, stage,
    stars: c.stats.last.stars, deliveries: c.stats.deliveries - n, active: !!c.order, goal: g.maps.missionPoint };
}

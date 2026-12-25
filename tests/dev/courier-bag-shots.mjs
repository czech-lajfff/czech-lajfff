// Taška kurýra v ruce: nese ji za ucho podél těla a u dveří ji podává; pohled z boku a zepředu.
// GAME_URL=… PW_GL=mesa xvfb-run -a node tests/dev/courier-bag-shots.mjs [VÝSTUP] [--quality=ultra|medium] [--jen-dvere|--kabat [--jen=seniorka-krabice,…]]
// --kabat: krabice i taška u postav v dlouhém zimním kabátu a taška u nejsilnější stavby, tři fáze kroku z boku a pohled zepředu ve výšce očí
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { checkQuality, clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { fullShot, setBlind } from '../lib/blind-run.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'test-results/courier-bag';
const quality = process.argv.find(a => a.startsWith('--quality='))?.split('=')[1] ?? 'ultra';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser(), errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page);
  await page.goto(new URL(`?quality=${quality}`, process.env.GAME_URL ?? 'http://localhost:5173/').href);
  await startGame(page, { buttonTimeout: 240_000 });
  await checkRenderer(page); await checkQuality(page, quality);
  await setBlind(page, true);
  await clearWeather(page);
  await page.waitForFunction(() => window.game.roads.graph && window.game.places.doors.length > 10, null, { timeout: 180_000 });
  const run = (fn, a) => page.evaluate(fn, a);
  const loaded = () => page.waitForFunction(() => { const g = window.game, p = g.player.pos; return g.world.missingAround(p.x, p.z).missing === 0 && g.world.pendingApply === 0; }, null, { timeout: 240_000 });
  /** kamera vůči hráči: natočení od směru pohledu, vzdálenost a výška */
  const shot = async (name, angle, distance, height, look = 0.95, grip = false) => {
    await run(([angle, distance, height, look, grip]) => {
      const g = window.game;
      g.rig.update = () => {
        // `grip` = záběr na dlaň, výška je pak nad ní
        const p = grip ? g.player.avatar.carryPoint(g.roads.courier.hand.clone()) : g.player.pos, a = g.player.heading + angle;
        g.camera.position.set(p.x + Math.sin(a) * distance, p.y + height, p.z + Math.cos(a) * distance);
        g.camera.lookAt(p.x, p.y + look, p.z);
      };
    }, [angle, distance, height, look, grip]);
    await run(() => window.game.waitSim(0.3));
    const gap = await run(() => {
      const g = window.game, c = g.roads.courier, hand = g.player.avatar.carryPoint(c.hand.clone());
      return { visible: c.bag.visible, gap: Math.hypot(c.bag.position.x - hand.x, c.bag.position.y + 0.255 - hand.y, c.bag.position.z - hand.z) };
    });
    assert(gap.visible, `${name}: taška není vidět`);
    assert(gap.gap < 0.08, `${name}: ucho je ${gap.gap.toFixed(3)} m od dlaně`);
    await fullShot(page, `${out}/${quality}-${name}.jpg`, true);
    console.log('snímek', name, gap.gap.toFixed(3));
    const at = await run(() => { const g = window.game, r = v => +v.toFixed(2), { pos, heading } = g.player, c = g.camera.position; return { hrac: [r(pos.x), r(pos.y), r(pos.z)], smer: r(heading), kamera: [r(c.x), r(c.y), r(c.z)] }; });
    console.log('  poloha', JSON.stringify(at)); // ať jde vadu na snímku znovu najít
  };

  await run(async () => {
    const g = window.game, c = g.roads.courier;
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
    // vstupy stojí blízko u stěny a nabídky jsou náhodné: hledá se se stejným odstupem jako v kurýrovi a na víc pokusů
    const free = (p, r) => !!g.collision.freeSpot(p.x, p.z, 0.35, r);
    let offer;
    for (let i = 0; i < 30 && !offer; i++) { c.makeOffers(); offer = c.offers.find(o => !o.basket && free(o.shop, 4) && free(o.drop, 2.18)); }
    if (!offer) throw Error('Chybí nabídka s volným vchodem');
    c.accept(offer);
    c.order.groceries = true; // nákup se nese v ruce, jídlo by zmizelo do batohu
    window.beside = ({ x, z }, near, far) => {
      for (let r = near; r < far; r += 0.15) for (let i = 0; i < 16; i++) {
        const a = i * Math.PI / 8, s = g.collision.freeSpot(x + Math.cos(a) * r, z + Math.sin(a) * r, 0.35, 0.2), d = s && Math.hypot(s.x - x, s.z - z);
        if (s && d >= near && d < far) { g.player.spawn(s.x, s.z, Math.atan2(x - s.x, z - s.z), g.collision.groundAt(s.x, s.z, g.terrain.heightAt(s.x, s.z) + 1).y); return; }
      }
      throw Error('U dveří chybí volné místo');
    };
    /** nabídka klávesy E z kurýra, jako by ji hráč stiskl */
    window.press = () => {
      const all = [], original = g.offerInteraction;
      try { g.offerInteraction = i => all.push(i); g.missions.update(0.02); } finally { g.offerInteraction = original; }
      const e = all.find(i => i.key === 'KeyE');
      if (!e) throw Error('Kurýr nic nenabízí');
      e.action();
    };
    const s = g.collision.freeSpot(c.order.shop.x, c.order.shop.z, 0.35, 4);
    g.player.spawn(s.x, s.z, 0, g.collision.groundAt(s.x, s.z, g.terrain.heightAt(s.x, s.z) + 1).y);
    g.missions.update(c.prepLeft + 0.02);
    const slots = g.people.slots, id = c.pickupCrew[0];
    window.beside({ x: slots.x[id], z: slots.z[id] }, 0.8, 1.4);
    window.press();
    for (let i = 0; i < 60 && c.order.stage === 'pickup'; i++) g.missions.update(0.02);
    if (c.order.stage !== 'deliver' || !c.bag.visible) throw Error('Nákup po převzetí nezůstal v ruce');
    // volné místo na náměstí, aby kurýra nezakryl stánek ani podstavec
    const clear = (x, z) => [0.6, 1.3].every(h => { for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; if (g.collision.rayDistance(x, z, x + Math.sin(a) * 6, z + Math.cos(a) * 6, g.terrain.heightAt(x, z) + h) < 5.9) return false; } return true; });
    // osvědčené místo mezi stánky; hledání do kruhu může skončit u vánočního stromu, který kužel zástěny nemá v kolizích
    let at = clear(26, -2) && clear(28, -2) ? [26, -2] : null;
    for (let r = 10; r < 70 && !at; r += 3) for (let i = 0; i < 24 && !at; i++) { const x = Math.sin(i * Math.PI / 12) * r, z = Math.cos(i * Math.PI / 12) * r; if (clear(x, z) && clear(x + 2, z)) at = [x, z]; }
    if (!at) throw Error('Na náměstí chybí volné místo');
    window.start = () => g.player.spawn(at[0], at[1], Math.PI / 2);
    window.start();
  });
  await loaded();
  if (process.argv.includes('--kabat')) {
    const only = process.argv.find(a => a.startsWith('--jen='))?.slice(6).split(','), grey = 0xb8b8b4;
    for (const [name, look, bags, sides] of [
      ['seniorka-krabice', { body: 'senior-woman', hair: 'bun', hairColor: grey, top: 0x7a4a8c }, 2, 3],
      ['seniorka-taska', { body: 'senior-woman', hair: 'bun', hairColor: grey, top: 0x7a4a8c }, 1, 1],
      ['zena-krabice', { body: 'woman', hair: 'long', top: 0x2f6fb0 }, 2, 1],
      ['senior-krabice', { body: 'senior-man', hair: 'short', hairColor: grey, top: 0x5a6470 }, 2, 0],
      ['muz-krabice', { body: 'man', hair: 'short', top: 0x1e2638 }, 2, 0],
      // nejsilnější stavba z editoru postavy: ruka s taškou nesmí do boku ani do stehna
      ['silny-taska', { body: 'man', hair: 'short', cut: 'casual', traits: 'aaaaaaaaaaa000ak' }, 1, 2],
      ['silna-taska', { body: 'woman', hair: 'ponytail', cut: 'skirt', traits: 'aaaaaaaaaaa000ak' }, 1, 2],
    ]) {
      if (only && !only.includes(name)) continue;
      await run(([look, bags]) => {
        const g = window.game;
        g.player.setLook({ ...g.player.look, traits: undefined, cut: 'coat-winter', ...look });
        g.roads.courier.order.bags = bags;
        window.start();
      }, [look, bags]);
      if (quality === 'ultra') await page.waitForFunction(() => !!window.game.player.avatar.ultra, null, { timeout: 60_000 });
      await page.keyboard.down('KeyW');
      await run(() => window.game.waitSim(0.9));
      await shot(`kabat-${name}-predek`, 0, 2.8, 1.6);
      for (let i = 1; i <= sides; i++) await shot(`kabat-${name}-bok-${i}`, -Math.PI / 2, 2.8, 1.6);
      await page.keyboard.up('KeyW');
    }
    assert.deepEqual(errors, []);
    console.log('✓ snímky v kabátu bez chyb v konzoli');
  } else if (!process.argv.includes('--jen-dvere')) {
    await page.keyboard.down('KeyW');
    await run(() => window.game.waitSim(1.2));
    await shot('chuze-bok', -Math.PI / 2, 2.6, 1.3);
    await shot('chuze-predek', -0.35, 2.7, 1.4);
    await shot('taska-zblizka', -Math.PI / 2, 1.15, 1.0, 0.62);
    await shot('uchop-zboku', -Math.PI / 2, 0.55, 0.12, -0.03, true);
    await shot('uchop-zepredu', -0.5, 0.55, 0.12, -0.03, true);
    await run(() => { window.game.roads.courier.order.bags = 2; }); // první kus velkého nákupu je krabice
    await shot('krabice-bok', -Math.PI / 2, 2.6, 1.3);
    await shot('krabice-zblizka', -Math.PI / 2 - 0.35, 1.2, 1.05, 0.62);
    await run(() => { window.game.roads.courier.order.bags = 1; });
    await page.keyboard.up('KeyW');
  }

  if (!process.argv.includes('--kabat')) {
  await run(() => { const g = window.game; window.beside(g.roads.courier.order.drop, 0.95, 2.6); });
  await loaded();
  await run(async () => {
    const g = window.game, c = g.roads.courier;
    window.beside(c.order.drop, 0.95, 2.6);
    window.press();
    for (let i = 0; i < 50; i++) g.missions.update(0.02);
    window.press();
    const update = g.missions.update.bind(g.missions);
    // předání se zastaví, když kurýr drží tašku před sebou
    g.missions.update = dt => { if (c.handing < 0.45) update(Math.min(dt, 0.05)); else c.hangBag(g.player.avatar.carryPoint(c.hand), g.player.heading); };
    await g.waitSim(1.5);
  });
  // záběr s volným výhledem na oba: v podloubí stojí v cestě sloupy
  const view = await run(() => {
    const g = window.game, p = g.player.pos, h = g.player.heading, open = (a, d) => [0.5, 1.4].every(y => [0, 0.9].every(f => {
      const x = p.x + Math.sin(h) * f, z = p.z + Math.cos(h) * f;
      return g.collision.rayDistance(x, z, p.x + Math.sin(h + a) * d, p.z + Math.cos(h + a) * d, p.y + y) > Math.hypot(p.x + Math.sin(h + a) * d - x, p.z + Math.cos(h + a) * d - z) - 0.1;
    }));
    for (const d of [2.4, 1.9]) for (const a of [1.57, 1.3, 1.05, 1.85]) for (const s of [-1, 1]) if (open(s * a, d)) return { a: s * a, d };
    return { a: 0.75, d: 1.7 };
  });
  console.log('záběr', JSON.stringify(view));
  await shot('dvere-bok', view.a, view.d, 1.35);
  await shot('dvere-predek', view.a * 0.6, Math.min(2.2, view.d), 1.5);
  await shot('dvere-uchop', view.a, 0.7, 0.15, -0.03, true);
  assert.deepEqual(errors, []);
  console.log('✓ ucho tašky je při chůzi i u dveří v dlani, bez chyb v konzoli');
  }
} finally {
  if (errors.length) console.error(errors);
  await browser.close();
}

// Skupinky chodců a jejich rozhovory (#1108): kolik lidí jde spolu, zda se skupina netrhá ani po přechodu, zda děti nejsou
// bez dospělého a ve vozovce, titulky v původním jazyce s překladem, nejvýš dva naráz a žádný draw call navíc.
// Spuštění: GAME_URL=… node tests/dev/npc-chat.mjs   (NPC_CHAT_SHOTS=složka uloží snímky, NPC_CHAT_SECONDS=délka sledování,
// NPC_CHAT_ULTRA=1 zapne postavy Ultra, jen v nich se gestikuluje a drží za ruce)
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { clearWeather } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const url = process.env.GAME_URL ?? 'http://localhost:5173/', shots = process.env.NPC_CHAT_SHOTS;
const ultra = process.env.NPC_CHAT_ULTRA === '1';
const seconds = Number(process.env.NPC_CHAT_SECONDS ?? 60);
if (shots) mkdirSync(shots, { recursive: true });
/** Běží ve stránce: každou půlvteřinu simulace projde všechny skupiny. */
const watch = async (total) => {
  const seen = new Set(), crossedTogether = new Set(), languages = {}, sizes = {}, bad = { orphan: 0, childLeads: 0, childOnRoad: [], far: 0, jump: [] };
  let samples = 0, inGroup = 0, people = 0, gaps = 0, talks = 0, standing = 0, playing = 0, hands = 0, talkers = 0;
  let last = new Map();
  for (let t = 0; t < total; t += 0.5) {
    await game.waitSim(0.5);
    const here = new Map();
    for (const p of game.peds.list) {
      people++;
      here.set(p.id, { x: p.x, z: p.z, t: game.peds.now });
      const was = last.get(p.id), dt = was ? game.peds.now - was.t : 0;
      if (p.group && was && Math.hypot(p.x - was.x, p.z - was.z) > 4.5 * dt + 1.2) bad.jump.push([p.kind, +Math.hypot(p.x - was.x, p.z - was.z).toFixed(2), +dt.toFixed(2)]);
      if (p.play) playing++;
      if (p.hand) hands++;
      if (p.state === 16) talkers++;
      if (p.kind === 'child' && !p.group) bad.orphan++;
      if (p.kind === 'child' && !p.xing && !p.hazard.active && game.roads) {
        const g = game.roads.graph, d = g.d;
        for (const e of g.edgesNear(p.x, p.z, 12, (i) => (d.edges.flags[i] & 3) !== 0 && (d.ways.flags[d.edges.way[i]] & 128) !== 0)) {
          const half = d.ways.w[d.edges.way[e]] / 2 - 0.3;
          g.forEachSeg(e, (ax, az, bx, bz) => {
            const ex = bx - ax, ez = bz - az, q = Math.max(0, Math.min(1, ((p.x - ax) * ex + (p.z - az) * ez) / (ex * ex + ez * ez || 1)));
            if (Math.hypot(ax + ex * q - p.x, az + ez * q - p.z) < half) bad.childOnRoad.push([+p.x.toFixed(1), +p.z.toFixed(1), !!p.play, p.path.src.road?.t ?? 'plocha']);
          });
        }
      }
      if (!p.group) continue;
      inGroup++;
      const lead = p.group.members[0];
      if (lead === p) {
        if (p.kind === 'child') bad.childLeads++;
        if (p.pause > 0) standing++;
        if (!seen.has(p.group)) { seen.add(p.group); languages[p.group.language] = (languages[p.group.language] ?? 0) + 1; sizes[p.group.members.length] = (sizes[p.group.members.length] ?? 0) + 1; }
        if (p.group.members.every((q) => q.xing?.walking)) crossedTogether.add(p.group);
      } else {
        samples++;
        const d = Math.hypot(p.x - lead.x, p.z - lead.z); gaps += d;
        if (d > 6) bad.far++;
      }
    }
    last = here;
    talks = Math.max(talks, game.peds.chat.active.length);
  }
  return { groups: seen.size, languages, sizes, share: inGroup / people, meanGap: gaps / samples, farShare: bad.far / samples, crossed: crossedTogether.size, talks, standing, playing, hands, talkers, bad };
};

const browser = await launchBrowser({ longRun: true });
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(new URL(`/?quality=low${ultra ? '&postavy=ultra' : ''}`, url).href, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await checkRenderer(page); await startGame(page, { buttonTimeout: 240000 }); await clearWeather(page);
  await page.evaluate(() => {
    game.time.seconds = 14 * 3600; game.peds.density = 1; game.peds.densityLimit = 180;
    game.setSettings({ ...game.settings, ambientChat: 'translated' });
  });
  // u začátku (ulička u náměstí) chodí do 40 m jen pár lidí, řeči se poslouchají přímo na Staroměstském náměstí
  await page.evaluate(() => game.player.spawn(8, 8, 0));
  for (let i = 0; ; i++) {
    await waitForSim(page, 3, Math.max(30_000, (3) * 6000));
    const state = await page.evaluate(() => ({ people: game.peds.list.length, groups: new Set(game.peds.list.map((p) => p.group).filter(Boolean)).size,
      talks: game.peds.chat.active.length, spoken: game.peds.chat.active.filter((t) => t.exchange.id).length }));
    if (state.people > 40 && state.spoken) break;
    assert.ok(i < 40, `lidé se nesešli k řeči: ${JSON.stringify(state)}`);
    if (i % 5 === 0) console.log('npc-chat, čekání:', JSON.stringify(state));
  }

  // historické jádro (Staroměstské náměstí), křižovatka I. P. Pavlova s přechody a park na Karlově náměstí
  const PLACES = [['jádro', null], ['přechody', [672, 1334]], ['park', [-93, 1312]]];
  const results = [];
  for (const [place, at] of PLACES) {
    if (at) {
      await page.evaluate(([x, z]) => game.player.spawn(x, z, 0), at);
      await page.waitForFunction(() => game.stream?.settled ?? true, null, { timeout: 120000 }).catch(() => {});
      for (let i = 0; i < 20 && await page.evaluate(() => game.peds.list.length) < 30; i++) await waitForSim(page, 3, Math.max(30_000, (3) * 6000));
    }
    results.push({ place, ...await page.evaluate(watch, seconds) });
    console.log('npc-chat, sledování:', JSON.stringify(results[results.length - 1]));
    if (shots) await page.screenshot({ path: `${shots}/misto-${results.length}.png` });
  }


  // zpátky do historického jádra, kde je hovorů nejvíc
  await page.evaluate(() => { game.player.spawn(0, 20, 0); });
  await waitForSim(page, 12, 90_000);
  // zblízka: kamera u nejbližšího rozhovoru, titulky a překlad
  const texts = [], missed = {};
  for (let i = 0; i < 40 && texts.length < 8; i++) {
    const at = await page.evaluate(() => {
      const p = game.player.pos;
      const talk = game.peds.chat.active.filter((t) => t.exchange.id).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
      if (!talk) return null;
      const lead = talk.group.members[0], h = lead.h;
      game.player.spawn(talk.x + Math.sin(h) * 6, talk.z + Math.cos(h) * 6, h + Math.PI, talk.y);
      const cx = talk.x + Math.sin(h + 0.5) * 4.6, cz = talk.z + Math.cos(h + 0.5) * 4.6;
      game.rig.setRemoteView({ x: cx, y: talk.y + 1.9, z: cz, yaw: Math.atan2(talk.x - cx, talk.z - cz), pitch: 0.08 });
      return { language: talk.group.language, id: talk.exchange.id };
    });
    await waitForSim(page, 0.7, Math.max(30_000, (0.7) * 6000));
    if (!at) { missed.noTalk = (missed.noTalk ?? 0) + 1; continue; }
    const lines = await page.locator('.npc-chat-line').evaluateAll((nodes) => nodes.map((n) => {
      const r = n.getBoundingClientRect(), span = n.querySelector('span');
      return { lang: span.lang, dir: span.dir, text: span.textContent, gloss: n.querySelector('small')?.textContent ?? null, left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    }));
    if (!lines.length) {
      // proč titulek chybí: výzva k akci, upozornění a dialog ho skrývají záměrně
      const why = await page.evaluate(() => {
        const p = game.player.pos, near = game.peds.chat.active.filter((t) => t.exchange.id && Math.hypot(t.x - p.x, t.y - p.y, t.z - p.z) <= 12).length;
        const prompt = document.querySelector('#hud-prompt.show');
        return prompt ? `výzva: ${prompt.textContent.slice(0, 40)}` : document.querySelector('#hud-notify')?.children.length ? 'upozornění' : game.hud.dialogOpen ? 'dialog' : near ? 'mimo záběr' : 'rozhovor skončil';
      });
      missed[why] = (missed[why] ?? 0) + 1;
    }
    assert.ok(lines.length <= 2, 'nejvýš dva titulky');
    const prompt = await page.evaluate(() => { const e = document.querySelector('#hud-prompt.show'); if (!e) return null; const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; });
    if (prompt) for (const l of lines) assert.ok(l.right <= prompt.left || prompt.right <= l.left || l.bottom <= prompt.top || prompt.bottom <= l.top, 'titulek nesmí zakrýt výzvu k akci');
    if (lines.length === 2) {
      const [a, b] = lines;
      assert.ok(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top, 'titulky se nesmí překrývat');
    }
    for (const line of lines) if (!texts.some((t) => t.text === line.text)) texts.push({ lang: line.lang, dir: line.dir, text: line.text, gloss: line.gloss });
    if (shots && lines.length) await page.screenshot({ path: `${shots}/rozhovor-${String(i + 1).padStart(2, '0')}.png` });
  }
  console.log('npc-chat, titulky:', JSON.stringify(texts), 'bez titulku:', JSON.stringify(missed));
  await page.evaluate(() => game.rig.clearRemoteView());

  const drawCalls = await page.evaluate(() => {
    game.renderer.render(game.scene, game.camera); const withText = game.renderer.info.render.calls;
    const overlay = document.querySelector('#npc-chat'); if (overlay) overlay.style.display = 'none';
    game.renderer.render(game.scene, game.camera); const withoutText = game.renderer.info.render.calls;
    if (overlay) overlay.style.display = ''; return { withText, withoutText };
  });
  await page.evaluate(() => game.setSettings({ ...game.settings, ambientChat: 'off' }));
  await page.waitForTimeout(500);
  const afterOff = await page.locator('.npc-chat-line').count();
  const fixture = await browser.newPage();
  await fixture.goto(new URL('/tests/dev/chat-render-fixture.html', url).href, { waitUntil: 'domcontentloaded', timeout: 120000 });
  const fixed = await fixture.evaluate(async () => (await import('/tests/dev/chat-render-fixture.ts')).measureChatPedestrians());
  console.log('npc-chat, draw cally:', JSON.stringify({ drawCalls, fixed }));

  for (const { place, groups, share, farShare, bad } of results) {
    assert.ok(groups >= 3, `${place}, skupin: ${groups}`);
    assert.ok(share > 0.1 && share < 0.9, `${place}, podíl lidí ve skupinách ${share}`);
    assert.equal(bad.orphan, 0, `${place}: dítě bez dospělého`);
    assert.equal(bad.childLeads, 0, `${place}: skupinu vede dítě`);
    assert.deepEqual(bad.childOnRoad, [], `${place}: dítě ve vozovce`);
    assert.deepEqual(bad.jump, [], `${place}: člen skupiny poskočil`);
    assert.ok(farShare < 0.05, `${place}, člen dál než 6 m od vedoucího: ${farShare}`);
  }
  const total = (key) => results.reduce((sum, r) => sum + r[key], 0);
  if (ultra) {
    assert.ok(total('hands') > 0, 'nikdo se nedrží za ruku');
    assert.ok(total('talkers') > 0, 'nikdo při hovoru negestikuluje');
  } else assert.equal(total('hands') + total('talkers'), 0, 'gesta jsou jen v Ultra');
  assert.ok(texts.length >= 2, 'vystřídaly se repliky');
  for (const line of texts) assert.equal(line.gloss === null, line.lang === 'cs', 'překlad jen u cizí řeči');
  assert.equal(drawCalls.withText, drawCalls.withoutText, 'titulky nepřidají draw call');
  assert.equal(fixed.pair, fixed.apart, 'společná chůze nepřidá draw call');
  assert.equal(afterOff, 0, 'vypnutí titulky skryje');
  assert.deepEqual(errors, []);
  console.log('npc-chat: v pořádku');
} finally { await browser.close(); }

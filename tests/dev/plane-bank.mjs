// Směr náklonu letadla ve hře: D nakloní i zatočí vpravo, A vlevo, klávesami, dotykem i gamepadem.
// GAME_URL=http://localhost:5174/ node tests/dev/plane-bank.mjs [složka pro snímky a video]
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';
const out = process.argv[2], size = { width: 960, height: 540 };
const browser = await launchBrowser(), errors = [];
const context = await browser.newContext({ viewport: size, ...(out && { recordVideo: { dir: out, size } }) });
const page = await context.newPage(); page.setDefaultTimeout(0);
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
await startGame(page, { buttonTimeout: 300_000 });
await checkRenderer(page);
let failed = false;
for (const source of ['klávesy', 'dotyk', 'gamepad']) for (const [key, side] of [['KeyD', 1], ['KeyA', -1]]) {
  await page.evaluate(async () => {
    const g = window.game, v = window.plane ??= g.vehicles.vehicles.find((p) => p.kind === 'plane');
    if (g.vehicles.current !== v) { g.player.spawn(v.pos.x + 3, v.pos.z); g.vehicles.enter(v); }
    v.pos.set(0, 350, 600); v.heading = Math.PI; v.quat.setFromAxisAngle(v.pos.clone().set(0, 1, 0), Math.PI); // na sever, vpravo je +X
    v.vel.set(0, 0, -45); v.throttle = 0.8; v.airborne = true;
    await g.waitSim(0.5);
  });
  const press = (value) => source === 'klávesy' ? page.keyboard[value ? 'down' : 'up'](key)
    : page.evaluate(([s, k, v]) => window.game.input[s === 'dotyk' ? 'setVirtual' : 'setPad'](k, v), [source, key, value]);
  await press(1); await waitForSim(page, 0.25, Math.max(30_000, (0.25) * 6000)); await press(0);
  await waitForSim(page, 1.5, Math.max(30_000, (1.5) * 6000));
  if (out && source === 'klávesy') await page.screenshot({ path: `${out}/letadlo-${key}.png` });
  const r = await page.evaluate(() => {
    const v = window.plane, axis = (x, y, z) => v.pos.clone().set(x, y, z).applyQuaternion(v.quat);
    return { air: v.airborne, wing: axis(-1, 0, 0).y, nose: axis(0, 0, 1).x, x: v.pos.x };
  });
  const ok = r.air && r.wing * side < -0.1 && r.nose * side > 0.1 && r.x * side > 1;
  failed ||= !ok;
  console.log(`${ok ? 'OK ' : 'CHYBA'} ${source} ${key}: pravé křídlo ${r.wing.toFixed(2)}, příď vpravo ${r.nose.toFixed(2)}, dráha vpravo ${r.x.toFixed(1)} m`);
}
await context.close(); await browser.close();
if (errors.length) console.error(errors.join('\n'));
else console.log('bez chyb v konzoli');
process.exitCode = failed || errors.length ? 1 : 0;

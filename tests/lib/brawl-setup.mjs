export async function setupBrawl(page) {
  const setup = await page.evaluate(async () => {
    const g = window.game;
    const adults = g.peds.peds.filter(p => p.brawlEligible && !p.dog && !p.xing && !p.favourStep && !p.reaction);
    const clear = (a, b) => {
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      return Math.abs(a.y - b.y) <= 2 && g.collision.rayDistance(a.x, a.z, b.x, b.z, a.y + 1.2) >= d - 0.2;
    };
    let choice = null;
    for (const target of adults) {
      const h = target.h;
      const player = { x: target.x - Math.sin(h) * 1.35, y: target.y, z: target.z - Math.cos(h) * 1.35 };
      const blocked = adults.some(p => p !== target && Math.hypot(p.x - player.x, p.z - player.z) < 1.9
        && (p.x - player.x) * Math.sin(h) + (p.z - player.z) * Math.cos(h) > 0);
      if (blocked) continue;
      const witnesses = g.peds.peds.filter(p => p !== target && !p.dog
        && Math.hypot(p.x - target.x, p.z - target.z) < 22 && clear(target, p));
      if (!choice || witnesses.length > choice.witnesses.length) choice = { target, player, h, witnesses };
    }
    if (!choice) return { ok: false, adults: adults.length, peds: g.peds.peds.length };

    // Use a stable nearby pedestrian as the scripted eyewitness if the current crowd is sparse.
    let witness = choice.witnesses[0];
    if (!witness) {
      witness = g.peds.peds.find(p => p !== choice.target && !p.dog && !p.xing && !p.favourStep);
      if (!witness) return { ok: false, adults: adults.length, peds: g.peds.peds.length, reason: 'no second person' };
      const offsets = [[0, 4], [4, 0], [0, -4], [-4, 0], [2.8, 2.8], [-2.8, 2.8], [2.8, -2.8], [-2.8, -2.8]];
      let placed = false;
      for (const [dx, dz] of offsets) {
        const point = { x: choice.target.x + dx, y: choice.target.y, z: choice.target.z + dz };
        if (!clear(choice.target, point)) continue;
        const ground = g.collision.groundAt(point.x, point.z, point.y + 1);
        if (ground.water || Math.abs(ground.y - point.y) > 1.2) continue;
        witness.x = point.x; witness.z = point.z; witness.y = ground.y;
        witness.pause = 30;
        witness.favourStep = () => { witness.vx = witness.vz = 0; witness.state = 0; };
        placed = true; break;
      }
      if (!placed) return { ok: false, adults: adults.length, peds: g.peds.peds.length, reason: 'no open witness position' };
    }

    choice.target.pause = 30;
    // Výbušný člověk se vždy brání, scénář tak nezávisí na povaze náhodného chodce.
    choice.target.assertive = true;
    witness.pause = 30;
    g.player.spawn(choice.player.x, choice.player.z, choice.h);
    g.rig.yaw = choice.h;
    g.rig.distance = g.rig.targetDistance = 3.5;
    g.rig.target.copy(g.player.pos); g.rig.snap();
    return { ok: true, targetId: choice.target.id, witnessId: witness.id, initialWitnesses: choice.witnesses.length };
  });
  return setup;
}

/** Začne rvačku klávesou F. Chodec před hráčem couvá, při pomalém kreslení proto může vyjít z dosahu: zkusí to znovu. */
export async function startBrawl(page, tries = 4) {
  const seen = [];
  for (let i = 0; i < tries; i++) {
    const setup = await setupBrawl(page);
    if (!setup.ok) { seen.push(setup); console.log(`Rvačku nejde připravit, pokus ${i + 1}/${tries}: ${JSON.stringify(setup)}`); continue; }
    await page.waitForFunction(() => /Udeřit pěstí/.test(document.querySelector('#hud-prompt')?.textContent ?? ''), null, { timeout: 5000 }).catch(() => {});
    await page.keyboard.press('f');
    await page.evaluate(() => window.game.waitSim(0.1));
    const state = await page.evaluate(() => ({ role: window.game.peds.fight?.role, state: window.game.wanted.state, prompt: document.querySelector('#hud-prompt')?.textContent }));
    if (state.role) return state;
    seen.push(state);
    console.log(`Rvačka nezačala, pokus ${i + 1}/${tries}: ${JSON.stringify(state)}`);
  }
  throw new Error(`Rvačka nezačala: ${JSON.stringify(seen)}`);
}

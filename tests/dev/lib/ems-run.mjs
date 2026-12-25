// Průchod výjezdem záchranky po krocích. Jízdu zkracuje přemístěním vozu, ostatní kroky hráč skutečně vykoná.
export async function installEms(page) {
  await page.evaluate(async () => {
    if (window.ems) return;
    const { t } = await import('/src/i18n/index.ts');
    const g = window.game;
    g.ambulance.duty = null; // výzvu ve voze mají režimy bez placené služby; službu ověřuje service-duty.mjs
    const wait = async (test, what, ms = 90_000) => {
      const end = performance.now() + ms;
      while (!test()) {
        if (performance.now() > end) throw Error('Záchranka: ' + what + ' ' + JSON.stringify(g.ambulance.state));
        await new Promise(r => setTimeout(r, 30));
      }
    };
    const place = v => { const p = g.maps.missionPoint; v.pos.set(p.x, g.collision.groundAt(p.x, p.z, Infinity).y, p.z); v.speed = 0; };
    const stand = (p, d = 1.2) => g.player.spawn(p.x + d, p.z, -Math.PI / 2);
    const step = () => g.ambulance.state?.step ?? null;
    const index = () => g.missions.current?.step ?? -1;
    window.ems = {
      vehicle: null,
      /** První semínko od `first`, jehož výzva vede k převozu, nebo k ošetření na místě. */
      async find(transport, first = 1) {
        const { emsDispatch } = await import('/src/missions/emsDispatch.ts');
        const { careerRank } = await import('/src/missions/career.ts');
        const v = this.vehicle ?? g.vehicles.vehicles.find(v => v.kind === 'ambulance'), w = g.ambulance.weather;
        for (let seed = first; seed < first + 60; seed++) {
          const call = emsDispatch(seed, careerRank(g.missions.ratings.ambulance), v.pos,
            { temp: w.temp, month: g.time.today.m, hour: g.time.hours, snow: (w.snowCover ?? 0) > 0.2 }, g.roads.graph);
          if (call && call.kind.transport === transport) return seed;
        }
        throw Error('Mezi výzvami chybí ' + (transport ? 'převoz' : 'ošetření na místě'));
      },
      async accept(seed) {
        const v = this.vehicle ?? g.vehicles.vehicles.find(v => v.kind === 'ambulance');
        if (!v) throw Error('Chybí sanitka');
        this.vehicle = v; v.speed = 0;
        if (g.vehicles.current !== v) g.vehicles.enter(v);
        if (seed !== undefined) g.ambulance.seedNext(seed);
        g.offers.length = 0; g.ambulance.update(0);
        const offer = g.offers.find(o => o.label === t('ems.accept'));
        if (!offer) throw Error('Chybí výzva sanitky');
        offer.action();
        await wait(() => step() === 'drive', 'výjezd nezačal', 30_000);
        return g.ambulance.state;
      },
      async hold() {
        const at = index(), seconds = g.missions.current.objectives[at].seconds;
        g.input.setVirtual('KeyE', 1);
        // Lhůta v simulovaném čase: na vytíženém stroji trvá jeden snímek i sekundu.
        // Nakládat jde, až posádka přiveze nosítka; jak dlouho jde, záleží na místě výjezdu, proto se do lhůty nepočítá.
        const start = g.simTime;
        if (step() === 'lift') await wait(() => g.ambulance.scene?.bedReady || index() !== at || g.simTime > start + 60, 'simulace stojí', 900_000);
        const end = g.simTime + seconds * 1.5 + 5;
        await wait(() => index() !== at || g.simTime > end, 'simulace stojí', 900_000);
        if (index() === at) throw Error('Záchranka: držení ' + seconds + ' s nic nedokončilo ' + JSON.stringify({ progress: g.missions.current?.progress, state: g.ambulance.state }));
        g.input.setVirtual('KeyE', 0);
      },
      /** Vykoná právě jeden krok a vrátí jeho název. */
      async advance() {
        const now = step(), at = index(), v = this.vehicle, c = g.ambulance.call;
        if (now === 'drive' || now === 'transport') {
          place(v);
          await wait(() => index() !== at, 'dojezd nerozpoznán');
          if (now === 'drive') await wait(() => c.patient && g.ambulance.scene.active, 'pacient nedostal místo na chodníku');
          v.speed = 0; g.vehicles.tryExit();
          if (g.player.mode !== 'foot' || index() < 0) throw Error('Výstup ze sanitky po kroku ' + now + ' selhal');
        } else if (now === 'check' || now === 'lift') { stand(c.places.patient); await this.hold(); }
        else if (now === 'load' || now === 'unload') { stand(c.places.loading); await this.hold(); }
        else if (now === 'handover') { stand(c.places.desk, 1.6); await this.hold(); }
        else if (now === 'decide') {
          stand(c.places.patient);
          await wait(() => g.offers.some(o => o.label === t('ems.decide')), 'chybí rozhodnutí');
          g.offers.find(o => o.label === t('ems.decide')).action();
          const label = t(c.kind.transport !== !!this.wrong ? 'ems.decide.transport' : 'ems.decide.stay');
          [...document.querySelectorAll('#dialog button')].find(b => b.textContent.includes(label)).click();
          await wait(() => index() !== at, 'rozhodnutí se neprojevilo');
        } else if (now === 'push' || now === 'bring') {
          // Hráč dojde za nosítky od místa, kde stojí, k cíli po kroku 0,3 m.
          const goal = now === 'push' ? c.places.loading : c.places.desk;
          const bed = g.ambulance.scene.bed, h = Math.atan2(goal.x - bed.x, goal.z - bed.z);
          const from = { x: bed.x - 1.45 * Math.sin(h), z: bed.z - 1.45 * Math.cos(h) };
          g.player.spawn(from.x, from.z, h);
          const length = Math.hypot(goal.x - bed.x, goal.z - bed.z);
          for (let d = 0; d <= length + 0.1 && index() === at; d += 0.3) {
            const x = from.x + d * Math.sin(h), z = from.z + d * Math.cos(h);
            g.player.pos.set(x, g.collision.groundAt(x, z).y, z); g.player.heading = h;
            await g.waitSim(0.1);
            if (this.stopPush && d > length / 2) return now;
          }
          await wait(() => index() !== at, 'nosítka nedojela k cíli', 20_000);
        } else if (now === 'board') { g.vehicles.enter(v); await wait(() => index() !== at, 'návrat do sanitky'); }
        else throw Error('Výjezd neběží');
        return now;
      },
      /** Dojde až před zadaný krok; bez kroku výjezd dokončí. */
      async until(goal) {
        const done = [];
        while (g.missions.current && step() !== goal) {
          if (done.length > 20) throw Error('Výjezd nekončí: ' + done.join(' '));
          done.push(await this.advance());
        }
        return done;
      },
    };
  });
}

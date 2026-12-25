// Zápasy počítačových hráčů bez prohlížeče: malá kopaná 3 na 3 a 5 + 1, nohejbal dvojic a trojic. Pevný krok a semínko.
// npx vite-node tests/dev/ball-sports-sim.ts [--seeds=6]
import { FOOTBALL, FootballSim } from '../../src/sports/ball/footballSim';
import { FUTNET, FutnetSim } from '../../src/sports/ball/futnetSim';
import { integrateBall, NO_INPUT, type MatchBall } from '../../src/sports/ball/matchTypes';

const seeds = Number(process.argv.find((a) => a.startsWith('--seeds='))?.slice(8) ?? 6), DT = 1 / 60;
const newBall = (): MatchBall => ({ p: { x: 0, y: 0.11, z: 0 }, v: { x: 0, y: 0, z: 0 }, dirty: false });
let bad = 0;
const check = (ok: boolean, text: string) => { if (!ok) { bad++; console.log('  CHYBA', text); } };

for (const [per, w, l] of [[3, 20, 36], [6, 25, 50]] as const) {
 let sent = 0, arrived = 0;
 for (let seed = 1; seed <= seeds; seed++) {
  const ball = newBall(), sim = new FootballSim(w, l, per, { goals: null, seconds: 720 }, ball, seed, false);
  let spread = 0, ownerTime = 0, frames = 0, stuck = 0, longest = 0;
  while (sim.phase !== 'over' && frames < 60 * 900) {
    integrateBall(ball, DT, FOOTBALL.radius, FOOTBALL.restitution); ball.dirty = false;
    sim.step(DT, NO_INPUT); frames++;
    if (sim.owner) ownerTime++;
    const mates = sim.athletes.filter((a) => a.side === 0 && !a.keeper);
    let d = 99; for (const a of mates) for (const b of mates) if (a !== b) d = Math.min(d, Math.hypot(a.x - b.x, a.z - b.z));
    spread += d;
    stuck = sim.phase === 'restart' ? stuck + DT : 0; longest = Math.max(longest, stuck);
  }
  const { passes, completed, shots, saves } = sim.stats, sum = (a: [number, number]) => a[0] + a[1];
  console.log(`kopaná ${per}×${per} #${seed}: ${sim.score.join(':')} střely ${shots} zákroky ${saves} přihrávky ${completed}/${passes} rozestup ${(spread / frames).toFixed(1)} m, míč na noze ${(ownerTime / frames * 100).toFixed(0)} %, nejdelší rozehrávka ${longest.toFixed(1)} s`);
  check(sim.phase === 'over', 'zápas neskončil');
  check(sum(sim.score) >= 2 && sum(sim.score) <= 40, 'nepřirozený počet gólů');
  sent += sum(passes); arrived += sum(completed);
  check(spread / frames > 3, 'hráči se shlukují'); check(longest < 12, 'rozehrávka vázne');
 }
 check(sent > 60 * seeds && arrived / sent > 0.45, `málo úspěšných přihrávek (${arrived} z ${sent})`);
}
for (const per of [2, 3] as const) for (let seed = 1; seed <= seeds; seed++) {
  const ball = newBall(), sim = new FutnetSim(9, 18, per, ball, seed, false);
  let frames = 0;
  while (sim.phase !== 'over' && frames < 60 * 3600) {
    const vy = ball.v.y;
    integrateBall(ball, DT, FUTNET.radius, FUTNET.restitution);
    if (ball.v.y > vy) { ball.v.x *= 0.78; ball.v.z *= 0.78; }
    ball.dirty = false; sim.step(DT, NO_INPUT); frames++;
  }
  const { rallies, touches, longest, faults } = sim.stats;
  console.log(`nohejbal ${per}×${per} #${seed}: sety ${sim.sets.join(':')} za ${(frames / 3600).toFixed(1)} min, výměn ${rallies}, dotyků na výměnu ${(touches / rallies).toFixed(1)}, nejdelší ${longest} přes síť, chyby ${JSON.stringify(faults)}`);
  check(sim.phase === 'over', 'zápas neskončil'); check(touches / rallies > 4 && touches / rallies < 40, 'výměny jsou příliš krátké nebo nekonečné');
}
if (bad) { console.log(`${bad} chyb`); process.exit(1); }

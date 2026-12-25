/** Čistá fyzika a pravidla stolního tenisu. Souřadnice jsou v metrech, čas v sekundách. */
export const TABLE_TENNIS = {
  length: 2.74,
  width: 1.525,
  height: 0.76,
  netHeight: 0.1525,
  ballDiameter: 0.04,
  ballMass: 0.0027,
  netWidth: 1.83,
} as const;

export type PlayerSide = 0 | 1;
export type Difficulty = 'easy' | 'medium' | 'hard';

export interface TTBall {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  /** Rychlost otáčení kolem lokálních os stolu, rad/s. */
  spinX: number; spinY: number; spinZ: number;
  lastBounceSide: PlayerSide | null;
  bouncesSinceHit: number;
  lastHitter: PlayerSide;
}

export interface MatchScore {
  points: [number, number];
  games: [number, number];
  server: PlayerSide;
  /** Podávající na začátku aktuální hry; další hru začíná podávat jeho soupeř (ITTF 2.13.6). */
  firstServer: PlayerSide;
  servesThisTurn: number;
  gameNumber: number;
  over: boolean;
  winner: PlayerSide | null;
}

export type BallEvent = { type: 'bounce'; side: PlayerSide } | { type: 'net' | 'out' | 'floor' };
export type ServeBounce = 'fault' | 'own-half' | 'opponent-half';
export type RallyBounce = 'valid' | 'short' | 'second-bounce';

export const AI_SKILL: Record<Difficulty, { reaction: number; reach: number; moveSpeed: number; error: number; shotPower: number }> = {
  easy: { reaction: 0.42, reach: 0.36, moveSpeed: 1.25, error: 0.32, shotPower: 0.45 },
  medium: { reaction: 0.25, reach: 0.53, moveSpeed: 2.1, error: 0.16, shotPower: 0.62 },
  hard: { reaction: 0.13, reach: 0.7, moveSpeed: 3.0, error: 0.055, shotPower: 0.78 },
};

export function newMatchScore(server: PlayerSide = 0): MatchScore {
  return { points: [0, 0], games: [0, 0], server, firstServer: server, servesThisTurn: 0, gameNumber: 1, over: false, winner: null };
}

/** Jeden zápas se hraje na dvě vítězné hry; hra končí od 11 bodů a rozdílu alespoň dvou. */
export function awardPoint(score: MatchScore, winner: PlayerSide): MatchScore {
  if (score.over) return score;
  const next: MatchScore = { ...score, points: [...score.points] as [number, number], games: [...score.games] as [number, number] };
  next.points[winner]++;
  const a = next.points[0], b = next.points[1];
  if (Math.max(a, b) >= 11 && Math.abs(a - b) >= 2) {
    next.games[winner]++;
    if (next.games[winner] === 2) {
      next.over = true;
      next.winner = winner;
      return next;
    }
    next.points = [0, 0];
    next.gameNumber++;
    // ITTF 2.13.6: kdo v této hře podával první, v příští hře přijímá první.
    next.server = (1 - next.firstServer) as PlayerSide;
    next.firstServer = next.server;
    next.servesThisTurn = 0;
    return next;
  }
  const deuce = a >= 10 && b >= 10;
  next.servesThisTurn++;
  if (deuce || next.servesThisTurn >= 2) {
    next.server = (1 - score.server) as PlayerSide;
    next.servesThisTurn = 0;
  }
  return next;
}

/** výška míčku v dlani podávajícího, výhoz (m/s) a jeho doba: míček spadne zpět do výšky dlaně */
export const SERVE_Y = 1.02;
const TOSS = 2.06;
export const TOSS_TIME = (2 * TOSS) / 9.81;
export const tossHeight = (t: number): number => SERVE_Y + TOSS * t - 4.905 * t * t;

/** Podání z místa `z`: první dopad je asi 44 cm od sítě na vlastní polovině. */
export const serveSpeed = (z: number): number => Math.max(1.5, (Math.abs(z) - 0.44) / 0.575);

/** kolikrát míček od posledního úderu dopadl na polovinu `side` */
const bouncesOn = (ball: TTBall, side: PlayerSide): number => (ball.lastBounceSide === side ? ball.bouncesSinceHit : 0);

/** Let míčku na `seconds` dopředu; null, když mezitím výměna skončí nebo ho hráč `side` v tu chvíli nesmí odehrát. */
export function hittable(ball: TTBall, side: PlayerSide, seconds: number): TTBall | null {
  let b = ball, n = bouncesOn(ball, side);
  for (let left = seconds; left > 1e-6; left -= 1 / 60) {
    const step = advanceBall(b, Math.min(left, 1 / 60));
    b = step.ball;
    for (const e of step.events) { if (e.type !== 'bounce') return null; if (e.side === side) n++; }
  }
  return n === 1 && ball.lastHitter !== side ? b : null;
}

/** Kde se hráč `side` s letícím míčkem nejspíš potká: krátce po dopadu na jeho polovinu. */
export function meetingPoint(ball: TTBall, side: PlayerSide): TTBall | null {
  if (ball.lastHitter === side) return null;
  let b = ball, n = bouncesOn(ball, side);
  for (let t = 0; t < 1.2; t += 1 / 60) {
    if (n === 1 && Math.abs(b.z) > 1.3) return b;
    const step = advanceBall(b, 1 / 60);
    b = step.ball;
    for (const e of step.events) { if (e.type !== 'bounce') return null; if (e.side === side) n++; }
  }
  return null;
}

/** Komu patří bod za míček, který skončil v síti nebo mimo stůl: po platném dopadu na soupeřovu polovinu tomu, kdo ho odehrál. */
export const deadBallWinner = (ball: TTBall, event: 'net' | 'out' | 'floor'): PlayerSide => {
  const other: PlayerSide = ball.lastHitter === 0 ? 1 : 0;
  return event !== 'net' && ball.lastBounceSide === other ? ball.lastHitter : other;
};

export function readyBall(server: PlayerSide): TTBall {
  const direction = server === 0 ? 1 : -1;
  return {
    x: 0, y: SERVE_Y, z: direction * 1.42,
    vx: 0, vy: 0, vz: 0, spinX: 0, spinY: 0, spinZ: 0,
    lastBounceSide: null, bouncesSinceHit: 0, lastHitter: server,
  };
}

/** Platné podání dopadne nejprve na polovinu podávajícího a potom na polovinu příjemce. */
export function serveBounce(server: PlayerSide, completedBounces: number, landed: PlayerSide): ServeBounce {
  if (completedBounces === 0) return landed === server ? 'own-half' : 'fault';
  if (completedBounces === 1) return landed === (1 - server) ? 'opponent-half' : 'fault';
  return 'fault';
}

/** V běžné výměně musí míček jednou dopadnout na soupeřovu polovinu. */
export function rallyBounce(lastHitter: PlayerSide, completedBounces: number, landed: PlayerSide): RallyBounce {
  if (landed === lastHitter) return 'short';
  return completedBounces > 1 ? 'second-bounce' : 'valid';
}

/** Úder pálkou. `aimX` je bod na soupeřově polovině, `spin` = −1…1 (backspin…topspin). */
export function strikeBall(ball: TTBall, side: PlayerSide, aimX: number, power = 0.58, spin = 0): TTBall {
  const sign = side === 0 ? 1 : -1;
  const aim = Math.max(-TABLE_TENNIS.width * 0.43, Math.min(TABLE_TENNIS.width * 0.43, aimX));
  const force = Math.max(0, Math.min(1, power));
  const topspin = Math.max(-1, Math.min(1, spin));
  return {
    ...ball,
    vx: Math.max(-2.2, Math.min(2.2, (aim - ball.x) * 2.4)),
    vy: 1.75 + force * 0.9,
    vz: -sign * (2.8 + force * 0.85),
    spinX: -sign * topspin * 58,
    spinY: (aim - ball.x) * 22,
    spinZ: 0,
    lastBounceSide: null,
    bouncesSinceHit: 0,
    lastHitter: side,
  };
}

function sideAt(z: number): PlayerSide { return z >= 0 ? 0 : 1; }
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
const TABLE_RESTITUTION = Math.sqrt(23 / 30);

/** Deterministický krok letu včetně gravitace, Magnusova zakřivení, odrazu stolu a sítě. */
export function advanceBall(input: TTBall, seconds: number): { ball: TTBall; events: BallEvent[] } {
  const ball = { ...input };
  const events: BallEvent[] = [];
  let left = Math.max(0, Math.min(seconds, 0.25));
  const dtMax = 1 / 120;
  while (left > 1e-8) {
    const dt = Math.min(left, dtMax);
    left -= dt;
    const py = ball.y, pz = ball.z;
    // Přibližná Magnusova síla ze vztahu F = 1/2 ρ A r Cₗ (ω × v); Cₗ je mírný herní odhad.
    const area = Math.PI * (TABLE_TENNIS.ballDiameter / 2) ** 2;
    const k = 0.5 * 1.225 * area * (TABLE_TENNIS.ballDiameter / 2) * 0.2 / TABLE_TENNIS.ballMass;
    const ax = clamp(k * (ball.spinY * ball.vz - ball.spinZ * ball.vy), -2.5, 2.5);
    const ay = clamp(k * (ball.spinZ * ball.vx - ball.spinX * ball.vz), -2.5, 2.5);
    const az = clamp(k * (ball.spinX * ball.vy - ball.spinY * ball.vx), -2.5, 2.5);
    ball.vx += ax * dt;
    ball.vy += (ay - 9.81) * dt;
    ball.vz += az * dt;
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    ball.z += ball.vz * dt;
    const spinDecay = Math.exp(-1.35 * dt);
    ball.spinX *= spinDecay; ball.spinY *= spinDecay; ball.spinZ *= spinDecay;

    const top = TABLE_TENNIS.height + TABLE_TENNIS.ballDiameter / 2;
    const inBounds = Math.abs(ball.x) <= TABLE_TENNIS.width / 2 - TABLE_TENNIS.ballDiameter / 2
      && Math.abs(ball.z) <= TABLE_TENNIS.length / 2 - TABLE_TENNIS.ballDiameter / 2;
    if (py >= top && ball.y <= top && ball.vy < 0 && inBounds) {
      ball.y = top;
      // Pravidlo 2.1.3: míček odražený z 30 cm vrací asi 23 cm (e = sqrt(23/30)).
      ball.vy = -ball.vy * TABLE_RESTITUTION;
      ball.vx *= 0.96; ball.vz *= 0.96;
      ball.vz += Math.sign(ball.vz) * Math.min(0.35, Math.abs(ball.spinX) * 0.003);
      ball.vx += ball.spinY * 0.001;
      ball.spinX *= 0.57; ball.spinY *= 0.62; ball.spinZ *= 0.62;
      ball.lastBounceSide = sideAt(ball.z);
      ball.bouncesSinceHit++;
      events.push({ type: 'bounce', side: ball.lastBounceSide });
    }
    if (pz !== 0 && pz * ball.z <= 0) {
      const u = Math.abs(pz) / (Math.abs(pz) + Math.abs(ball.z - pz));
      const netY = py + (ball.y - py) * u;
      if (netY < TABLE_TENNIS.height + TABLE_TENNIS.netHeight + TABLE_TENNIS.ballDiameter / 2) {
        events.push({ type: 'net' });
      }
    }
    if ((Math.abs(ball.x) > TABLE_TENNIS.width / 2 + 0.15 || Math.abs(ball.z) > TABLE_TENNIS.length / 2 + 0.18)
      && ball.y < TABLE_TENNIS.height && ball.vy < 0) events.push({ type: 'out' });
    if (ball.y < TABLE_TENNIS.ballDiameter / 2) events.push({ type: 'floor' });
    if (events.length) break;
  }
  return { ball, events };
}

export interface PlayConditions { rain: number; snow?: number; wet?: number; night: number; lit: boolean }
export function tableTennisPlayable(c: PlayConditions): boolean {
  return c.rain <= 0.04 && (c.snow ?? 0) <= 0.04 && (c.wet ?? 0) <= 0.08 && (c.night < 0.45 || c.lit);
}

import { expect, it } from 'vitest';
import { GameTime } from '../../src/core/GameTime';
import { guardLook, guardPhase, guardPlace, guardUniform, lightUniform } from '../../src/activities/castleGuard';
import { archetypeIndex, CUT } from '../../src/people/archetypes';
import { PART } from '../../src/people/rig';
import { FRAME } from '../../src/world/castle/castlePlan';
import { sentryBox } from '../../src/world/castle/sentryBoxes';
import { GATE, courtyardGate, sentryPosts } from '../../src/world/castle/courtyardModels';
import { TowerKit } from '../../src/world/towerModels';

it.each(['2026-07-12T10:00:00Z', '2026-12-10T11:00:00Z'])('poledne v Praze: %s', iso => {
  const t = new GameTime(undefined, () => Date.parse(iso));
  expect(guardPhase(t)).toBe('noon');
  expect(lightUniform(t.date)).toBe(iso.includes('-07-'));
});
it('hranice hodinových střídání a zkráceného průvodu', () => {
  const t = new GameTime(0);
  for (const [s, phase] of [[27000,'watch'],[32399,'watch'],[32400,'change'],[32430,'watch'],[43199,'watch'],[43200,'noon'],
    [43290,'watch'],[64800,'change'],[64830,'watch'],[68400,'watch']] as const) {
    t.seconds = s; expect(guardPhase(t)).toBe(phase);
  }
});
it('stejnokroj podle data: světlý v létě, plášť v zimě, jinak tmavý', () => {
  for (const [month, day, uniform] of [[1, 1, 'coat'], [2, 28, 'coat'], [3, 1, 'dark'], [6, 14, 'dark'], [6, 15, 'light'], [7, 12, 'light'],
    [9, 9, 'light'], [9, 10, 'dark'], [11, 30, 'dark'], [12, 1, 'coat'], [12, 31, 'coat']] as const) {
    expect(guardUniform(new Date(2026, month - 1, day)), `${day}. ${month}.`).toBe(uniform);
  }
  expect(guardUniform(new Date(2028, 1, 29))).toBe('coat');
});
it('strážní jsou dospělí s vlasy, nikdy s barvou seniora, pleší nebo dětskou výškou, a liší se', () => {
  const looks = Array.from({ length: 10 }, (_, i) => guardLook(i, true));
  for (const l of looks) {
    expect(l.arch).toBe(archetypeIndex(0, CUT.JACKET_WINTER));
    expect(l.height).toBeGreaterThan(1.65);
    expect(l.palette[PART.HAIR]).not.toBe(l.palette[PART.SKIN]);
    expect([0x9a9a9a, 0xb8b8b4, 0xd8d6d0, 0x6e6a66, 0xc8c2b8]).not.toContain(l.palette[PART.HAIR]);
  }
  expect(new Set(looks.map((l) => `${l.palette[PART.SKIN]}:${l.palette[PART.HAIR]}`)).size).toBe(10);
  // obecný stejnokroj, ne modré barvy skutečné Hradní stráže (#1401)
  expect(guardLook(0, true).palette[PART.TOP]).toBe(0xa3a5a1);
  expect(guardLook(0, false).palette[PART.TOP]).toBe(0x26392e);
});
it.each([[2, 30], [8, 90]])('střídání s %i příchozími projde branou a nikdo neprojde pilířem ani mříží', (march, end) => {
  const k = new TowerKit(), c = Math.cos(FRAME.a), s = Math.sin(FRAME.a); courtyardGate(k);
  const total = 2 + march + (march > 2 ? 5 : 0);
  let near = Infinity, meet = Infinity;
  for (let sec = 0; sec <= end; sec += 0.1) {
    const at = Array.from({ length: total }, (_, i) => { const p = guardPlace(i, march, sec, end), dx = p.x - FRAME.x, dz = p.z - FRAME.z; return [dx * c + dz * s - GATE.c[0], dz * c - dx * s - GATE.c[1]]; });
    for (const [x, z] of at) for (const { p } of k.walls) for (let i = 0; i < p.length; i += 2) {
      const j = (i + 2) % p.length, ex = p[j] - p[i], ez = p[j + 1] - p[i + 1], t = Math.max(0, Math.min(1, ((x - p[i]) * ex + (z - p[i + 1]) * ez) / (ex * ex + ez * ez)));
      near = Math.min(near, Math.hypot(p[i] + ex * t - x, p[i + 1] + ez * t - z));
    }
    at.forEach((a, i) => { for (let j = 0; j < i; j++) meet = Math.min(meet, Math.hypot(a[0] - at[j][0], a[1] - at[j][1])); });
  }
  expect(near).toBeGreaterThan(0.6); expect(meet).toBeGreaterThan(0.45);
  // strážní stojí na náměstí po stranách brány, čelem od Hradu
  const [a, b] = [0, 1].map((i) => guardPlace(i, 0, 60, 30));
  expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeCloseTo(6.8, 1); expect(Math.sin(a.heading)).toBeLessThan(-0.8);
});

it('obě budky mají kolizi a vejdou se dohromady do 600 trojúhelníků', () => {
  const k = new TowerKit();
  courtyardGate(k);
  let triangles = 0;
  expect(sentryPosts).toHaveLength(2);
  for (const { x, y, z, yaw } of sentryPosts) {
    sentryBox(x, y, z, yaw, g => { triangles += (g.index?.count ?? g.getAttribute('position').count) / 3; });
    expect(k.walls.some(({ p, top }) => top >= y + 2.5 && p.length === 8 &&
      Math.hypot((p[0] + p[4]) / 2 - x, (p[1] + p[5]) / 2 - z) < .001)).toBe(true);
  }
  expect(triangles).toBeGreaterThan(0);
  expect(triangles).toBeLessThanOrEqual(600);
});

// #550 · pouze sonda. Vektory jsou Vector3, vzdálenosti v metrech.
// Stejné radiální meze jako u 524, navíc zkušební meze v prostoru a na sféře.
export const SPEED = 40, TURN = 2.4;

// Spodní odhad vzdálenosti od terénu uvnitř nejjemnějšího prstence.
// CPU interpoluje bilineárně, shader po trojúhelnících s úhlopříčkou a–c.
// V obou případech omezují parciální derivace rozdíly sousedních uzlů.
export function terrainGap({ cell, x0, z0, nx, heights }) {
  const h = (x, z) => heights[(z - z0) / cell * nx + (x - x0) / cell];
  let dx = 0, dz = 0;
  if (cell !== 10 || x0 % cell || z0 % cell) throw Error('Jiná mřížka');
  for (let x = 70; x <= 190; x += cell) for (let z = -630; z <= -500; z += cell) {
    if (x < 190) dx = Math.max(dx, Math.abs(h(x + cell, z) - h(x, z)));
    if (z < -500) dz = Math.max(dz, Math.abs(h(x, z + cell) - h(x, z)));
  }
  const scale = Math.hypot(1, dx / cell, dz / cell);
  return p => {
    const x = Math.floor(p.x / cell) * cell, z = Math.floor(p.z / cell) * cell;
    if (x < 70 || x >= 190 || z < -630 || z >= -500) return -Infinity;
    const u = (p.x - x) / cell, v = (p.z - z) / cell;
    const a = h(x, z), b = h(x + cell, z), c = h(x + cell, z + cell), d = h(x, z + cell);
    const cpu = (a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + c * u) * v;
    const gpu = a * (1 - Math.max(u, v)) + b * Math.max(0, u - v) +
      c * Math.min(u, v) + d * Math.max(0, v - u);
    return Math.min((p.y - Math.max(cpu, gpu)) / scale, p.x - 70, 190 - p.x, p.z + 630, -500 - p.z);
  };
}

// Je-li mezera 1-Lipschitzovská, lze přeskočit nejvýš její přebytek.
// I u nulové spojnice musíme ověřit počátek. -1 = ani ten není bezpečný.
export function prefix(a, b, radius, gap) {
  const length = a.distanceTo(b), p = a.clone();
  let d = 0;
  for (let i = 0; i < 96; i++) {
    const step = gap(p) - radius;
    if (!Number.isFinite(step)) return -1;
    if (step < 0 && !d) return -1;
    if (step <= 1e-6) break;
    if (step >= length - d) return length;
    d += step;
    p.lerpVectors(a, b, d / length);
  }
  return d;
}

// První zkoušíme nejbližší dosažitelný směr. Podél obvodu kužele
// zkusíme i úhyb do stran a nad roh. Vše podle dosavadního ramene.
function directions(last, aim, angle) {
  if (!angle) return [last];
  const side = last.clone().cross(aim);
  if (side.lengthSq() < 1e-12) {
    side.set(0, 1, 0);
    if (Math.abs(last.y) > .9) side.set(1, 0, 0);
    side.cross(last);
  }
  side.normalize();
  const turn = Math.min(angle, last.angleTo(aim));
  const options = [last, turn < angle ? aim : last.clone().applyAxisAngle(side, turn)];
  for (let i = 0; i < 12; i++) {
    const axis = side.clone().applyAxisAngle(last, i * Math.PI / 6);
    options.push(last.clone().applyAxisAngle(axis, angle));
  }
  return options.sort((a, b) => b.dot(aim) - a.dot(aim));
}

// Jeden krok, žádná znalost trasy. before zůstává platný po celé spojnici.
// reach(s,a,b,r) vrací délku bezpečného prefixu, včetně terénu. Při
// zamítnutí nevydat polohu ani přepnutí, nepokračovat s dírou v trajektorii.
export function steer(previous, { eye, end, elapsed, before, wanted }, reach, predict = true) {
  const dt = Math.min(.05, elapsed);
  const aim = end.clone().sub(eye), length = aim.length();
  if (!Number.isFinite(elapsed) || dt < 0 || !Number.isFinite(length) || !length || !before || !wanted)
    throw Error('Neplatný vstup orbity');
  aim.normalize();
  const here = reach(before, eye, end, .5);
  const there = before === wanted ? here : reach(wanted, eye, end, .5);
  let goal = Math.min(here, there);

  const last = previous?.distance ?? here;
  if (previous && previous.direction.angleTo(aim) > TURN * dt) {
    const next = directions(previous.direction, aim, TURN * dt)[0];
    const to = eye.clone().addScaledVector(next, length);
    goal = Math.min(goal, reach(before, eye, to, .5));
  }
  if (!(goal > 0) || !Number.isFinite(goal) || !Number.isFinite(here)) return { rejected: 'oko bez rezervy' };
  const distance = Math.max(last - 12 * dt, Math.min(last + 6 * dt, goal));
  const delta = previous ? eye.clone().sub(previous.eye) : eye.clone().setScalar(0);
  // Po odečtení posunu oka omezit tětivu kosinovou větou.
  const budget = Math.max(0, SPEED * dt - delta.length());
  const chord2 = Math.max(0, budget ** 2 - (distance - last) ** 2);
  const angle = Math.min(TURN * dt, 2 * Math.asin(Math.min(1, Math.sqrt(chord2 / (4 * distance * last)))));
  const options = previous ? directions(previous.direction, aim, angle) : [aim];
  // Při zachování rychlosti oka za 250 ms: přednost má úhyb, který
  // ještě nechá prostor. Předpověď nikdy nenahrazuje skutečnou kontrolu.
  const ahead = predict && dt && delta.lengthSq() ? eye.clone().addScaledVector(delta, .25 / dt) : null;
  let backup;
  for (const direction of options) {
    const camera = eye.clone().addScaledVector(direction, distance);
    const jump = previous ? previous.camera.distanceTo(camera) : 0;
    if (jump > SPEED * dt + 1e-8) continue;
    if (!(reach(before, eye, camera, .5) >= distance - 1e-8)) continue;
    if (previous && !(reach(before, previous.camera, camera, .48) >= jump)) continue;
    const visible = before !== wanted && reach(wanted, eye, camera, .5) >= distance - 1e-8 ? wanted : before;
    const result = { eye: eye.clone(), camera, direction, distance, jump, visible, goal };
    if (!ahead || reach(visible, ahead, ahead.clone().addScaledVector(direction, distance), .5) >= distance - 1e-8)
      return result;
    backup ??= result;
  }
  return backup ?? { rejected: 'bez ověřeného kroku' };
}

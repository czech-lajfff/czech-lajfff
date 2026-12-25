// Obsazení plavce do natáčeného záběru. Jen pro natáčecí skripty: složení plavců v simulaci se nemění.

/** sportovní dospělá žena (18–30 let) s vlasy staženými do drdolu nebo culíku (`style`) v jednodílných plavkách; pro stejné vstupy vždy tatáž, účes tvář nemění */
export function sportySwimmer({ generatePerson, personFeatures, BODIES, PART }, color = 0x1f3b63, style = 'ponytail') {
  const body = BODIES.findIndex((b) => b.id === 'woman');
  for (let seed = 1; seed < 60_000; seed++) {
    const p = generatePerson(seed, { temp: 30, month: 7 }, 'adult', 'local', 'bathe');
    if (p.body !== body || p.wear?.swim?.style !== 'onepiece') continue;
    const { hair, face } = personFeatures(p.arch, p.scale, p.palette, p.wear), h = p.palette[PART.HAIR], tone = (h >> 16) + (h >> 8 & 255) + (h & 255);
    // vyrovnané rysy, bez brýlí, hnědé vlasy, běžná výška
    if (face.age > 0 || face.glasses || hair !== 'bun' && hair !== 'ponytail' || tone < 130 || tone > 330) continue;
    if (['jaw', 'chin', 'nose', 'noseWidth', 'noseLength', 'cheeks', 'lips', 'width', 'height', 'brows'].some((k) => Math.abs(face[k]) > 0.55) || Math.abs(p.scale - 1.01) > 0.02) continue;
    const look = { ...p, palette: p.palette.slice(), wear: { ...p.wear, hair: style, swim: { style: 'onepiece', color } } };
    // barva plavek je i na trupu jednoduché postavy
    look.palette[PART.TOP] = look.palette[PART.BOTTOM] = color;
    return look;
  }
  throw new Error('vhodná plavkyně se nenašla');
}

/**
 * Ve stránce: plavec, který se hodí do záběru. Během `time` s se neotočí a co nejméně dalších plavců má za zády nebo těsně vedle sebe
 * v pohledu kamery `side` m stranou a `ahead` m před ním. Vrací položku z `game.bathers.swimming()`.
 */
export async function pickSwimmer(g, { side = 1.3, ahead = 1.8, time = 3 } = {}) {
  const { laneAt, SWIM_SPEED } = await import('/src/city/batherLogic.ts'), all = [...g.bathers.swimming()], lanes = new Map([...g.bathers.swimmers.values()].map((w) => [w.id, w]));
  const at = (s, t) => { const w = lanes.get(s.id); return w && !w.gone ? laneAt(w.lane, w.s + SWIM_SPEED * t) : { x: s.x, z: s.z, heading: s.heading }; };
  const crowd = (s) => {
    let n = 0;
    for (let i = 0; i < 5; i++) {
      const t = time * i / 4, p = at(s, t), a = Math.sin(p.heading), b = Math.cos(p.heading), cx = p.x + a * ahead + b * side, cz = p.z + b * ahead - a * side, vx = p.x + a * 0.5 - cx, vz = p.z + b * 0.5 - cz, v = Math.hypot(vx, vz);
      if (Math.cos(p.heading - s.heading) < 0.995) n += 10;
      for (const o of all) { if (o.id === s.id) continue; const q = at(o, t), dx = q.x - cx, dz = q.z - cz, d = Math.hypot(dx, dz); if (d < 25 && (dx * vx + dz * vz) / (d * v) > (d < 8 ? 0.8 : 0.96)) n += d < 12 ? 2 : 1; }
    }
    return n;
  };
  return all.map((s) => ({ s, n: crowd(s) })).sort((a, b) => a.n - b.n || a.s.id - b.s.id)[0]?.s;
}

/**
 * Ve stránce: plavci `id` (z `game.bathers.swimming()`) nastaví vzhled, rekreační styl s hlavou nad vodou (`high` 0 = obličej se noří)
 * a fázi tempa 0–1, případně účes `hair` ('bun' nebo 'ponytail') (0 rozevření paží, 0,44 nádech, 0,61 kop, 0,8–1 splývání).
 * Podrobná postava Ultra se pak staví znovu, před natáčením počkej, až `game.people.crowd.building` klesne na 0.
 */
export async function castSwimmer(g, id, at = 0.93, high = 1, hair = undefined) {
  const [{ generatePerson }, { personFeatures }, { BODIES }, { PART }] = await Promise.all(['generator', 'features', 'archetypes', 'rig'].map((f) => import(/* @vite-ignore */ `/src/people/${f}.ts`)));
  g.people.setLook(id, sportySwimmer({ generatePerson, personFeatures, BODIES, PART }, undefined, hair));
  g.people.setGait(id, at * Math.PI * 2, high);
}

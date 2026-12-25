// #550 · izolovaná zkouška, nikoliv součást CameraRig ani streamingu.
// Jedna hodnota popisuje obraz i dotaz. steps = počet pixelů ze 16 pro LOD1.
export function shell(near, far, steps) {
  if (!['ipr0', 'full', 'core'].includes(near) || !['ipr1', 'far'].includes(far) ||
      !Number.isInteger(steps) || steps < 0 || steps > 16) throw Error('Neplatný plášť');
  const ids = [...(steps < 16 ? [near] : []), ...(steps > 0 ? [far] : [])];
  return Object.freeze({ ids: Object.freeze(ids), steps });
}

export const CLOSE = 12, RETURN = 6; // m/s podél ramene, ne rychlost při orbitě

function checked(value) {
  if (!Number.isFinite(value) || value < 0) throw Error('Neznámý prostor nebo neplatný krok');
  return value;
}

// Vstupem odpovědi je až připravená, ověřená dvojice (při 404 náhrada).
// Síť nesmí měnit zveřejněný snímek. Nový požadavek ruší i rozpracovanou
// výměnu, ale nezahodí dosud kreslenou geometrii ani aktuální délku.
export function motion() {
  let active, wanted, pending, distance;
  return {
    mount(initial) {
      pending = distance = undefined;
      active = wanted = initial;
    },
    request() {
      if (!active) throw Error('Chybí výchozí plášť');
      wanted = active;
      pending = Symbol();
      return pending;
    },
    reply(ticket, prepared) {
      if (!pending || ticket !== pending) return false;
      pending = undefined;
      if (prepared) wanted = prepared;
      return true;
    },
    // limit musí pokaždé vycházet z aktuálního oka a směru (i při dt=0).
    // Cesta od poslední kamery probíhá ještě ve staré scéně. Novou smíme
    // zveřejnit až v koncové poloze, kde vyhovuje i celé nové rameno.
    frame(dt, limit, clearPath) {
      if (!active) throw Error('Neznámý prostor');
      const step = Math.min(.05, checked(dt));
      const here = checked(limit(active));
      const there = active === wanted ? here : checked(limit(wanted));
      const last = distance ?? here;
      let next = Math.min(here, last + RETURN * step, Math.max(there, last - CLOSE * step));
      // U vypuklého rohu může spojnice dvou bezpečných konců řezat zeď.
      // Zkusit kratší rameno, vždy z původní pozice. Nespoléhat na to,
      // že průchodnost je monotónní, ani na bezpečnost samotného oka.
      let retries = 0;
      while (!clearPath(active, next)) {
        if (!next) throw Error('Neprůchodná trajektorie');
        next = ++retries <= 32 ? next * .9 : 0;
      }
      const before = active;
      if (next <= there) active = wanted;
      distance = next;
      return { before, visible: active, wanted, distance, retries, waiting: active !== wanted };
    },
  };
}

// Nezávislá pojistka pro blízkou rovinu. Vzdálenost bodu od množiny
// trojúhelníků je 1-Lipschitzovská: o volnou mezeru lze bezpečně postoupit.
// Po vyčerpání iterací vrátit jen prokázaný úsek, ne zbytek paprsku.
export function clearPrefix(length, radius, separation) {
  checked(length);
  checked(radius);
  let d = 0;
  for (let i = 0; i < 96 && d < length; i++) {
    const gap = checked(separation(d)) - radius;
    if (gap < 0 && !d) throw Error('Počátek bez rezervy');
    if (gap <= 1e-6) break;
    d = Math.min(length, d + gap);
  }
  return d;
}

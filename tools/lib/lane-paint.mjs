// Malba na vozovce, nikoli dopravní oprávnění: „yes“ pro autobus a „shared_lane“ pro kolo nejsou vyhrazený pruh.
// Maska bus počítá pruhy zleva doprava ve směru OSM; v protisměru je pořadí turn:lanes:backward obrácené.
export function laneProfile(t, count, oneway) {
  const n = Math.min(7, count);
  if (!n || count > 7) return null;
  // Výslovné „bez čar“ ani nerozpoznané řazení nesmí spadnout do odhadu podle tvaru křižovatky.
  if (t.lane_markings === 'no') return n > 1 ? { bus: 0, cycle: 0, advisory: 0, park: 0, back: 0, turns: ['0','0'] } : null;
  const dir = (key, f) => t[key + (f ? ':forward' : ':backward')] ?? (oneway && (t.oneway !== '-1') === f ? t[key] : undefined);
  const known = (f) => Number(t['lanes:' + (f ? 'forward' : 'backward')]) ||
    dir('turn:lanes', f)?.split('|').length || dir('bus:lanes', f)?.split('|').length;
  const back = oneway ? (t.oneway === '-1' ? n : 0) : Math.max(0, Math.min(n, known(false) ?? n - (known(true) ?? Math.ceil(n / 2))));
  let bus = 0, cycle = 0, park = 0, advisory = 0;
  const turns = [];
  for (const f of [true, false]) {
    const k = f ? n - back : back;
    const mask = (i) => 1 << (f ? back + i : back - 1 - i);
    const tt = dir('turn:lanes', f)?.split('|');
    const arr = tt?.length === k ? tt.map(v => v.split(';').reduce((a, s) => a | (/^(slight_|sharp_)?left$/.test(s) ? 1 : s === 'through' ? 2 : /^(slight_|sharp_)?right$/.test(s) ? 4 : 0), 0)).join('') : tt ? '0' : '';
    turns.push(arr);
    const bb = (dir('bus:lanes', f) ?? dir('psv:lanes', f))?.split('|');
    if (bb?.length === k) bb.forEach((v, i) => { if (v === 'designated') bus |= mask(i); });
    else if (k && Number(dir('lanes:bus', f)) === 1) bus |= mask(k - 1);
  }
  for (const [side, bit] of [['left', 1], ['right', 2]]) {
    const val = (key, sub = '') => t[key + ':' + side + sub] ?? t[key + ':both' + sub];
    if (val('cycleway') === 'lane') {
      cycle |= bit;
      if ((val('cycleway', ':lane') ?? t['cycleway:lane']) === 'advisory') advisory |= bit;
    }
    if (val('parking', ':markings') === 'yes' && val('parking', ':orientation') === 'parallel') park |= bit;
    if (val('busway') === 'lane' || (t.busway === 'lane' && side === 'right')) bus |= 1 << (bit === 1 ? 0 : n - 1);
  }
  if (t.highway === 'busway') bus = (1 << n) - 1;
  return bus || cycle || park || turns.some(Boolean) ? { bus, cycle, advisory, park, back, turns } : null;
}

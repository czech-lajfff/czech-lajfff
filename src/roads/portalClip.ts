/** Fragmentové oříznutí povrchu v nájezdu. Zachová souvislý povrch pod vozovkou. */
export function portalClipGlsl(cuts: readonly number[][], position: string, elevation: string): string {
  const test = ([ax, az, bx, bz, radius, start = 0, end = 0, ay, by, keep, , shift = 0]: readonly number[]) => {
    const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz);
    const aboveFloor = Number.isFinite(ay) && Number.isFinite(by)
      ? ` && ${elevation} > mix(${(ay - 0.04).toFixed(3)}, ${(by - 0.04).toFixed(3)}, clamp(s / ${length.toFixed(3)}, 0.0, 1.0))`
      : '';
    // od této výšky povrch zůstává (zásyp nad ústím)
    const below = keep === undefined ? '' : ` && ${elevation} < ${keep.toFixed(3)}`;
    return `{vec2 d=${position}-vec2(${ax.toFixed(3)},${az.toFixed(3)});
      vec2 f=vec2(${(dx / length).toFixed(7)},${(dz / length).toFixed(7)});
      float s=dot(d,f); if(s>=${(-start).toFixed(3)} && s<=${(length + end).toFixed(3)}
        && abs(dot(d,vec2(f.y,-f.x))${shift ? ` - ${shift.toFixed(3)}` : ''})<${radius.toFixed(3)}${aboveFloor}${below}) discard;}`;
  };
  // Každý portál má vlastní obálku, mimo ni se jeho výřezy netestují.
  const portals: (readonly number[])[][] = [];
  for (const cut of cuts) {
    const last = portals.at(-1)?.at(-1);
    if (last && Math.hypot(last[2] - cut[0], last[3] - cut[1]) < 0.02) portals.at(-1)!.push(cut);
    else portals.push([cut]);
  }
  const blocks = portals.map((group) => {
    // přesah řezů v oblouku (`start`, `end`) sahá za jejich konce
    const pad = Math.max(...group.map(([, , , , r, start = 0, end = 0, , , , , shift = 0]) => r + Math.max(start, end) + Math.abs(shift)));
    const xs = group.flatMap(([ax, , bx]) => [ax, bx]), zs = group.flatMap(([, az, , bz]) => [az, bz]);
    return `if(${position}.x>${(Math.min(...xs) - pad).toFixed(2)} && ${position}.x<${(Math.max(...xs) + pad).toFixed(2)}
    && ${position}.y>${(Math.min(...zs) - pad).toFixed(2)} && ${position}.y<${(Math.max(...zs) + pad).toFixed(2)}){${group.map(test).join('\n')}}`;
  });
  return `
#ifdef TUNNEL_CUT
  ${blocks.join('\n  ')}
#endif
`;
}

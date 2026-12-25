// Vrací podíl bílého nátěru v doloženém profilu. Hledá pouze nejbližší rozhraní pruhů, bez smyčky.
// Metrická souřadnice u je kladná doprava od směru cesty v OSM.
export const lanePaintGlsl = `
// Obě hrany jsou vyhlazené, včetně začátku periody. Když je dílek kratší než pixel, zůstane průměr.
float paintDash(float v, float period, float run, float fv) {
  float d = mod(v + 0.5*(period-run), period) - 0.5*period;
  return mix(rline(d,0.5*run,fv),run/period,smoothstep(0.25*run,run,fv));
}
float lanePaint(int flags, int n, int center, float hw, float u, float v, float fu, float fv, float dash) {
  int bus = flags & 127, bike = (flags >> 7) & 3, park = (flags >> 9) & 3, back = (flags >> 11) & 7;
  int side = u < 0.0 ? 1 : 2;
  float bw = min(1.45, hw * 0.3);
  float lo = -hw + ((bike & 1) != 0 ? bw : 0.0), hi = hw - ((bike & 2) != 0 ? bw : 0.0);
  float w = (hi-lo) / float(max(1,n)), col = (u-lo)/w;
  int lane = clamp(int(floor(col)), 0, n-1), k = clamp(int(floor(col+0.5)), 0, n);
  float x = u - lo - float(k)*w;
  float paint = 0.0;
  if (k > 0 && k < n) {
    bool solid = ((bus >> (k-1)) & 3) != 0;
    bool divider = k == back;
    if (solid || !divider || center != 0) paint = rline(divider && center == 3 ? abs(x)-0.16 : x, solid ? 0.105 : 0.065, fu)
      * (solid || (divider && center >= 2) ? 1.0 : dash);
  }
  if ((park & side) != 0) paint = max(paint, rline(abs(u)-hw+0.75, 0.065, fu) * paintDash(v,2.0,1.0,fv));
  if ((bike & side) != 0) {
    float advisory = ((flags >> 14) & side) != 0 ? dash : 1.0;
    paint = max(paint, rline(abs(u)-hw+bw, 0.065, fu) * advisory);
  }
  bool inBike = u < lo || u > hi;
  if ((inBike || ((bus >> lane) & 1) != 0) && max(fu,fv) < 0.5) {
    float across = inBike ? u - sign(u)*(hw-bw*0.5) : u - lo - (float(lane)+0.5)*w;
    vec2 size = inBike ? vec2(bw,2.15) : vec2(min(2.4,w),3.7);
    float dir = (inBike ? (back == n || (back > 0 && side == 1)) : lane < back) ? -1.0 : 1.0;
    vec2 uv = vec2(across, mod(v,32.0)-16.0)*dir/size+0.5;
    if (all(lessThan(abs(uv-0.5),vec2(0.5)))) {
      vec2 tex = vec2((uv.x + (inBike ? 1.0 : 0.0))*0.5, uv.y);
      // LOD z nezalomených souřadnic; z dálky se úzké tahy slijí v mipmapě a pak ztratí kontrast.
      float lod = log2(max(1.0,128.0*max(fu/size.x,fv/size.y)));
      paint = max(paint, textureLod(uLaneSymbols,tex,lod).r * (1.0-smoothstep(0.12,0.5,max(fu,fv))));
    }
  }
  return paint;
}`;

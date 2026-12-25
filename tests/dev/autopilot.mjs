// Autopilot pro testy letu: v prohlížeči ovládá letadlo jen přes virtuální vstupy (stejné jako klávesy),
// takže ověřuje skutečný letový model hry. Režimy: 'takeoff' (vzlet a stoupání), 'approach' (ILS a přistání).
export function installAutopilot() {
  const g = window.game;
  const inp = g.input;
  const keys = ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'KeyQ', 'KeyE', 'ShiftLeft', 'KeyX', 'Space'];
  const ap = { mode: 'off', log: [], targetY: 0, t: 0, touchdown: null, maxVy: 0 };
  const set = (k, v) => inp.setVirtual(k, Math.max(0, Math.min(1, v)));
  const axis = (neg, pos, v) => { set(pos, v > 0 ? v : 0); set(neg, v < 0 ? -v : 0); };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  function state(v) {
    const THREE_V = v.pos.constructor;
    const fwd = new THREE_V(0, 0, 1).applyQuaternion(v.quat);
    const left = new THREE_V(1, 0, 0).applyQuaternion(v.quat);
    const pitch = Math.asin(clamp(fwd.y, -1, 1));
    const h = Math.atan2(fwd.x, fwd.z);
    return { fwd, left, pitch, h, speed: v.vel.length(), vs: v.vel.y };
  }
  function throttleTo(v, target) {
    const s = v.vel.length();
    set('ShiftLeft', s < target - 0.5 ? 1 : 0);
    set('KeyX', s > target + 0.5 ? 1 : 0);
  }
  function steer(st, hTarget, maxBank = 0.4) {
    const err = wrap(hTarget - st.h);
    // kurz h roste doleva; kladný bank = náklon vlevo, levé křídlo (+X) je pak dole
    const bank = clamp(err * 1.2, -maxBank, maxBank);
    axis('KeyA', 'KeyD', clamp(-(bank + st.left.y) * 3, -1, 1));
  }
  function pitchTo(st, target) { axis('KeyW', 'KeyS', clamp((target - st.pitch) * 4, -1, 1)); }
  ap.tick = () => {
    const v = g.vehicles.current;
    if (!v || v.kind !== 'plane' || ap.mode === 'off') { for (const k of keys) set(k, 0); return; }
    const st = state(v);
    ap.t++;
    if (ap.mode === 'takeoff') {
      set('ShiftLeft', 1);
      set('KeyX', 0);
      if (!v.airborne) { pitchTo(st, st.speed > 26 ? 0.12 : 0); axis('KeyA', 'KeyD', 0); axis('KeyQ', 'KeyE', 0); }
      else {
        const climb = clamp((ap.targetY - v.pos.y) * 0.01, -0.05, 0.14);
        pitchTo(st, climb);
        steer(st, ap.hold ?? st.h, 0.2);
      }
    } else if (ap.mode === 'approach') {
      const ils = g.airport.airport?.ils;
      if (!v.airborne) {
        // dojezd: osa dráhy, brzdy
        set('ShiftLeft', 0); set('KeyX', 1); set('Space', 1);
        axis('KeyW', 'KeyS', 0); axis('KeyA', 'KeyD', 0);
        if (ils) { const hT = Math.atan2(Math.sin(ils.end.course), -Math.cos(ils.end.course)); axis('KeyQ', 'KeyE', clamp(wrap(hT - st.h) * 3, -1, 1) * -1); }
        if (!ap.touchdown) ap.touchdown = { x: v.pos.x, z: v.pos.z, t: ap.t };
        return;
      }
      if (!ils) { pitchTo(st, 0); return; }
      // směr: osa dráhy + korekce boční odchylky (kladná = vpravo od osy, kurz h roste doleva)
      const hRwy = Math.atan2(Math.sin(ils.end.course), -Math.cos(ils.end.course));
      const corr = clamp(ils.lateral * 0.004, -0.35, 0.35);
      steer(st, hRwy + corr, 0.25);
      const hgt = ils.height;
      if (hgt > 6) {
        // sestupová rovina: cílová vertikální rychlost + korekce výšky
        const vsT = -st.speed * Math.tan(3 * Math.PI / 180) + clamp((ils.targetHeight - hgt) * 0.08, -2, 2);
        pitchTo(st, Math.asin(clamp(vsT / Math.max(10, st.speed), -0.3, 0.3)));
        throttleTo(v, 24);
      } else {
        // podrovnání: nos mírně nahoru, plyn jen na udržení ~70 km/h
        pitchTo(st, 0.04);
        throttleTo(v, 19);
      }
      ap.maxVy = Math.min(ap.maxVy, v.vel.y);
    }
    if (ap.t % 30 === 0) ap.log.push({ m: ap.mode, y: Math.round(v.pos.y), spd: +st.speed.toFixed(1), vs: +v.vel.y.toFixed(1), air: v.airborne, ils: ils2(g) });
  };
  function ils2(g) { const i = g.airport.airport?.ils; return i ? { rw: i.end.id, d: Math.round(i.dist), lat: Math.round(i.lateral), h: Math.round(i.height), th: Math.round(i.targetHeight) } : null; }
  const loop = () => { try { ap.tick(); } catch (e) { ap.err = String(e); } requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  window.__ap = ap;
}

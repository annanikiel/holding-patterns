/*
 * Holding pattern wind-correction maths.
 *
 * Conventions
 *   - All directions in degrees, clockwise from north, in the same reference
 *     as the hold (normally magnetic). Wind direction is where it blows FROM.
 *   - Speeds in knots, times in seconds.
 *   - Coordinates: x = east, y = north, in nautical miles; the fix is (0,0).
 *
 * The "exact" solution flies the hold in the air mass with constant-rate turns
 * (rate 1 = 3°/s, optionally limited to 25° bank) and solves for the outbound
 * heading and outbound time that roll the aircraft out of the inbound turn
 * established on the inbound course, exactly the inbound leg time from the fix.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HoldMath = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const D2R = Math.PI / 180;
  const R2D = 180 / Math.PI;
  const KT_TO_MS = 1852 / 3600;
  const G = 9.80665;

  const norm360 = (a) => ((a % 360) + 360) % 360;
  /** Signed difference a - b in (-180, 180]. */
  const angDiff = (a, b) => {
    let d = norm360(a - b);
    if (d > 180) d -= 360;
    return d;
  };
  const vec = (hdg, spd) => [spd * Math.sin(hdg * D2R), spd * Math.cos(hdg * D2R)];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1];

  /** Wind vector (where the air moves TO), knots. */
  const windVector = (fromDir, speed) => vec(fromDir + 180, speed);

  /** Turn rate in °/s: rate 1, reduced if that needs more than maxBank. */
  function turnRate(tas, maxBank) {
    if (!maxBank) return 3;
    const rateForBank = (G * Math.tan(maxBank * D2R)) / (tas * KT_TO_MS) * R2D;
    return Math.min(3, rateForBank);
  }

  /**
   * Heading and groundspeed to make good a track.
   * Returns null if the crosswind exceeds TAS or groundspeed would be <= 0.
   */
  function solveTrack(track, tas, wind) {
    const u = vec(track, 1);
    const n = [u[1], -u[0]]; // unit normal pointing right of track
    const wc = dot(wind, n);
    if (Math.abs(wc) >= tas) return null;
    const wca = Math.asin(-wc / tas) * R2D;
    const hdg = norm360(track + wca);
    const gs = tas * Math.cos(wca * D2R) + dot(wind, u);
    if (gs <= 0) return null;
    return { track: norm360(track), hdg, wca, gs, headwind: -dot(wind, u), crosswind: wc };
  }

  /** Degrees turned going from h0 to h1 in direction s (+1 right, -1 left). */
  const turnAngle = (h0, h1, s) => (s > 0 ? norm360(h1 - h0) : norm360(h0 - h1));

  /**
   * Fly a turn. Returns end position, duration (s) and optional sampled path.
   * pos in nm, tas/wind in kt, rate in °/s.
   */
  function flyTurn(pos, h0, h1, s, tas, wind, rate, samples) {
    const ang = turnAngle(h0, h1, s);
    const dur = ang / rate;
    const wr = s * rate * D2R * 3600; // rad per hour, signed
    const r = tas / wr; // nm (signed)
    const at = (t) => {
      const th = (h0 + s * rate * t) * D2R;
      const th0 = h0 * D2R;
      const hrs = t / 3600;
      return [
        pos[0] + r * (Math.cos(th0) - Math.cos(th)) + wind[0] * hrs,
        pos[1] + r * (Math.sin(th) - Math.sin(th0)) + wind[1] * hrs,
      ];
    };
    const path = [];
    if (samples) for (let i = 0; i <= samples; i++) path.push(at((dur * i) / samples));
    return { end: at(dur), dur, path };
  }

  function flyStraight(pos, hdg, tas, wind, secs) {
    const v = vec(hdg, tas);
    const hrs = secs / 3600;
    return [pos[0] + (v[0] + wind[0]) * hrs, pos[1] + (v[1] + wind[1]) * hrs];
  }

  /**
   * Simulate one circuit starting overhead the fix on the inbound heading.
   * Returns geometry plus the errors used by the solver.
   */
  function simulate(p, hOut, tOut, withPath) {
    const { inb, s, tas, wind, rate, tIn } = p;
    const u = vec(inb.track, 1);
    const n = [u[1], -u[0]];
    const t1 = flyTurn([0, 0], inb.hdg, hOut, s, tas, wind, rate, withPath ? 40 : 0);
    const p2 = flyStraight(t1.end, hOut, tas, wind, tOut);
    const t2 = flyTurn(p2, hOut, inb.hdg, s, tas, wind, rate, withPath ? 40 : 0);
    const end = t2.end;
    const along = dot(end, u); // negative = short of the fix
    const cross = dot(end, n);
    const inboundNm = (inb.gs * tIn) / 3600;
    return {
      t1, p2, t2, end,
      err: [cross, -along - inboundNm],
      along1: dot(t1.end, u),
      u, n,
    };
  }

  /**
   * Main entry point.
   * hold: { inboundCourse, turn: 'R'|'L', legMinutes }
   * cond: { tas, windDir, windSpeed, limitBank (bool) }
   */
  function computeHold(hold, cond) {
    const tas = +cond.tas;
    const s = hold.turn === 'L' ? -1 : 1;
    const tIn = (+hold.legMinutes || 1) * 60;
    const inboundTrack = norm360(+hold.inboundCourse);
    const outboundTrack = norm360(inboundTrack + 180);
    const wind = windVector(+cond.windDir || 0, +cond.windSpeed || 0);
    const rate = turnRate(tas, cond.limitBank === false ? 0 : 25);
    const radiusNm = tas / (rate * D2R * 3600);

    const result = {
      inboundTrack, outboundTrack, tas, rate, radiusNm, tIn,
      noWind: { inboundHdg: inboundTrack, outboundHdg: outboundTrack, outboundTime: tIn },
      ok: false,
    };

    if (!(tas > 0)) { result.error = 'Enter a TAS greater than zero.'; return result; }

    const inb = solveTrack(inboundTrack, tas, wind);
    const outTrk = solveTrack(outboundTrack, tas, wind);
    if (!inb || !outTrk) {
      result.error = 'Wind is too strong for this TAS on the hold courses.';
      return result;
    }
    result.inbound = inb;
    result.outboundLeg = outTrk; // simple track-keeping on the outbound leg

    // Rules of thumb (signed WCA = heading minus track on the inbound leg).
    result.rules = {
      inboundHdg: inb.hdg,
      outboundHdg2: norm360(outboundTrack - 2 * inb.wca),
      outboundHdg3: norm360(outboundTrack - 3 * inb.wca),
      outboundTime: Math.max(0, tIn - inb.headwind * (tIn / 60)), // 1 s/kt per minute of leg
    };

    // Newton solve for outbound heading and outbound time (from wings level).
    const p = { inb, s, tas, wind, rate, tIn };
    let h = result.rules.outboundHdg3;
    let t = Math.max(5, tIn * inb.gs / outTrk.gs);
    let converged = false;
    for (let i = 0; i < 60; i++) {
      const e = simulate(p, h, t).err;
      if (Math.abs(e[0]) < 1e-6 && Math.abs(e[1]) < 1e-6) { converged = true; break; }
      const dh = 0.01, dt = 0.01;
      const eh = simulate(p, h + dh, t).err;
      const et = simulate(p, h, t + dt).err;
      const J = [
        [(eh[0] - e[0]) / dh, (et[0] - e[0]) / dt],
        [(eh[1] - e[1]) / dh, (et[1] - e[1]) / dt],
      ];
      const det = J[0][0] * J[1][1] - J[0][1] * J[1][0];
      if (!isFinite(det) || Math.abs(det) < 1e-12) break;
      let stepH = (J[1][1] * e[0] - J[0][1] * e[1]) / det;
      let stepT = (-J[1][0] * e[0] + J[0][0] * e[1]) / det;
      // Damp large steps so we stay on the same branch of the turn geometry.
      const k = Math.min(1, 20 / Math.abs(stepH), 30 / Math.abs(stepT));
      h = norm360(h - k * stepH);
      t = t - k * stepT;
      if (t < 0) t = 1;
    }

    if (!converged) {
      result.error = 'No solution: the wind is too strong for this hold at this TAS.';
      return result;
    }

    const sim = simulate(p, h, t, true);
    const gsOutVec = (() => { const v = vec(h, tas); return [v[0] + wind[0], v[1] + wind[1]]; })();
    const outGs = Math.hypot(gsOutVec[0], gsOutVec[1]);
    const closing = -dot(gsOutVec, sim.u); // kt moving away from the fix along the course
    // Abeam the fix: along-track coordinate of 0 on the outbound leg.
    let abeamAfter = 0;
    if (sim.along1 > 0 && closing > 0) abeamAfter = (sim.along1 / closing) * 3600;
    const timingFrom = abeamAfter > 0 ? 'abeam' : 'wings level';
    const timeFromTimingPoint = t - abeamAfter;

    result.ok = timeFromTimingPoint >= 0;
    if (!result.ok) {
      result.error = 'No usable outbound leg: the turn alone takes the aircraft past the end of the leg.';
    }
    result.exact = {
      outboundHdg: h,
      outboundTimeFromWingsLevel: t,
      abeamAfter,
      timingFrom,
      outboundTime: Math.max(0, timeFromTimingPoint),
      outboundGs: outGs,
      inboundGs: inb.gs,
      turn1Secs: sim.t1.dur,
      turn2Secs: sim.t2.dur,
      totalSecs: sim.t1.dur + t + sim.t2.dur + tIn,
      path: [...sim.t1.path, ...sim.t2.path, [0, 0]],
    };
    return result;
  }

  /** No-wind racetrack outline for drawing, same frame as computeHold paths. */
  function noWindPath(hold, tas, limitBank) {
    const s = hold.turn === 'L' ? -1 : 1;
    const trk = norm360(+hold.inboundCourse);
    const rate = turnRate(tas, limitBank === false ? 0 : 25);
    const tIn = (+hold.legMinutes || 1) * 60;
    const calm = [0, 0];
    const t1 = flyTurn([0, 0], trk, trk + 180, s, tas, calm, rate, 40);
    const p2 = flyStraight(t1.end, trk + 180, tas, calm, tIn);
    const t2 = flyTurn(p2, trk + 180, trk, s, tas, calm, rate, 40);
    return [...t1.path, ...t2.path, [0, 0]];
  }

  /**
   * Entry procedure for an aircraft arriving at the fix on a given heading.
   * Uses the standard 70° sector line; ±5° is flexibility either side.
   */
  function entryFor(hold, arrivalHeading) {
    const c = norm360(+hold.inboundCourse);
    const r = angDiff(+arrivalHeading, c); // relative to the inbound course
    const right = hold.turn !== 'L';
    let entry;
    if (right) {
      if (r >= -70 && r <= 110) entry = 'Direct';
      else if (r > 110) entry = 'Offset (teardrop)';
      else entry = 'Parallel';
    } else {
      if (r >= -110 && r <= 70) entry = 'Direct';
      else if (r < -110) entry = 'Offset (teardrop)';
      else entry = 'Parallel';
    }
    const boundaries = right ? [-70, 110, 180] : [70, -110, 180];
    const nearest = Math.min(...boundaries.map((b) => Math.abs(angDiff(r, b))));
    const out = norm360(c + 180);
    const info = {
      entry,
      nearBoundary: nearest <= 5,
      offsetTrack: norm360(out + (right ? -30 : 30)),
      parallelTrack: out,
    };
    return info;
  }

  return {
    norm360, angDiff, windVector, turnRate, solveTrack, computeHold, noWindPath, entryFor,
  };
});

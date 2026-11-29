/*
 * Holding pattern wind-correction maths.
 *
 * Conventions
 *   - Directions in degrees clockwise from north, in the hold's reference
 *     (magnetic). Wind direction is where it blows FROM.
 *   - Speeds in knots, times in seconds.
 *   - Coordinates: x = east, y = north, nautical miles; the fix is (0,0).
 *
 * Two ways of flying the hold are computed:
 *   rules  – inbound heading corrected for drift, outbound heading with 3×
 *            the inbound drift, outbound time = leg time + 1 s per kt of
 *            headwind on the outbound leg (− for tailwind).
 *   exact  – turns flown in the moving air mass; solves the outbound heading
 *            and time that roll out on the inbound course exactly one leg
 *            time from the fix.
 * Both are then flown through the same simulation to draw the ground track.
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
  /** Signed difference a − b in (−180, 180]. */
  const angDiff = (a, b) => {
    let d = norm360(a - b);
    if (d > 180) d -= 360;
    return d;
  };
  const vec = (hdg, spd) => [spd * Math.sin(hdg * D2R), spd * Math.cos(hdg * D2R)];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
  const bearing = (v) => norm360(Math.atan2(v[0], v[1]) * R2D);

  /** Wind vector (where the air moves TO), knots. */
  const windVector = (fromDir, speed) => vec(fromDir + 180, speed);

  /** TAS from IAS with the 2 % per 1000 ft rule of thumb. */
  const tasFromIas = (ias, altFt) => ias * (1 + 0.02 * (altFt || 0) / 1000);

  /** Turn rate in °/s: rate 1, reduced if that needs more than maxBank. */
  function turnRate(tas, maxBank) {
    if (!maxBank) return 3;
    return Math.min(3, ((G * Math.tan(maxBank * D2R)) / (tas * KT_TO_MS)) * R2D);
  }

  /** Heading and groundspeed to make good a track (null if impossible). */
  function solveTrack(track, tas, wind) {
    const u = vec(track, 1);
    const n = [u[1], -u[0]]; // right of track
    const wc = dot(wind, n);
    if (Math.abs(wc) >= tas) return null;
    const wca = Math.asin(-wc / tas) * R2D;
    const gs = tas * Math.cos(wca * D2R) + dot(wind, u);
    if (gs <= 0) return null;
    return { track: norm360(track), hdg: norm360(track + wca), wca, gs, headwind: -dot(wind, u), crosswind: wc };
  }

  /** Degrees turned from h0 to h1 in direction s (+1 right, −1 left). */
  const turnAngle = (h0, h1, s) => (s > 0 ? norm360(h1 - h0) : norm360(h0 - h1));

  /** Constant-rate turn in the air mass, drifting with the wind. */
  function flyTurn(pos, h0, h1, s, tas, wind, rate, samples) {
    const ang = turnAngle(h0, h1, s);
    const dur = ang / rate;
    const r = tas / (s * rate * D2R * 3600); // nm, signed
    const th0 = h0 * D2R;
    const at = (t) => {
      const th = (h0 + s * rate * t) * D2R;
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

  const groundVel = (hdg, tas, wind) => { const v = vec(hdg, tas); return [v[0] + wind[0], v[1] + wind[1]]; };

  /** Shared setup for a hold and conditions. */
  function setup(hold, cond) {
    const tas = +cond.tas;
    const s = hold.turn === 'L' ? -1 : 1;
    const tIn = (+hold.legMinutes || 1) * 60;
    const inboundTrack = norm360(+hold.inboundCourse);
    const outboundTrack = norm360(inboundTrack + 180);
    const wind = windVector(+cond.windDir || 0, +cond.windSpeed || 0);
    const rate = turnRate(tas, cond.limitBank === false ? 0 : 25);
    const u = vec(inboundTrack, 1);
    return { tas, s, tIn, inboundTrack, outboundTrack, wind, rate, u, n: [u[1], -u[0]] };
  }

  /**
   * Fly one circuit from overhead the fix on the inbound heading:
   * outbound turn to hOut, outbound leg of tOut seconds from wings level,
   * inbound turn back to the inbound heading.
   */
  function circuit(S, inbHdg, hOut, tOut, samples) {
    const t1 = flyTurn([0, 0], inbHdg, hOut, S.s, S.tas, S.wind, S.rate, samples);
    const p2 = flyStraight(t1.end, hOut, S.tas, S.wind, tOut);
    const t2 = flyTurn(p2, hOut, inbHdg, S.s, S.tas, S.wind, S.rate, samples);
    return { t1, p2, t2, end: t2.end };
  }

  /** Seconds after wings level outbound until abeam the fix (0 if already past). */
  function abeamDelay(S, t1End, hOut) {
    const along1 = dot(t1End, S.u);
    const closing = -dot(groundVel(hOut, S.tas, S.wind), S.u);
    return along1 > 0 && closing > 0 ? (along1 / closing) * 3600 : 0;
  }

  /** Describe how a flown circuit ends: cross-track offset and time back to the fix. */
  function rollout(S, end, inbGs) {
    const cross = dot(end, S.n); // + = right of the inbound course (looking inbound)
    const distToFix = Math.hypot(end[0], end[1]);
    const ahead = -dot(end, S.u);
    return { cross, distToFix, inboundSecs: ahead > 0 ? (distToFix / inbGs) * 3600 : 0 };
  }

  /** Exact solution by Newton iteration on (outbound heading, outbound time). */
  function solveExact(S, inb, h0, t0) {
    const err = (h, t) => {
      const c = circuit(S, inb.hdg, h, t, 0);
      return [dot(c.end, S.n), -dot(c.end, S.u) - (inb.gs * S.tIn) / 3600];
    };
    let h = h0, t = t0;
    for (let i = 0; i < 60; i++) {
      const e = err(h, t);
      if (Math.abs(e[0]) < 1e-6 && Math.abs(e[1]) < 1e-6) return { h, t };
      const dh = 0.01, dt = 0.01;
      const eh = err(h + dh, t), et = err(h, t + dt);
      const J = [[(eh[0] - e[0]) / dh, (et[0] - e[0]) / dt], [(eh[1] - e[1]) / dh, (et[1] - e[1]) / dt]];
      const det = J[0][0] * J[1][1] - J[0][1] * J[1][0];
      if (!isFinite(det) || Math.abs(det) < 1e-12) break;
      const sh = (J[1][1] * e[0] - J[0][1] * e[1]) / det;
      const st = (-J[1][0] * e[0] + J[0][0] * e[1]) / det;
      const k = Math.min(1, 20 / Math.abs(sh), 30 / Math.abs(st));
      h = norm360(h - k * sh);
      t = Math.max(1, t - k * st);
    }
    return null;
  }

  /**
   * hold: { inboundCourse, turn: 'R'|'L', legMinutes }
   * cond: { tas, windDir, windSpeed, limitBank }
   */
  function computeHold(hold, cond) {
    const S = setup(hold, cond);
    const result = {
      inboundTrack: S.inboundTrack, outboundTrack: S.outboundTrack, tas: S.tas, rate: S.rate,
      radiusNm: S.tas / (S.rate * D2R * 3600), tIn: S.tIn,
      noWind: { inboundHdg: S.inboundTrack, outboundHdg: S.outboundTrack, outboundTime: S.tIn },
      ok: false,
    };
    if (!(S.tas > 0)) { result.error = 'Enter an airspeed greater than zero.'; return result; }

    const inb = solveTrack(S.inboundTrack, S.tas, S.wind);
    const out = solveTrack(S.outboundTrack, S.tas, S.wind);
    if (!inb || !out) { result.error = 'Wind is too strong for this airspeed on the hold courses.'; return result; }
    result.inbound = inb;
    result.outboundLeg = out;

    const finish = (hOut, tFromWingsLevel) => {
      const c = circuit(S, inb.hdg, hOut, tFromWingsLevel, 40);
      const abeamAfter = abeamDelay(S, c.t1.end, hOut);
      return {
        outboundHdg: hOut,
        outboundTimeFromWingsLevel: tFromWingsLevel,
        abeamAfter,
        timingFrom: abeamAfter > 0 ? 'abeam' : 'wings level',
        outboundTime: Math.max(0, tFromWingsLevel - abeamAfter),
        outboundGs: Math.hypot(...groundVel(hOut, S.tas, S.wind)),
        inboundGs: inb.gs,
        turn1Secs: c.t1.dur,
        turn2Secs: c.t2.dur,
        totalSecs: c.t1.dur + tFromWingsLevel + c.t2.dur + S.tIn,
        rollout: rollout(S, c.end, inb.gs),
        path: [...c.t1.path, ...c.t2.path, [0, 0]],
      };
    };

    // Rules of thumb: 3× drift outbound, 1 s per kt of outbound headwind per minute of leg.
    const outHeadwind = out.headwind;
    const ruleHdg = norm360(S.outboundTrack - 3 * inb.wca);
    const ruleTime = Math.max(0, S.tIn + outHeadwind * (S.tIn / 60));
    {
      // Timing starts abeam or wings level, whichever is later.
      const t1 = flyTurn([0, 0], inb.hdg, ruleHdg, S.s, S.tas, S.wind, S.rate, 0);
      const delay = abeamDelay(S, t1.end, ruleHdg);
      result.rules = finish(ruleHdg, ruleTime + delay);
      result.rules.outboundHeadwind = outHeadwind;
      result.rules.timeAdjust = ruleTime - S.tIn;
      result.rules.outboundHdg2 = norm360(S.outboundTrack - 2 * inb.wca);
    }

    const ex = solveExact(S, inb, ruleHdg, Math.max(5, (S.tIn * inb.gs) / out.gs));
    if (ex) {
      result.exact = finish(ex.h, ex.t);
      if (ex.t - result.exact.abeamAfter < 0) result.exact = null;
    }
    result.ok = true;
    if (!result.exact) result.exactError = 'No exact solution: the wind is too strong for this hold at this airspeed.';
    return result;
  }

  /** No-wind racetrack, for drawing. */
  function noWindPath(hold, tas, limitBank) {
    const S = setup(hold, { tas, windDir: 0, windSpeed: 0, limitBank });
    const c = circuit(S, S.inboundTrack, S.outboundTrack, S.tIn, 40);
    return [...c.t1.path, ...c.t2.path, [0, 0]];
  }

  /**
   * Entry for an aircraft arriving at the fix on a given heading.
   * Standard 70° sector line; within 5° of a boundary either entry is fine.
   */
  function entryFor(hold, arrivalHeading) {
    const c = norm360(+hold.inboundCourse);
    const r = angDiff(+arrivalHeading, c);
    const right = hold.turn !== 'L';
    let entry;
    if (right) entry = r >= -70 && r <= 110 ? 'Direct' : r > 110 ? 'Teardrop' : 'Parallel';
    else entry = r >= -110 && r <= 70 ? 'Direct' : r < -110 ? 'Teardrop' : 'Parallel';
    const boundaries = right ? [-70, 110, 180] : [70, -110, 180];
    const nearest = Math.min(...boundaries.map((b) => Math.abs(angDiff(r, b))));
    const out = norm360(c + 180);
    return { entry, nearBoundary: nearest <= 5, offsetTrack: norm360(out + (right ? -30 : 30)), parallelTrack: out };
  }

  /** Turn in direction s, one degree at a time, until stop(pos, hdg) or maxDeg. */
  function turnUntil(pos, h, s, S, stop, maxDeg, path) {
    for (let d = 0; d < maxDeg; d++) {
      if (d > 0 && stop(pos, h, d)) break;
      const nh = norm360(h + s);
      pos = flyTurn(pos, h, nh, s, S.tas, S.wind, S.rate, 0).end;
      h = nh;
      path.push(pos);
    }
    return { pos, h };
  }

  /**
   * Ground track of the entry, flown with wind.
   * outHdg: outbound heading being used for the hold (for a direct entry).
   * Returns { entry, approach: [[x,y]...], path: [[x,y]...], legHdg }.
   */
  function entryPath(hold, cond, arrivalHeading, outHdg) {
    const S = setup(hold, cond);
    const info = entryFor(hold, arrivalHeading);
    const A = norm360(+arrivalHeading);
    const inb = solveTrack(S.inboundTrack, S.tas, S.wind);
    if (!inb) return { ...info, approach: [], path: [] };

    // Approach: 60 s on the arrival heading, ending overhead the fix.
    const gv = groundVel(A, S.tas, S.wind);
    const approach = [[-gv[0] / 60, -gv[1] / 60], [0, 0]];

    const path = [[0, 0]];
    let pos = [0, 0];
    let legHdg = null;
    if (info.entry === 'Direct') {
      const t = flyTurn(pos, A, outHdg, S.s, S.tas, S.wind, S.rate, 40);
      path.push(...t.path);
    } else {
      const track = info.entry === 'Teardrop' ? info.offsetTrack : info.parallelTrack;
      const leg = solveTrack(track, S.tas, S.wind);
      if (!leg) return { ...info, approach, path: [] };
      legHdg = leg.hdg;
      // Initial turn: teardrop takes the shorter way; parallel turns away from the holding side.
      const s1 = info.entry === 'Parallel' ? -S.s : angDiff(leg.hdg, A) >= 0 ? 1 : -1;
      const t1 = flyTurn(pos, A, leg.hdg, s1, S.tas, S.wind, S.rate, 30);
      path.push(...t1.path);
      pos = flyStraight(t1.end, leg.hdg, S.tas, S.wind, S.tIn);
      path.push(pos);
      if (info.entry === 'Teardrop') {
        // Turn in the hold direction onto the inbound heading, then to the fix.
        const t2 = flyTurn(pos, leg.hdg, inb.hdg, S.s, S.tas, S.wind, S.rate, 40);
        path.push(...t2.path);
      } else {
        // Turn towards the holding side until tracking to the fix, then fly to it.
        turnUntil(pos, leg.hdg, -S.s, S, (p, h, d) =>
          d > 90 && Math.abs(angDiff(bearing(groundVel(h, S.tas, S.wind)), bearing([-p[0], -p[1]]))) < 1.5, 330, path);
      }
      path.push([0, 0]);
    }
    return { ...info, approach, path, legHdg };
  }

  /**
   * Interpolate a forecast wind to an altitude from pressure-level data.
   * levels: [{ heightM, speed, dir }] (dir = from, speed any unit).
   */
  function windAtHeight(levels, heightM) {
    const ok = levels.filter((l) => [l.heightM, l.speed, l.dir].every((v) => v !== null && v !== undefined && isFinite(v)))
      .sort((a, b) => a.heightM - b.heightM);
    if (!ok.length) return null;
    const uv = (l) => windVector(l.dir, l.speed);
    let lo = ok[0], hi = ok[ok.length - 1];
    for (let i = 0; i < ok.length - 1; i++) {
      if (ok[i].heightM <= heightM && ok[i + 1].heightM >= heightM) { lo = ok[i]; hi = ok[i + 1]; break; }
    }
    const f = hi.heightM === lo.heightM ? 0 : Math.min(1, Math.max(0, (heightM - lo.heightM) / (hi.heightM - lo.heightM)));
    const a = uv(lo), b = uv(hi);
    const w = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    const speed = Math.hypot(w[0], w[1]);
    return { speed, dir: norm360(bearing(w) + 180), between: [lo, hi] };
  }

  return {
    norm360, angDiff, windVector, tasFromIas, turnRate, solveTrack, computeHold,
    noWindPath, entryFor, entryPath, windAtHeight,
  };
});

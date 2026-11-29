// Run with: node test/hold-math.test.js
const assert = require('assert');
const H = require('../hold-math.js');

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);
const angClose = (a, b, tol, msg) => assert.ok(Math.abs(H.angDiff(a, b)) <= tol, `${msg}: ${a} vs ${b}`);

// 1. No wind: headings are the courses, outbound time equals leg time.
{
  const r = H.computeHold({ inboundCourse: 270, turn: 'R', legMinutes: 1 },
                          { tas: 120, windDir: 0, windSpeed: 0 });
  assert.ok(r.ok, r.error);
  angClose(r.exact.outboundHdg, 90, 0.01, 'calm outbound hdg');
  close(r.exact.outboundTime, 60, 0.05, 'calm outbound time');
  angClose(r.inbound.hdg, 270, 1e-9, 'calm inbound hdg');
}

// 2. Pure headwind on inbound: no heading change, shorter outbound leg.
{
  const r = H.computeHold({ inboundCourse: 360, turn: 'R', legMinutes: 1 },
                          { tas: 120, windDir: 360, windSpeed: 20 });
  assert.ok(r.ok, r.error);
  close(r.inbound.gs, 100, 1e-9, 'inbound GS');
  angClose(r.exact.outboundHdg, 180, 0.01, 'headwind outbound hdg');
  assert.ok(r.exact.outboundTime < 60, 'outbound shorter with inbound headwind');
  close(r.rules.outboundTime, 40, 1e-6, '1 s/kt rule (tailwind outbound)');
  close(r.rules.timeAdjust, -20, 1e-9, 'rule adjustment');
}

// 3. Crosswind from the left on inbound: inbound heading left of track,
//    outbound heading turned the other way by about 2-3x the drift.
{
  const r = H.computeHold({ inboundCourse: 360, turn: 'R', legMinutes: 1 },
                          { tas: 120, windDir: 270, windSpeed: 20 });
  assert.ok(r.ok, r.error);
  assert.ok(r.inbound.wca < 0, 'inbound WCA into wind (left)');
  const outCorr = H.angDiff(r.exact.outboundHdg, 180);
  assert.ok(outCorr > 0, 'outbound correction to the right (into wind)');
  const ratio = outCorr / -r.inbound.wca;
  assert.ok(ratio > 1.5 && ratio < 4.5, `outbound/inbound drift ratio ${ratio}`);
}

// 4. The solved pattern closes: path ends at the fix, last point before it on course.
{
  const hold = { inboundCourse: 123, turn: 'L', legMinutes: 1.5 };
  const r = H.computeHold(hold, { tas: 140, windDir: 200, windSpeed: 35 });
  assert.ok(r.ok, r.error);
  const p = r.exact.path;
  const last = p[p.length - 2];
  const u = [Math.sin(123 * Math.PI / 180), Math.cos(123 * Math.PI / 180)];
  const cross = last[0] * u[1] - last[1] * u[0];
  close(cross, 0, 1e-5, 'rolls out on inbound course');
  const dist = Math.hypot(last[0], last[1]);
  close(dist, r.inbound.gs * 90 / 3600, 1e-5, 'inbound leg length');
}

// 5. Left and right holds mirror each other with a mirrored wind.
{
  const a = H.computeHold({ inboundCourse: 360, turn: 'R', legMinutes: 1 }, { tas: 120, windDir: 300, windSpeed: 25 });
  const b = H.computeHold({ inboundCourse: 360, turn: 'L', legMinutes: 1 }, { tas: 120, windDir: 60, windSpeed: 25 });
  close(H.angDiff(a.exact.outboundHdg, 180), -H.angDiff(b.exact.outboundHdg, 180), 1e-4, 'mirror heading');
  close(a.exact.outboundTime, b.exact.outboundTime, 1e-4, 'mirror time');
}

// 6. Bank limit lowers turn rate at high TAS.
close(H.turnRate(120, 25), 3, 1e-9, 'rate 1 at 120 kt');
assert.ok(H.turnRate(250, 25) < 3, 'bank limited at 250 kt');

// 7. Impossible wind is reported, not silently wrong.
{
  const r = H.computeHold({ inboundCourse: 90, turn: 'R', legMinutes: 1 }, { tas: 60, windDir: 0, windSpeed: 80 });
  assert.ok(!r.ok && r.error, 'error reported');
}

// 8. Entry sectors (right hold, inbound 360).
const R = { inboundCourse: 360, turn: 'R' };
assert.strictEqual(H.entryFor(R, 360).entry, 'Direct');
assert.strictEqual(H.entryFor(R, 100).entry, 'Direct');
assert.strictEqual(H.entryFor(R, 150).entry, 'Teardrop');
assert.strictEqual(H.entryFor(R, 240).entry, 'Parallel');
assert.strictEqual(H.entryFor(R, 300).entry, 'Direct');
const L = { inboundCourse: 360, turn: 'L' };
assert.strictEqual(H.entryFor(L, 210).entry, 'Teardrop');
assert.strictEqual(H.entryFor(L, 120).entry, 'Parallel');
assert.strictEqual(H.entryFor(L, 60).entry, 'Direct');
assert.strictEqual(H.entryFor(R, 150).offsetTrack, 150);
assert.strictEqual(H.entryFor(L, 210).offsetTrack, 210);

// 9. Rule of thumb adds 1 s per kt of outbound headwind.
{
  const r = H.computeHold({ inboundCourse: 360, turn: 'R', legMinutes: 1 }, { tas: 100, windDir: 180, windSpeed: 15 });
  close(r.rules.outboundTime, 75, 1e-6, '+15 s for 15 kt outbound headwind');
  close(r.rules.outboundHeadwind, 15, 1e-9, 'outbound headwind');
  angClose(r.rules.outboundHdg, 180, 1e-9, 'no crosswind, no outbound correction');
}

// 10. Entry paths end at the fix and have the right shape.
{
  const hold = { inboundCourse: 360, turn: 'R', legMinutes: 1 };
  const cond = { tas: 100, windDir: 270, windSpeed: 15 };
  const r = H.computeHold(hold, cond);
  for (const [hdgIn, want] of [[10, 'Direct'], [150, 'Teardrop'], [240, 'Parallel']]) {
    const e = H.entryPath(hold, cond, hdgIn, r.rules.outboundHdg);
    assert.strictEqual(e.entry, want);
    assert.ok(e.path.length > 5, `${want} path drawn`);
    if (want !== 'Direct') {
      const last = e.path[e.path.length - 1];
      close(Math.hypot(last[0], last[1]), 0, 1e-9, `${want} returns to fix`);
      // Teardrop goes out on the holding side (east), parallel on the non-holding side (west).
      const minX = Math.min(...e.path.map((p) => p[0])), maxX = Math.max(...e.path.map((p) => p[0]));
      if (want === 'Teardrop') assert.ok(maxX > 0.5, 'teardrop on holding side');
      else assert.ok(minX < -0.1, 'parallel on non-holding side');
    }
  }
}

// 11. Forecast wind interpolation between pressure levels.
{
  const w = H.windAtHeight([
    { heightM: 400, speed: 10, dir: 270 },
    { heightM: 800, speed: 20, dir: 270 },
    { heightM: 1000, speed: null, dir: 270 },
  ], 600);
  close(w.speed, 15, 1e-9, 'interpolated speed');
  angClose(w.dir, 270, 1e-9, 'interpolated dir');
  const w2 = H.windAtHeight([{ heightM: 100, speed: 10, dir: 350 }, { heightM: 300, speed: 10, dir: 10 }], 200);
  angClose(w2.dir, 0, 1e-6, 'direction interpolates across north');
  close(H.tasFromIas(100, 2000), 104, 1e-9, 'TAS rule');
}

// Print a sample for eyeballing.
const s = H.computeHold({ inboundCourse: 360, turn: 'R', legMinutes: 1 }, { tas: 120, windDir: 270, windSpeed: 20 });
console.log('Sample 360 R, 120 kt, W/V 270/20:',
  'in', s.inbound.hdg.toFixed(1), 'out', s.exact.outboundHdg.toFixed(1),
  'time', s.exact.outboundTime.toFixed(1), 'from', s.exact.timingFrom,
  '| rules out(3x)', s.rules.outboundHdg.toFixed(1), 'time', s.rules.outboundTime.toFixed(1));
const s2 = H.computeHold({ inboundCourse: 360, turn: 'R', legMinutes: 1 }, { tas: 120, windDir: 360, windSpeed: 20 });
console.log('Sample 360 R, 120 kt, W/V 360/20: out time', s2.exact.outboundTime.toFixed(1), 'from', s2.exact.timingFrom, 'abeam after', s2.exact.abeamAfter.toFixed(1));
const s3 = H.computeHold({ inboundCourse: 360, turn: 'R', legMinutes: 1 }, { tas: 120, windDir: 180, windSpeed: 20 });
console.log('Sample 360 R, 120 kt, W/V 180/20: out time', s3.exact.outboundTime.toFixed(1), 'from', s3.exact.timingFrom, 'abeam after', s3.exact.abeamAfter.toFixed(1));
console.log('All tests passed');

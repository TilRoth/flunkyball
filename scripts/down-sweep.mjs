// Sweeps many throws headless and reports how far bottles tilt on the way down versus where they
// come to rest. It picks the "clearly down" angle: past it, no bottle in the sweep ended upright.
// node scripts/down-sweep.mjs            (about 3 minutes; JSON=file.json to dump every throw)
import { writeFileSync } from 'node:fs';
import { createField, createJudge, initPhysics } from '../src/field.js';
import { DISTANCE, DOWN_DEG, DT, HAND, THROW_DEFAULTS, teamFrame, toWorld, toWorldDir } from '../src/config.js';
import { launchVelocity } from '../src/gesture.js';

await initPhysics();
const deg = (r) => (r * 180) / Math.PI, rad = (d) => (d * Math.PI) / 180;
const ANGLES = [50, 55, 60, 65, 70, 75, 80, 85];

function sweepThrow(team, shot) {
  const field = createField({ distance: DISTANCE });
  const f = teamFrame(team);
  const { vel, spinY } = launchVelocity(shot, DISTANCE + HAND.z, THROW_DEFAULTS);
  field.launch(toWorld(f, HAND), toWorldDir(f, vel), spinY);
  const judge = createJudge(field, -f.sign, THROW_DEFAULTS.tiltDeg, { downDeg: 180 }); // settle-only verdict
  let t = 0, maxTilt = 0, impactT = null, r = null;
  const crossT = {};
  while (!r) {
    field.step();
    t += DT;
    const tilt = deg(field.tilt());
    maxTilt = Math.max(maxTilt, tilt);
    if (impactT === null && tilt > 1) impactT = t;
    for (const a of ANGLES) if (crossT[a] === undefined && tilt > a) crossT[a] = t;
    r = judge.update();
  }
  field.free();
  return { team, ...shot, maxTilt, finalTilt: r.tiltDeg, outcome: r.outcome, impactT, settleT: r.flightS, crossT };
}

const shots = [];
for (const team of [0, 1]) {
  for (let speed = 4.5; speed <= 10.001; speed += 0.25) {
    for (let yawDeg = -5; yawDeg <= 5.001; yawDeg += 0.5) shots.push([team, { speed, yaw: rad(yawDeg), curve: 0 }]);
  }
  for (const curve of [1, -1]) { // wound throws aimed wide so the curve brings them back
    for (let speed = 5.5; speed <= 8.501; speed += 0.25) {
      for (let off = -6; off <= 6.001; off += 0.5) shots.push([team, { speed, yaw: rad(-curve * (32.5 + off)), curve }]);
    }
  }
}

const rows = shots.map(([team, shot]) => sweepThrow(team, shot));
if (process.env.JSON) writeFileSync(process.env.JSON, JSON.stringify(rows));

const tilted = rows.filter((r) => r.maxTilt > 1);
const upright = tilted.filter((r) => r.finalTilt <= THROW_DEFAULTS.tiltDeg);
const down = tilted.filter((r) => r.finalTilt > THROW_DEFAULTS.tiltDeg);
const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN; };
const fmt = (x) => (Number.isFinite(x) ? x.toFixed(2) : '-');

console.log(`${rows.length} throws, ${tilted.length} touched the bottle: ${down.length} ended down (> ${THROW_DEFAULTS.tiltDeg}°), ${upright.length} ended upright`);
console.log(`final tilt of the down ones: min ${fmt(Math.min(...down.map((r) => r.finalTilt)))}°, median ${fmt(q(down.map((r) => r.finalTilt), 0.5))}°`);
const worst = upright.sort((a, b) => b.maxTilt - a.maxTilt).slice(0, 5);
console.log(`highest tilt of a bottle that ended upright: ${worst.map((r) => `${fmt(r.maxTilt)}° (ended ${fmt(r.finalTilt)}°)`).join(', ')}`);
console.log('angle  upright-but-crossed  down-and-crossed  impact→cross p50/p90/max s  impact→settle p50/p90/max s');
for (const a of ANGLES) {
  const wrong = upright.filter((r) => r.crossT[a] !== undefined).length;
  const caught = down.filter((r) => r.crossT[a] !== undefined);
  const early = caught.map((r) => r.crossT[a] - r.impactT), settle = down.map((r) => r.settleT - r.impactT);
  console.log(`${String(a).padStart(4)}°  ${String(wrong).padStart(19)}  ${String(caught.length).padStart(10)}/${down.length}`
    + `  ${[0.5, 0.9, 1].map((p) => fmt(q(early, p))).join('/').padStart(26)}  ${[0.5, 0.9, 1].map((p) => fmt(q(settle, p))).join('/').padStart(27)}`);
}
console.log(`DOWN_DEG in src/config.js is ${DOWN_DEG}°`);

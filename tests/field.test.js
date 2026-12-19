import { beforeAll, describe, expect, it } from 'vitest';
import { createField, createJudge, createRunner, initPhysics } from '../src/field.js';
import { DISTANCE, DT, HAND, RUNNER, THROW_DEFAULTS, teamFrame, toWorld, toWorldDir } from '../src/config.js';
import { launchVelocity } from '../src/gesture.js';

beforeAll(() => initPhysics());

function throwUntilJudged(team, shot, opts) {
  const field = createField({ distance: DISTANCE });
  const f = teamFrame(team);
  const { vel, spinY } = launchVelocity(shot, DISTANCE + HAND.z, THROW_DEFAULTS);
  field.launch(toWorld(f, HAND), toWorldDir(f, vel), spinY);
  const judge = createJudge(field, -f.sign, THROW_DEFAULTS.tiltDeg, opts);
  let r = null;
  while (!r) { field.step(); r = judge.update(); }
  return { field, r };
}

function throwOnce(team, shot, opts) {
  const { field, r } = throwUntilJudged(team, shot, opts);
  field.free();
  return r;
}

const STRAIGHT = { speed: 6.8, yaw: 0, curve: 0 };

describe('throw physics', () => {
  it('a straight throw at 6.8 m/s hits, from either team', () => {
    expect(throwOnce(0, { speed: 6.8, yaw: 0, curve: 0 }).outcome).toBe('hit');
    expect(throwOnce(1, { speed: 6.8, yaw: 0, curve: 0 }).outcome).toBe('hit');
  });

  it('a throw 4° wide misses and is decided within 2.5 s', () => {
    const r = throwOnce(0, { speed: 6.8, yaw: (4 * Math.PI) / 180, curve: 0 });
    expect(r.outcome).toBe('miss');
    expect(r.flightS).toBeLessThan(2.5);
  });

  it('a wound ball aimed 32.5° off curves back onto the bottle, mirrored for team 1', () => {
    const a = (-32.5 * Math.PI) / 180;
    expect(throwOnce(0, { speed: 6.8, yaw: a, curve: 1 }).outcome).toBe('hit');
    expect(throwOnce(1, { speed: 6.8, yaw: a, curve: 1 }).outcome).toBe('hit');
  });
});

describe('early hit call', () => {
  it('calls a hit while the bottle is still falling, well before it settles', () => {
    const early = throwOnce(0, STRAIGHT), settled = throwOnce(0, STRAIGHT, { downDeg: 180 });
    expect(early.hit && settled.hit).toBe(true);
    expect(early.flightS).toBeLessThan(settled.flightS - 0.3);
  });

  it('a runner stands the still-moving bottle and catches the rolling ball', () => {
    const { field } = throwUntilJudged(0, STRAIGHT);
    const v = field.bottle.linvel(), w = field.bottle.angvel();
    expect(Math.hypot(v.x, v.y, v.z) + Math.hypot(w.x, w.y, w.z)).toBeGreaterThan(0.5);
    const runner = createRunner(field, { x: 0, z: -DISTANCE - 0.5 });
    let stood = false, fetched = false, standT = 0;
    for (let i = 0; i < 20 / DT && !fetched; i++) {
      const pos = runner.pos, target = stood ? field.ball.translation() : field.bottle.translation();
      const dx = target.x - pos.x, dz = target.z - pos.z, l = Math.hypot(dx, dz);
      if (l < RUNNER.reach && !stood) {
        if ((standT += DT) >= RUNNER.standS) { field.standBottle(); stood = true; }
      } else if (l < RUNNER.reach) { field.removeBall(); fetched = true; } else runner.move((dx / l) * RUNNER.speed * DT, (dz / l) * RUNNER.speed * DT);
      field.step();
    }
    expect(stood && fetched).toBe(true);
    for (let i = 0; i < 1 / DT; i++) field.step();
    expect(field.tilt()).toBeLessThan(0.05);
    field.free();
  });
});

describe('runner', () => {
  it('walks to the bottle without knocking it over, and stops at the wall', () => {
    const field = createField({ distance: DISTANCE });
    const runner = createRunner(field, { x: 0, z: -DISTANCE - 0.5 });
    for (let i = 0; i < 240; i++) { runner.move(0, 4.2 / 120); field.step(); }
    expect(field.tilt()).toBeLessThan(0.05);
    expect(runner.pos.z).toBeGreaterThan(0);
    for (let i = 0; i < 600; i++) { runner.move(4.2 / 120, 0); field.step(); }
    expect(runner.pos.x).toBeLessThan(6);
    field.free();
  });
});

describe('bottle size', () => {
  it('a 1.5x bottle stands on the ground at 1.5x the height', () => {
    const rest = (bottleScale) => {
      const field = createField({ distance: DISTANCE, bottleScale });
      field.bottle.wakeUp();
      for (let i = 0; i < 120; i++) field.step();
      const y = field.bottle.translation().y;
      field.free();
      return y;
    };
    expect(rest(1.5)).toBeCloseTo(1.5 * rest(1), 3);
  });
});

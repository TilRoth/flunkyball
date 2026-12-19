import { beforeAll, describe, expect, it } from 'vitest';
import { createField, createJudge, createRunner, initPhysics } from '../src/field.js';
import { DISTANCE, HAND, THROW_DEFAULTS, teamFrame, toWorld, toWorldDir } from '../src/config.js';
import { launchVelocity } from '../src/gesture.js';

beforeAll(() => initPhysics());

function throwOnce(team, shot) {
  const field = createField({ distance: DISTANCE });
  const f = teamFrame(team);
  const { vel, spinY } = launchVelocity(shot, DISTANCE + HAND.z, THROW_DEFAULTS);
  field.launch(toWorld(f, HAND), toWorldDir(f, vel), spinY);
  const judge = createJudge(field, -f.sign, THROW_DEFAULTS.tiltDeg);
  let r = null;
  while (!r) { field.step(); r = judge.update(); }
  field.free();
  return r;
}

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

export const DT = 1 / 120; // fixed physics step
export const G = 9.81;
export const BALL_R = 0.1, BALL_M = 0.25;
export const BOTTLE_H = 0.3, BOTTLE_R = 0.045, BOTTLE_M = 0.35;
export const MAGNUS_K = 0.004;
export const DISTANCE = 7; // throwing line to bottle, both teams
export const HAND = { x: 0, y: 1.0, z: -0.1 }; // rest hand, in the thrower's frame
export const RUNNER = { speed: 4.2, reach: 0.6, standS: 0.35 };

// Throw feel, tuned in the prototype. Training's Tune panel edits these and they persist.
export const THROW_DEFAULTS = { gain: 2, elevation: 22, dirMs: 40, curveDeg: 80, tiltDeg: 50 };
// A bottle tilted past this is down for good: the hit is called at once, while it still falls or rolls.
// From scripts/down-sweep.mjs: no bottle that tilted past 24° came back up, so 60° leaves a wide margin.
export const DOWN_DEG = 60;

// Each team throws from its own line toward the bottle at the origin. A thrower's frame has the
// line at z = 0 and the bottle at z = -DISTANCE; team 1's frame is team 0's turned half a circle.
export const teamFrame = (team, distance = DISTANCE) =>
  team === 0 ? { sign: 1, lineZ: distance } : { sign: -1, lineZ: -distance };
export const toWorld = (f, p) => ({ x: f.sign * p.x, y: p.y, z: f.lineZ + f.sign * p.z });
export const toWorldDir = (f, v) => ({ x: f.sign * v.x, y: v.y, z: f.sign * v.z });
export const toLocal = (f, p) => ({ x: f.sign * p.x, y: p.y, z: f.sign * (p.z - f.lineZ) });

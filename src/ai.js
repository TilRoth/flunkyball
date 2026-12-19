// The computer opponent: a noisy aim, a steady drink rate, and a runner that walks the shortest errand.
export const AI_LEVELS = {
  easy: { aimSigmaDeg: 2.6, speedSigma: 0.7, mashPerS: 5, runSpeed: 0.75, reactS: 0.7 },
  normal: { aimSigmaDeg: 1.5, speedSigma: 0.45, mashPerS: 7, runSpeed: 0.88, reactS: 0.45 },
  hard: { aimSigmaDeg: 0.9, speedSigma: 0.3, mashPerS: 9, runSpeed: 1, reactS: 0.25 },
};

export const AI_THROW_SPEED = 6.8; // m/s, the middle of the hit window at the default elevation

const gauss = (rng) => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());

// A throw in the AI's own frame: always straight from the centre, never wound up.
export function aiThrow(levelName, rng = Math.random) {
  const L = AI_LEVELS[levelName];
  return {
    speed: AI_THROW_SPEED + gauss(rng) * L.speedSigma,
    yaw: (gauss(rng) * L.aimSigmaDeg * Math.PI) / 180,
    curve: 0,
  };
}

// Where the runner heads next: the nearer of the open errands, then home behind its own line.
export function runnerTarget(pos, errands, homeZ) {
  const open = [errands.bottle, errands.ball].filter(Boolean);
  if (open.length) {
    open.sort((a, b) => Math.hypot(a.x - pos.x, a.z - pos.z) - Math.hypot(b.x - pos.x, b.z - pos.z));
    return open[0];
  }
  return { x: pos.x * 0.5, z: homeZ };
}

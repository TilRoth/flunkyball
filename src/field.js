// The Rapier world for one turn: ground, invisible boundary walls, the bottle, the ball, a runner.
import RAPIER from '@dimforge/rapier3d-compat';
import { BALL_M, BALL_R, BOTTLE_H, BOTTLE_M, BOTTLE_R, DOWN_DEG, DT, G, MAGNUS_K } from './config.js';

export const initPhysics = () => RAPIER.init();

// Collision groups: (membership << 16) | filter. The runner only touches the ground and walls, so it
// never shoves the bottle or ball around; it picks them up by reach instead.
const STATIC = 0x1, RUNNER = 0x2, PROPS = 0x4;
const groups = (m, f) => (m << 16) | f;
const PROP_GROUPS = groups(PROPS, STATIC | PROPS), RUNNER_GROUPS = groups(RUNNER, STATIC);

export const FIELD_HALF_WIDTH = 6;

export function createField({ distance, bottleScale = 1 }) {
  const world = new RAPIER.World({ x: 0, y: -G, z: 0 });
  world.timestep = DT;
  const fixed = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  world.createCollider(RAPIER.ColliderDesc.cuboid(40, 0.5, 40).setTranslation(0, -0.5, 0).setFriction(0.8).setRestitution(0.3), fixed);
  const W = FIELD_HALF_WIDTH, Z = distance + 3;
  for (const [hx, hz, x, z] of [[W, 0.2, 0, Z], [W, 0.2, 0, -Z], [0.2, Z, W, 0], [0.2, Z, -W, 0]]) {
    world.createCollider(RAPIER.ColliderDesc.cuboid(hx, 1.5, hz).setTranslation(x, 1.5, z).setRestitution(0.3), fixed);
  }

  const h = BOTTLE_H * bottleScale, r = BOTTLE_R * bottleScale;
  const bottle = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
    .setTranslation(0, h / 2, 0).setLinearDamping(0.3).setAngularDamping(0.8).setCcdEnabled(true));
  // Partly filled bottle: low centre of mass, so grazes wobble instead of always toppling.
  const ixx = (BOTTLE_M * (3 * r * r + h * h)) / 12, iyy = (BOTTLE_M * r * r) / 2;
  const br = 0.006 * bottleScale; // rounded edges: steadier contacts lying on its side
  world.createCollider(RAPIER.ColliderDesc.roundCylinder(h / 2 - br, r - br, br).setFriction(0.6).setRestitution(0.2)
    .setCollisionGroups(PROP_GROUPS)
    .setMassProperties(BOTTLE_M, { x: 0, y: -0.2 * h, z: 0 }, { x: ixx, y: iyy, z: ixx }, { w: 1, x: 0, y: 0, z: 0 }), bottle);
  for (let i = 0; i < 240; i++) world.step(); // settle contacts, then park the bottle asleep
  standBottle();

  let ball = null;

  function standBottle() {
    bottle.setTranslation({ x: 0, y: h / 2, z: 0 }, false);
    bottle.setRotation({ x: 0, y: 0, z: 0, w: 1 }, false);
    bottle.setLinvel({ x: 0, y: 0, z: 0 }, false);
    bottle.setAngvel({ x: 0, y: 0, z: 0 }, false);
    bottle.sleep();
  }

  return {
    world, distance, bottle, bottleH: h,
    get ball() { return ball; },
    standBottle,
    launch(pos, vel, spinY) {
      if (ball) world.removeRigidBody(ball);
      ball = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(pos.x, pos.y, pos.z).setLinvel(vel.x, vel.y, vel.z).setAngvel({ x: 0, y: spinY, z: 0 })
        .setLinearDamping(0.05).setAngularDamping(0.2).setCcdEnabled(true));
      world.createCollider(RAPIER.ColliderDesc.ball(BALL_R).setMass(BALL_M).setRestitution(0.55).setFriction(0.7)
        .setCollisionGroups(PROP_GROUPS), ball);
    },
    removeBall() {
      if (ball) world.removeRigidBody(ball);
      ball = null;
    },
    step() {
      if (ball) {
        const p = ball.translation(), v = ball.linvel(), w = ball.angvel();
        ball.resetForces(true);
        const airborne = p.y > BALL_R * 1.2;
        ball.setAngularDamping(airborne ? 0.2 : 3); // grass rolling resistance
        if (airborne) { // Magnus only in the air
          ball.addForce({ x: MAGNUS_K * (w.y * v.z - w.z * v.y), y: MAGNUS_K * (w.z * v.x - w.x * v.z), z: MAGNUS_K * (w.x * v.y - w.y * v.x) }, true);
        }
      }
      world.step();
    },
    tilt() {
      const q = bottle.rotation();
      return Math.acos(Math.min(1, Math.max(-1, 1 - 2 * (q.x * q.x + q.z * q.z))));
    },
    free() { world.free(); },
  };
}

// Decides a throw. A bottle tilted past downDeg is a hit at once, still falling, so the race starts
// without delay. Otherwise: Rapier never sleeps a lying cylinder (contacts creep it at ~3 cm/s), so
// the game owns "settled": slow for 0.4 s, then park it asleep. Hit = settled with tilt past tiltDeg.
// fwdZ is the world z direction of the throw (-1 for team 0, +1 for team 1).
export function createJudge(field, fwdZ, tiltDeg, { downDeg = DOWN_DEG } = {}) {
  let t = 0, calmT = 0, woke = false, maxTilt = 0, crossX = null;
  const { bottle } = field;
  const down = (Math.max(downDeg, tiltDeg) * Math.PI) / 180;
  return {
    update() {
      t += field.world.timestep;
      const bv = bottle.linvel(), bw = bottle.angvel();
      const lin = Math.hypot(bv.x, bv.y, bv.z), ang = Math.hypot(bw.x, bw.y, bw.z);
      calmT = lin < 0.08 && ang < 1.5 ? calmT + field.world.timestep : 0;
      if (calmT > 0.4 && !bottle.isSleeping()) bottle.sleep();
      if (lin > 0.05 || ang > 0.5) woke = true; // touched
      const tilt = field.tilt();
      maxTilt = Math.max(maxTilt, tilt);
      const ball = field.ball;
      const p = ball.translation(), v = ball.linvel();
      const past = p.z * fwdZ; // how far beyond the bottle's depth the ball is
      if (crossX === null && past >= 0) crossX = p.x;
      const ballDone = Math.hypot(v.x, v.y, v.z) < 0.15 || past > 1.5 && p.y < 0.5;
      const settled = bottle.isSleeping();
      if (tilt > down || t > 0.4 && settled && (woke || ballDone) || t > 6) {
        const hit = tilt > (tiltDeg * Math.PI) / 180;
        return { hit, outcome: hit ? 'hit' : woke && maxTilt > 0.05 ? 'wobble' : 'miss', tiltDeg: (tilt * 180) / Math.PI, flightS: t, crossX, ballX: p.x };
      }
      return null;
    },
  };
}

// Kinematic runner moved by Rapier's character controller: slides along walls, ignores props.
export function createRunner(field, start) {
  const { world } = field;
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(start.x, 0.75, start.z));
  const collider = world.createCollider(RAPIER.ColliderDesc.capsule(0.45, 0.25).setCollisionGroups(RUNNER_GROUPS), body);
  const cc = world.createCharacterController(0.02);
  return {
    get pos() { return body.translation(); },
    // Call before field.step(): moves by (dx, dz) metres this step.
    move(dx, dz) {
      cc.computeColliderMovement(collider, { x: dx, y: 0, z: dz }, undefined, RUNNER_GROUPS);
      const m = cc.computedMovement(), p = body.translation();
      body.setNextKinematicTranslation({ x: p.x + m.x, y: p.y, z: p.z + m.z });
    },
    free() { world.removeCharacterController(cc); },
  };
}

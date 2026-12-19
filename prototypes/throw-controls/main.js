// THROWAWAY prototype: grab-and-throw curve flick, tuned for feel. Not production code.
import * as THREE from 'three';
import RAPIER from 'rapier';

await RAPIER.init();

const DT = 1 / 120;
const G = 9.81;
const BALL_R = 0.1, BALL_M = 0.25;
const BOTTLE_H = 0.30, BOTTLE_R = 0.045, BOTTLE_M = 0.35;
const HAND = new THREE.Vector3(0, 1.0, -0.1);
const MAGNUS_K = 0.004;
const WIND_FULL = 0.85 * 2 * Math.PI; // one hand-drawn circle (a bit of slack) winds the ball up
const WIND_HOLD_MS = 500;            // wound-up state is lost after this long without circling

const P = {
  distance: 7, gain: 2, elevation: 22, dirMs: 40, curveDeg: 80, tiltDeg: 50, bottleScale: 1 };
const TUNE = [
  ['distance', 'Distance (m)', 4, 12, 0.5, true],
  ['gain', 'Flick gain (m/s per screen/s)', 1, 7, 0.1],
  ['elevation', 'Launch elevation (°)', 5, 45, 1],
  ['tiltDeg', 'Hit tilt threshold (°)', 20, 80, 1],
  ['bottleScale', 'Bottle scale', 0.6, 2.5, 0.1, true],
  ['curveDeg', 'Wound-up curve (° of turn by the bottle)', 0, 120, 1],
  ['dirMs', 'Release window (ms): low = twitchy, high = steady', 10, 120, 5],
];

// ---------- render ----------
const canvas = document.getElementById('c');
const overlay = document.getElementById('overlay');
const ctx = overlay.getContext('2d');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.shadowMap.enabled = true;
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8cbbe0);
scene.fog = new THREE.Fog(0x8cbbe0, 25, 60);
const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 200);
scene.add(new THREE.HemisphereLight(0xffffff, 0x3a6b2a, 1.2));
const sun = new THREE.DirectionalLight(0xffffff, 2);
sun.position.set(4, 10, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -25, near: 1, far: 40 });
scene.add(sun);

const grass = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshLambertMaterial({ color: 0x4f8f3a }));
grass.rotation.x = -Math.PI / 2; grass.receiveShadow = true; scene.add(grass);
const lineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
const ownLine = new THREE.Mesh(new THREE.BoxGeometry(6, 0.01, 0.06), lineMat); scene.add(ownLine);
const oppLine = ownLine.clone(); scene.add(oppLine);
const opponents = [];
for (let i = 0; i < 3; i++) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.9, 4, 12), new THREE.MeshLambertMaterial({ color: 0xc0392b }));
  body.position.y = 0.67; body.castShadow = true; g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 12), new THREE.MeshLambertMaterial({ color: 0xf1c27d }));
  head.position.y = 1.45; head.castShadow = true; g.add(head);
  scene.add(g); opponents.push(g);
}

const bottleProfile = [[0, 0], [1, 0], [1, 0.62], [0.95, 0.7], [0.42, 0.86], [0.36, 0.97], [0.38, 1], [0, 1]]
  .map(([r, y]) => new THREE.Vector2(r * BOTTLE_R, (y - 0.5) * BOTTLE_H));
const bottleMesh = new THREE.Mesh(new THREE.LatheGeometry(bottleProfile, 24),
  new THREE.MeshStandardMaterial({ color: 0x2f7d32, roughness: 0.2, metalness: 0.1 }));
bottleMesh.castShadow = true; scene.add(bottleMesh);
const label = new THREE.Mesh(new THREE.CylinderGeometry(BOTTLE_R * 1.01, BOTTLE_R * 1.01, BOTTLE_H * 0.25, 24, 1, true),
  new THREE.MeshLambertMaterial({ color: 0xf5e6b8 }));
label.position.y = -BOTTLE_H * 0.1; bottleMesh.add(label);
const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 24, 16), new THREE.MeshStandardMaterial({ color: 0xe3f03a, roughness: 0.7 }));
ballMesh.castShadow = true; scene.add(ballMesh);

function layoutScene() {
  const L = P.distance;
  ownLine.position.set(0, 0.005, 0);
  oppLine.position.set(0, 0.005, -2 * L);
  opponents.forEach((o, i) => o.position.set((i - 1) * 1.4, 0, -2 * L - 0.3));
  camera.position.set(0, 1.75, 1.3);
  camera.lookAt(0, 0.35, -L);
  bottleMesh.scale.setScalar(P.bottleScale);
}

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
  overlay.width = w * devicePixelRatio; overlay.height = h * devicePixelRatio;
  overlay.style.width = w + 'px'; overlay.style.height = h + 'px';
  ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

// ---------- physics ----------
let world, bottleBody, ballBody;
let phase = 'aim'; // aim | flight | resolved
let crossX = null, tFlight = 0, calmT = 0, maxTilt = 0, bottleWoke = false, stepCount = 0, lastThrow = null, resetTimer = 0;
const results = [];

function buildWorld() {
  if (world) world.free();
  world = new RAPIER.World({ x: 0, y: -G, z: 0 });
  world.timestep = DT;
  const ground = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  world.createCollider(RAPIER.ColliderDesc.cuboid(40, 0.5, 40).setTranslation(0, -0.5, 0).setFriction(0.8).setRestitution(0.3), ground);
  const s = P.bottleScale, h = BOTTLE_H * s, r = BOTTLE_R * s;
  bottleBody = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
    .setTranslation(0, h / 2, -P.distance).setLinearDamping(0.3).setAngularDamping(0.8)
    .setCanSleep(true).setSleeping(true).setCcdEnabled(true));
  // Partly filled bottle: centre of mass sits low, so grazes wobble instead of always toppling.
  const ixx = BOTTLE_M * (3 * r * r + h * h) / 12, iyy = BOTTLE_M * r * r / 2;
  const br = 0.006 * s; // rounded edges: steadier contacts when the bottle lies on its side
  world.createCollider(RAPIER.ColliderDesc.roundCylinder(h / 2 - br, r - br, br).setFriction(0.6).setRestitution(0.2)
    .setMassProperties(BOTTLE_M, { x: 0, y: -0.2 * h, z: 0 }, { x: ixx, y: iyy, z: ixx }, { w: 1, x: 0, y: 0, z: 0 }), bottleBody);
  for (let i = 0; i < 240; i++) world.step(); // settle contacts before play, then park the bottle asleep
  bottleBody.sleep();
  ballBody = null;
  phase = 'aim'; tFlight = 0; maxTilt = 0; bottleWoke = false;
}

const tiltOf = (q) => Math.acos(Math.min(1, Math.max(-1, 1 - 2 * (q.x * q.x + q.z * q.z))));

function launch(from, vel, spinY, meta) {
  ballBody = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
    .setTranslation(from.x, from.y, from.z).setLinvel(vel.x, vel.y, vel.z).setAngvel({ x: 0, y: spinY, z: 0 })
    .setLinearDamping(0.05).setAngularDamping(0.2).setCcdEnabled(true));
  world.createCollider(RAPIER.ColliderDesc.ball(BALL_R).setMass(BALL_M).setRestitution(0.55).setFriction(0.7), ballBody);
  phase = 'flight'; tFlight = 0; calmT = 0; crossX = null;
  lastThrow = { speed: vel.length(), yawDeg: THREE.MathUtils.radToDeg(Math.atan2(vel.x, -vel.z)), spinY, ...meta };
}

function step() {
  stepCount++;
  if (phase === 'flight' && ballBody) {
    const p = ballBody.translation(), v = ballBody.linvel(), w = ballBody.angvel();
    ballBody.resetForces(true);
    const airborne = p.y > BALL_R * 1.2;
    ballBody.setAngularDamping(airborne ? 0.2 : 3); // grass rolling resistance
    if (airborne) { // Magnus only while airborne
      ballBody.addForce({ x: MAGNUS_K * (w.y * v.z - w.z * v.y), y: MAGNUS_K * (w.z * v.x - w.x * v.z), z: MAGNUS_K * (w.x * v.y - w.y * v.x) }, true);
    }
  }
  world.step();
  if (phase !== 'flight') return;
  tFlight += DT;
  const tilt = tiltOf(bottleBody.rotation());
  // Rapier never sleeps a lying cylinder (contacts creep it at ~3 cm/s), so the game owns "settled":
  // slow for 0.4 s, then park it asleep. Hit = settled with tilt past the threshold.
  const bv = bottleBody.linvel(), bw = bottleBody.angvel();
  const calm = Math.hypot(bv.x, bv.y, bv.z) < 0.08 && Math.hypot(bw.x, bw.y, bw.z) < 1.5;
  calmT = calm ? calmT + DT : 0;
  if (calmT > 0.4 && !bottleBody.isSleeping()) bottleBody.sleep();
  maxTilt = Math.max(maxTilt, tilt);
  if (!bottleBody.isSleeping()) bottleWoke = true;
  const p = ballBody.translation(), v = ballBody.linvel();
  if (crossX === null && p.z <= -P.distance) crossX = p.x;
  const ballDone = Math.hypot(v.x, v.y, v.z) < 0.15 || Math.abs(p.x) > 15 || p.z < -P.distance - 12 || p.z > 4;
  if (tFlight > 0.4 && bottleBody.isSleeping() && (bottleWoke || ballDone) || tFlight > 6) resolve(tilt);
}

function resolve(tilt) {
  phase = 'resolved';
  const hit = tilt > THREE.MathUtils.degToRad(P.tiltDeg);
  const outcome = hit ? 'hit' : bottleWoke && maxTilt > 0.05 ? 'wobble' : 'miss';
  const r = { ...lastThrow, crossX: crossX === null ? null : +crossX.toFixed(2), outcome, slept: bottleBody.isSleeping(), tiltDeg: +THREE.MathUtils.radToDeg(tilt).toFixed(1), flightS: +tFlight.toFixed(2) };
  results.push(r);
  toast(outcome === 'hit' ? 'TREFFER!' : outcome === 'wobble' ? 'Wackelt…' : 'Daneben', outcome === 'hit' ? '#ffd400' : '#fff');
  resetTimer = 1.6;
  renderStats();
}

// ---------- input: press anywhere to grab the ball, it follows the finger, let go to throw ----------
let samples = [], held = false, grabT = 0;
// Wind-up: signed turning of the finger's heading while held, in radians (+ = clockwise on screen).
// Smooth turning in one direction is circling; reversals and jitter cancel out or are skipped.
let wind = 0, wLastCircleT = -1e9, wLastDir = null, wAnchor = null, windHist = [];
const handTarget = HAND.clone(), grabFrom = new THREE.Vector3();
const H = () => innerHeight;
const raycaster = new THREE.Raycaster();
const handPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -HAND.z); // vertical plane through the rest hand
const ndc = new THREE.Vector2();

function screenRay(x, y) {
  ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  return raycaster.ray;
}
function toScreen(v) {
  const p = v.clone().project(camera);
  return { x: (p.x + 1) / 2 * innerWidth, y: (1 - p.y) / 2 * innerHeight };
}
// Finger -> hand position on a plane in front of the camera, kept within arm's reach.
function moveHand(x, y) {
  screenRay(x, y).intersectPlane(handPlane, handTarget);
  handTarget.x = THREE.MathUtils.clamp(handTarget.x, -0.8, 0.8);
  handTarget.y = THREE.MathUtils.clamp(handTarget.y, 0.3, 2.1);
}

canvas.addEventListener('pointerdown', (e) => {
  if (phase !== 'aim') return;
  canvas.setPointerCapture(e.pointerId);
  held = true; grabT = 0;
  grabFrom.copy(ballMesh.position);
  moveHand(e.clientX, e.clientY);
  samples = []; wind = 0; wLastCircleT = -1e9; wLastDir = null; wAnchor = null; windHist = [];
  addSample(e.clientX, e.clientY, e.timeStamp);
});
canvas.addEventListener('pointermove', (e) => {
  if (!held) return;
  const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
  for (const c of (evs.length ? evs : [e])) addSample(c.clientX, c.clientY, c.timeStamp);
  moveHand(e.clientX, e.clientY);
});
canvas.addEventListener('pointerup', () => held && release());
canvas.addEventListener('pointercancel', () => { held = false; samples = []; });

// Circling progress is dropped once the finger has gone WIND_HOLD_MS without circling.
function windDecayed(t, w, lastCircle) {
  return t - lastCircle > WIND_HOLD_MS ? 0 : w;
}
function addSample(x, y, t) {
  samples.push({ x, y, t });
  if (!wAnchor) { wAnchor = { x, y }; return; }
  if (Math.hypot(x - wAnchor.x, y - wAnchor.y) < 6) return; // heading from 6 px steps, not jitter
  const dir = Math.atan2(y - wAnchor.y, x - wAnchor.x);
  wAnchor = { x, y };
  wind = windDecayed(t, wind, wLastCircleT);
  if (wLastDir !== null) {
    const d = Math.atan2(Math.sin(dir - wLastDir), Math.cos(dir - wLastDir));
    if (Math.abs(d) < 1.2) { // smooth turning only; a sharp reversal is not circling
      wind += d;
      if (Math.abs(d) > 0.03 && Math.sign(d) === Math.sign(wind)) wLastCircleT = t;
    }
  }
  wLastDir = dir;
  wind = THREE.MathUtils.clamp(wind, -WIND_FULL, WIND_FULL);
  windHist.push({ t, w: wind, lc: wLastCircleT });
}
// Circling progress at time t, from the history: -1..1 of one circle (+ = clockwise). +-1 = wound up.
function windAt(t) {
  let e = { w: 0, lc: -1e9 };
  for (const h of windHist) { if (h.t > t) break; e = h; }
  return windDecayed(t, e.w, e.lc) / WIND_FULL;
}

function dirFrom(speed, yaw) {
  const el = THREE.MathUtils.degToRad(P.elevation);
  return new THREE.Vector3(Math.sin(yaw) * Math.cos(el), Math.sin(el), -Math.cos(yaw) * Math.cos(el)).multiplyScalar(speed);
}

// Finger velocity over the last `ms` of the gesture, in screen-heights per second.
// Speed uses 80 ms (steady); direction uses 40 ms so it is the way the finger moved as it let go.
function releaseVelocity(ms = 80) {
  const last = samples[samples.length - 1];
  let i = samples.length - 1;
  while (i > 0 && last.t - samples[i - 1].t <= ms) i--;
  if (i === samples.length - 1 && i > 0) i--;
  const a = samples[i], dt = Math.max(1, last.t - a.t) / 1000;
  return { vx: (last.x - a.x) / H() / dt, vy: (last.y - a.y) / H() / dt };
}

// The throw is only the final upward stroke: walk back from the newest sample while the finger was
// still moving up (>= 0.3 screen/s, judged over 20 ms) and at most 400 ms back. Circles, pauses and
// aiming wiggles before that are just holding the ball and don't count.
function throwStroke() {
  const n = samples.length, end = samples[n - 1].t;
  let i = n - 1;
  while (i > 0) {
    let j = i - 1;
    while (j > 0 && samples[i].t - samples[j].t < 20) j--;
    const dt = Math.max(1, samples[i].t - samples[j].t) / 1000;
    const up = (samples[j].y - samples[i].y) / H() / dt;
    if (up < 0.3 || end - samples[j].t > 400) break;
    i = j;
  }
  return samples.slice(i);
}

function release() {
  held = false;
  if (samples.length < 2) return;
  const { vx, vy } = releaseVelocity();
  if (-vy < 0.5) return toast('Zu schwach', '#fff', 700);
  const swipe = Math.hypot(vx, vy), speed = Math.min(22, swipe * P.gain);
  const from = ballMesh.position.clone();
  const d = releaseVelocity(P.dirMs), dl = Math.hypot(d.vx, d.vy) || 1;
  if (d.vy / dl > -0.3) return toast('Nach vorne!', '#fff', 700); // mostly sideways
  // Leave the hand at the swipe's angle off vertical, the way the finger moved at release.
  // Curve only if the ball was wound up when the throw stroke began: the heading then turns by
  // curveDeg over the run to the bottle, clockwise wind-up curving right. Magnus spin does it.
  const yaw = Math.atan2(d.vx, -d.vy);
  const D = (from.z + P.distance) / Math.cos(yaw); // run to the bottle's depth along this heading
  const w = windAt(throwStroke()[0].t), wound = Math.abs(w) >= 1;
  const turn = wound ? Math.sign(w) * THREE.MathUtils.degToRad(P.curveDeg) : 0;
  const vel = dirFrom(speed, yaw);
  const vh = Math.hypot(vel.x, vel.z);
  const lateralAcc = turn * vh * vh / D; // heading rate turn/T with T = D/vh
  const spinY = -lateralAcc * BALL_M / (MAGNUS_K * vh); // +spin pushes the ball left
  launch(from, vel, spinY, { swipe: +swipe.toFixed(2), wound, turnDeg: +THREE.MathUtils.radToDeg(turn).toFixed(1), fromX: +from.x.toFixed(2) });
}

// ---------- HUD ----------
const toastEl = document.getElementById('toast');
let toastT;
function toast(text, color = '#fff', ms = 1300) {
  toastEl.textContent = text; toastEl.style.color = color; toastEl.style.opacity = 1;
  clearTimeout(toastT); toastT = setTimeout(() => (toastEl.style.opacity = 0), ms);
}
function renderStats() {
  const h = results.filter((r) => r.outcome === 'hit').length;
  const rows = [`hits ${h}/${results.length} ${results.length ? Math.round(100 * h / results.length) + '%' : ''}`];
  const l = results[results.length - 1];
  if (l) rows.push('', `last: ${l.speed.toFixed(1)} m/s  yaw ${l.yawDeg.toFixed(1)}°  spin ${l.spinY.toFixed(1)}`,
    `      ${l.outcome}  tilt ${l.tiltDeg}°  ${l.flightS}s`);
  document.getElementById('stats').textContent = rows.join('\n');
}
document.getElementById('resetBtn').addEventListener('click', () => buildWorld());
const tuneEl = document.getElementById('tune');
document.getElementById('tuneBtn').addEventListener('click', () => (tuneEl.hidden = !tuneEl.hidden));
for (const [k, name, min, max, st, rebuild] of TUNE) {
  const l = document.createElement('label');
  l.innerHTML = `<span>${name}</span><input type=range min=${min} max=${max} step=${st} value=${P[k]}><b>${P[k]}</b>`;
  l.querySelector('input').addEventListener('input', (e) => {
    P[k] = +e.target.value; l.querySelector('b').textContent = P[k];
    if (rebuild) { layoutScene(); buildWorld(); }
  });
  tuneEl.appendChild(l);
}
addEventListener('keydown', (e) => {
  if (e.key === 'r' || e.key === 'R') buildWorld();
  if (e.key === 't' || e.key === 'T') tuneEl.hidden = !tuneEl.hidden;
});

// Faint trail of the stroke that would count as the throw if you let go now.
function drawOverlay() {
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  if (!held || samples.length < 2) return;
  ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.strokeStyle = '#ffffff66';
  ctx.beginPath();
  throwStroke().forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.stroke();
  // Wind-up ring: a thin arc tracks circling progress; once wound up it closes into a thick red ring.
  const w = windAt(performance.now());
  if (!w) return;
  const wound = Math.abs(w) >= 1, bs = toScreen(ballMesh.position);
  const edge = toScreen(ballMesh.position.clone().addScaledVector(camera.up, BALL_R));
  const r = Math.hypot(edge.x - bs.x, edge.y - bs.y) + 10;
  ctx.lineWidth = wound ? 8 : 4; ctx.strokeStyle = wound ? '#ff3b1f' : '#ffd400aa';
  ctx.beginPath(); ctx.arc(bs.x, bs.y, r, -Math.PI / 2, -Math.PI / 2 + w * 2 * Math.PI, w < 0); ctx.stroke();
}

// ---------- fixed-timestep loop ----------
let acc = 0, lastT = performance.now();
const tmpQ = new THREE.Quaternion();
function frame(now) {
  const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
  acc += dt;
  while (acc >= DT) { step(); acc -= DT; }
  if (phase === 'resolved' && (resetTimer -= dt) <= 0) buildWorld();
  const bp = bottleBody.translation(), bq = bottleBody.rotation();
  bottleMesh.position.set(bp.x, bp.y, bp.z); bottleMesh.quaternion.copy(tmpQ.set(bq.x, bq.y, bq.z, bq.w));
  if (ballBody) {
    const p = ballBody.translation(), q = ballBody.rotation();
    ballMesh.position.set(p.x, p.y, p.z); ballMesh.quaternion.set(q.x, q.y, q.z, q.w);
  } else if (held) { // ease into the hand over 80 ms, then follow exactly
    grabT += dt;
    const a = Math.min(1, grabT / 0.08);
    ballMesh.position.lerpVectors(grabFrom, handTarget, a * a * (3 - 2 * a));
  } else ballMesh.position.lerp(HAND, 1 - Math.exp(-dt * 12));
  renderer.render(scene, camera);
  drawOverlay();
  requestAnimationFrame(frame);
}

layoutScene(); resize(); buildWorld(); renderStats();
requestAnimationFrame(frame);

// Test hook for the headless sweep.
window.proto = {
  P, results, reset: buildWorld,
  get phase() { return phase; }, get steps() { return stepCount; },
  get ball() { return ballMesh.position.toArray(); },
  get bottleScreen() { return toScreen(new THREE.Vector3(0, 0, -P.distance)); },
  // Timed gesture [[x, y, ms], ...] with the ball following it; headless CDP input is too slow to time a flick.
  fling(points) {
    if (phase !== 'aim') return;
    held = true; samples = []; wind = 0; wLastCircleT = -1e9; wLastDir = null; wAnchor = null; windHist = [];
    for (const [x, y, t] of points) { addSample(x, y, t); moveHand(x, y); }
    ballMesh.position.copy(handTarget);
    release();
  },
};

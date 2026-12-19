// Grab-and-throw for a human: press to take the ball, it follows the finger, let go to throw.
// Shared by matches and training. Hands a finished launch to onThrow; never touches physics.
import { DISTANCE, HAND, teamFrame, toWorld, toWorldDir } from './config.js';
import { Gesture, launchVelocity } from './gesture.js';

const REJECT = { weak: 'Too weak', sideways: 'Throw forward!' };

export function createThrower(view, P, { onThrow, onReject }) {
  const canvas = view.renderer.domElement;
  let team = null; // armed for this team, or null
  let gesture = null, grabT = 0, hand = { ...HAND };
  const grabFrom = view.ball.position.clone();

  const restPos = () => toWorld(teamFrame(team, DISTANCE), HAND);

  canvas.addEventListener('pointerdown', (e) => {
    if (team === null) return;
    canvas.setPointerCapture(e.pointerId);
    gesture = new Gesture(innerHeight);
    grabT = 0;
    grabFrom.copy(view.ball.position);
    hand = view.handAt(team, e.clientX, e.clientY);
    gesture.add(e.clientX, e.clientY, e.timeStamp);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!gesture) return;
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    for (const c of evs.length ? evs : [e]) gesture.add(c.clientX, c.clientY, c.timeStamp);
    hand = view.handAt(team, e.clientX, e.clientY);
  });
  canvas.addEventListener('pointerup', () => gesture && release());
  canvas.addEventListener('pointercancel', () => { gesture = null; });

  function release() {
    const g = gesture;
    gesture = null;
    const r = g.release(P);
    if (!r.ok) { if (r.reason !== 'none') onReject(REJECT[r.reason]); return; }
    const f = teamFrame(team, DISTANCE);
    const from = { ...hand };
    const { vel, spinY } = launchVelocity(r, from.z + DISTANCE, P);
    const t = team;
    team = null;
    onThrow({ team: t, from: toWorld(f, from), vel: toWorldDir(f, vel), spinY, shot: r });
  }

  function drawOverlay() {
    const { ctx } = view;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    if (!gesture || gesture.samples.length < 2) return;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#ffffff66';
    ctx.beginPath();
    gesture.stroke().forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.stroke();
    // Wind-up ring: a thin arc tracks circling; once wound up it closes into a thick red ring.
    const w = gesture.windAt(performance.now());
    if (!w) return;
    const wound = Math.abs(w) >= 1, c = view.toScreen(view.ball.position), r = view.ballScreenRadius() + 10;
    ctx.lineWidth = wound ? 8 : 4;
    ctx.strokeStyle = wound ? '#ff3b1f' : '#ffd400aa';
    ctx.beginPath();
    ctx.arc(c.x, c.y, r, -Math.PI / 2, -Math.PI / 2 + w * 2 * Math.PI, w < 0);
    ctx.stroke();
  }

  return {
    get armed() { return team !== null; },
    arm(t) {
      team = t;
      gesture = null;
      hand = { ...HAND };
      view.ball.position.copy(restPos());
      view.ball.visible = true;
    },
    disarm() { team = null; gesture = null; view.ctx.clearRect(0, 0, innerWidth, innerHeight); },
    // Per render frame while armed: ease into the hand over 80 ms, then follow exactly.
    frame(dt) {
      if (team === null) return drawOverlay();
      const target = toWorld(teamFrame(team, DISTANCE), hand);
      if (gesture) {
        grabT += dt;
        const a = Math.min(1, grabT / 0.08), k = a * a * (3 - 2 * a);
        view.ball.position.set(grabFrom.x + (target.x - grabFrom.x) * k, grabFrom.y + (target.y - grabFrom.y) * k, grabFrom.z + (target.z - grabFrom.z) * k);
      } else {
        const rest = restPos();
        view.ball.position.lerp({ x: rest.x, y: rest.y, z: rest.z }, 1 - Math.exp(-dt * 12));
      }
      drawOverlay();
    },
    // Test hook: a timed gesture [[x, y, ms], ...]; headless input is too slow to time a flick.
    fling(points) {
      if (team === null) return false;
      gesture = new Gesture(innerHeight);
      for (const [x, y, t] of points) { gesture.add(x, y, t); hand = view.handAt(team, x, y); }
      release();
      return true;
    },
  };
}

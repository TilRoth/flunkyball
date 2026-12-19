// Training: endless throws at one bottle, with hit stats and the throw-feel sliders.
import { DISTANCE, THROW_DEFAULTS } from './config.js';
import { createField, createJudge } from './field.js';

const TUNE = [
  ['gain', 'Flick gain (m/s per screen/s)', 1, 7, 0.1],
  ['elevation', 'Launch elevation (°)', 5, 45, 1],
  ['curveDeg', 'Wound-up curve (° of turn by the bottle)', 0, 120, 1],
  ['dirMs', 'Release window (ms): low = twitchy, high = steady', 10, 120, 5],
  ['tiltDeg', 'Hit tilt threshold (°)', 20, 80, 1],
];
const $ = (id) => document.getElementById(id);

export function createTraining({ view, thrower, hud, P, saveP }, settings, onQuit) {
  let field = null, judge = null, last = null, resetIn = null;
  const results = [];

  view.setField(DISTANCE, settings.bottleSize);
  view.setPeople([0, 3]);
  $('training').hidden = false;
  buildTune();
  reset();
  renderStats();

  function reset() {
    field?.free();
    field = createField({ distance: DISTANCE, bottleScale: settings.bottleSize });
    judge = null;
    resetIn = null;
    view.throwCam(0);
    thrower.arm(0);
  }

  function buildTune() {
    const el = $('tune');
    el.innerHTML = '';
    for (const [k, name, min, max, step] of TUNE) {
      const l = document.createElement('label');
      l.innerHTML = `<span>${name}</span><b>${P[k]}</b><input type=range min=${min} max=${max} step=${step} value=${P[k]}>`;
      l.querySelector('input').addEventListener('input', (e) => {
        P[k] = +e.target.value;
        l.querySelector('b').textContent = P[k];
        saveP();
      });
      el.appendChild(l);
    }
    const def = document.createElement('button');
    def.className = 'secondary';
    def.textContent = 'Reset to defaults';
    def.onclick = () => { Object.assign(P, THROW_DEFAULTS); saveP(); buildTune(); };
    el.appendChild(def);
  }

  function renderStats() {
    const hits = results.filter((r) => r.outcome === 'hit').length;
    let streak = 0;
    for (let i = results.length - 1; i >= 0 && results[i].outcome === 'hit'; i--) streak++;
    const rows = [`hits ${hits}/${results.length}${results.length ? `  ${Math.round((100 * hits) / results.length)}%` : ''}  streak ${streak}`];
    const r = results[results.length - 1];
    if (r) rows.push(`last ${r.speed.toFixed(1)} m/s  ${r.yawDeg >= 0 ? '+' : ''}${r.yawDeg.toFixed(1)}°${r.curve ? `  curve ${r.curve > 0 ? 'right' : 'left'}` : ''}`,
      `     ${r.outcome}  tilt ${r.tiltDeg.toFixed(0)}°`);
    $('stats').textContent = rows.join('\n');
  }

  const onKey = (e) => {
    if (e.key === 'r' || e.key === 'R') reset();
    if (e.key === 't' || e.key === 'T') $('tune').hidden = !$('tune').hidden;
  };
  const onTune = () => ($('tune').hidden = !$('tune').hidden);
  // Touching the field while the ball is out (in flight, or waiting for the next throw)
  // gives the ball back at once. A throw cut short before it was judged is not counted.
  // Capture phase, so it runs before the thrower's own pointerdown and this touch already grabs the ball.
  const canvas = view.renderer.domElement;
  const onTouch = () => { if (!thrower.armed) reset(); };
  canvas.addEventListener('pointerdown', onTouch, { capture: true });
  addEventListener('keydown', onKey);
  $('tuneBtn').addEventListener('click', onTune);
  $('trainQuit').onclick = onQuit;

  return {
    onThrow({ from, vel, spinY, shot }) {
      field.launch(from, vel, spinY);
      judge = createJudge(field, -1, P.tiltDeg);
      last = { speed: Math.hypot(vel.x, vel.y, vel.z), yawDeg: (shot.yaw * 180) / Math.PI, curve: shot.curve };
    },
    onSip() {},
    step() {
      field.step();
      if (!judge) return;
      const r = judge.update();
      if (!r) return;
      judge = null;
      results.push({ ...last, ...r });
      hud.toast(r.outcome === 'hit' ? 'HIT!' : r.outcome === 'wobble' ? 'Wobble…' : 'Miss', r.outcome === 'hit' ? '#ffd400' : '#fff');
      renderStats();
      resetIn = 1.4;
    },
    frame(dt) {
      if (resetIn !== null && (resetIn -= dt) <= 0) reset();
      view.syncBody(view.bottle, field.bottle);
      if (field.ball) view.syncBody(view.ball, field.ball);
      thrower.frame(dt);
    },
    get results() { return results; },
    dispose() {
      removeEventListener('keydown', onKey);
      canvas.removeEventListener('pointerdown', onTouch, { capture: true });
      $('tuneBtn').removeEventListener('click', onTune);
      $('training').hidden = true;
      $('tune').hidden = true;
      thrower.disarm();
      field?.free();
      field = null;
    },
  };
}

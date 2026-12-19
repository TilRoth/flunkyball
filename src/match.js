// One match: drives the rules reducer from physics, input and the AI, and shows the result.
import { DISTANCE, DT, HAND, RUNNER, teamFrame, toWorld, toWorldDir } from './config.js';
import { createField, createJudge, createRunner } from './field.js';
import { newMatch, reduce } from './rules.js';
import { AI_LEVELS, aiThrow, runnerTarget } from './ai.js';
import { launchVelocity } from './gesture.js';
import { TEAM_NAMES } from './hud.js';
import { TEAM_CSS } from './view.js';

export function createMatch({ view, thrower, hud, P }, settings, controls, onOver) {
  const human = controls.map((c) => c === 'human');
  const ai = AI_LEVELS[settings.aiLevel];
  let state = newMatch(settings, controls);
  let field = null, judge = null;
  let race = null; // { runner, figure, errands, standT, reactT, homeZ, side, screen }
  let wait = 0; // seconds left on a missed/stopp pause
  let aiThrowIn = null, aiMash = 0;
  let overTimer = null; // the over screen waits a moment after the last sip or throw

  view.setField(DISTANCE, settings.bottleSize);
  view.setPeople([settings.teamSize, settings.teamSize]);
  hud.show(true);
  setupTurn();
  hud.update(state);

  function dispatch(action) {
    const prev = state;
    state = reduce(state, action);
    for (const e of state.events) announce(e);
    if (state.phase !== prev.phase) enter(state.phase);
    if (state !== prev) hud.update(state);
  }

  function announce(e) {
    const c = TEAM_CSS[e.team];
    if (e.type === 'hit') hud.toast('HIT!', '#ffd400');
    if (e.type === 'miss') hud.toast('Miss', '#fff');
    if (e.type === 'stopp') hud.toast('STOPP!', c);
    if (e.type === 'finished') hud.banner(`${TEAM_NAMES[e.team]} player ${e.player + 1} is empty!`, c);
    if (e.type === 'rueckwurf') hud.banner('Rückwurf!', c, 2200);
  }

  function enter(phase) {
    if (phase === 'aim') setupTurn();
    if (phase === 'race') startRace();
    if (phase === 'missed' || phase === 'stopp') { wait = 1.5; hud.controls(null, null); }
    if (phase === 'over') {
      hud.controls(null, null);
      const w = state.winner;
      overTimer = setTimeout(() => (w === null ? onOver('Draw!', '#fff') : onOver(`${TEAM_NAMES[w]} wins!`, TEAM_CSS[w])), 1200);
    }
  }

  function setupTurn() {
    field?.free();
    field = createField({ distance: DISTANCE, bottleScale: settings.bottleSize });
    judge = null;
    race = null;
    view.ballRing.visible = false;
    view.lineUp();
    const { team: T, player } = state.turn;
    const me = view.people[T][player];
    hud.controls(null, null);
    if (human[T]) {
      me.visible = false; // the camera is this player's eyes
      view.throwCam(T);
      thrower.arm(T);
      if (human[1 - T] && !state.turn.final) hud.banner(`${TEAM_NAMES[T]}'s turn`, TEAM_CSS[T]);
    } else {
      const f = teamFrame(T, DISTANCE);
      const spot = toWorld(f, { x: 0, y: 0, z: 0.3 });
      me.position.set(spot.x, 0, spot.z);
      view.watchCam(1 - T);
      view.ball.visible = true;
      view.ball.position.copy(toWorld(f, HAND));
      aiThrowIn = 1.1 + Math.random() * 0.6;
    }
  }

  // Thrower and AI both end here, with a launch in world coordinates.
  function onThrow({ team, from, vel, spinY }) {
    if (state.phase !== 'aim' || team !== state.turn.team) return;
    field.launch(from, vel, spinY);
    judge = createJudge(field, -teamFrame(team, DISTANCE).sign, P.tiltDeg);
    dispatch({ type: 'throw' });
  }

  function aiThrows() {
    const T = state.turn.team, f = teamFrame(T, DISTANCE);
    const shot = aiThrow(settings.aiLevel);
    const { vel, spinY } = launchVelocity(shot, DISTANCE + HAND.z, P);
    onThrow({ team: T, from: toWorld(f, HAND), vel: toWorldDir(f, vel), spinY });
  }

  function startRace() {
    const T = state.turn.team, D = 1 - T;
    const figure = view.people[D][state.teams[D].next];
    const bottom = human[T] ? T : D; // whoever holds the phone: the drinker, or a lone human runner
    race = {
      figure,
      runner: createRunner(field, { x: figure.position.x, z: figure.position.z }),
      errands: { bottle: true, ball: true },
      standT: 0,
      reactT: human[D] ? 0 : ai.reactS,
      homeZ: teamFrame(D, DISTANCE).lineZ,
      side: teamFrame(D, DISTANCE).sign,
      screen: teamFrame(bottom, DISTANCE).sign, // screen right and down are world +x and +z times this
    };
    view.lineUp();
    view.raceCam(bottom);
    view.ballRing.visible = true;
    hud.controls(human[T] ? T : null, human[D] ? D : null, bottom);
    hud.banner(`${TEAM_NAMES[T]} drinks · ${TEAM_NAMES[D]} runs`, '#fff', 1600);
  }

  function raceStep() {
    const T = state.turn.team, D = 1 - T;
    const { runner, errands } = race;
    const pos = runner.pos;
    const bottlePos = field.bottle.translation(), ballPos = field.ball?.translation();
    const near = (p) => Math.hypot(p.x - pos.x, p.z - pos.z) < RUNNER.reach;

    let dir = { x: 0, z: 0 };
    if (errands.bottle && near(bottlePos)) {
      race.standT += DT; // stands still while setting the bottle back up
      if (race.standT >= RUNNER.standS) { field.standBottle(); errands.bottle = false; }
    } else if (human[D]) {
      const s = hud.stick();
      dir = { x: s.x * race.screen, z: s.y * race.screen };
    } else if ((race.reactT -= DT) <= 0) {
      const target = runnerTarget(pos, { bottle: errands.bottle && bottlePos, ball: errands.ball && ballPos }, race.homeZ + race.side * 0.8);
      const dx = target.x - pos.x, dz = target.z - pos.z, l = Math.hypot(dx, dz) || 1;
      dir = { x: (dx / l) * ai.runSpeed, z: (dz / l) * ai.runSpeed };
    }
    runner.move(dir.x * RUNNER.speed * DT, dir.z * RUNNER.speed * DT);
    if (errands.ball && ballPos && near(ballPos)) { field.removeBall(); errands.ball = false; }
    if (!errands.bottle && !errands.ball && (pos.z - race.homeZ) * race.side > 0) dispatch({ type: 'stopp' });

    if (!human[T]) {
      aiMash += ai.mashPerS * DT;
      while (aiMash >= 1 && state.phase === 'race') { aiMash -= 1; dispatch({ type: 'sip', team: T }); }
    }
  }

  return {
    onThrow,
    onSip() {
      const T = state.turn.team;
      if (human[T]) dispatch({ type: 'sip', team: T });
    },
    step() {
      if (state.phase === 'race' && race) raceStep();
      field.step();
      if (state.phase === 'flight' && judge) {
        const r = judge.update();
        if (r) dispatch({ type: 'resolved', hit: r.hit });
      }
    },
    frame(dt) {
      if ((state.phase === 'missed' || state.phase === 'stopp') && (wait -= dt) <= 0) dispatch({ type: 'next' });
      if (state.phase === 'aim' && aiThrowIn !== null && !human[state.turn.team] && (aiThrowIn -= dt) <= 0) { aiThrowIn = null; aiThrows(); }
      view.syncBody(view.bottle, field.bottle);
      if (field.ball) view.syncBody(view.ball, field.ball);
      if (race) {
        const p = race.runner.pos;
        race.figure.position.set(p.x, 0, p.z);
        const s = hud.stick();
        if (Math.hypot(s.x, s.y) > 0.1 && human[1 - state.turn.team]) race.figure.rotation.y = Math.atan2(-s.x * race.screen, -s.y * race.screen);
        if (!race.errands.ball) view.ball.position.set(p.x + 0.3, 1.0, p.z);
      }
      thrower.frame(dt);
    },
    get state() { return state; },
    get tiltDeg() { return field ? (field.tilt() * 180) / Math.PI : 0; }, // test hook
    // Test hook: where the race stands, so a headless test can steer a human runner.
    get race() {
      if (!race) return null;
      const pos = race.runner.pos, b = field.bottle.translation(), ball = field.ball?.translation();
      return { pos: { x: pos.x, z: pos.z }, errands: { ...race.errands }, bottle: { x: b.x, z: b.z }, ball: ball && { x: ball.x, z: ball.z }, homeZ: race.homeZ, side: race.side };
    },
    dispose() {
      clearTimeout(overTimer);
      thrower.disarm();
      hud.show(false);
      view.ballRing.visible = false;
      field?.free();
      field = null;
    },
  };
}

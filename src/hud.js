// DOM overlay for a match: beer meters, turn line, banners, and the race controls.
import { TEAM_CSS } from './view.js';

export const TEAM_NAMES = ['Blue', 'Red'];
const $ = (id) => document.getElementById(id);

export function createHud({ onSip }) {
  const timers = {};
  function flash(el, text, color, ms) {
    el.textContent = text;
    el.style.color = color;
    el.style.opacity = 1;
    clearTimeout(timers[el.id]);
    timers[el.id] = setTimeout(() => (el.style.opacity = 0), ms);
  }

  // Joystick: a vector in screen space, x right and y down, length ≤ 1. Keys WASD / arrows too.
  const joy = $('joy'), knob = $('knob');
  const stick = { x: 0, y: 0 }, keys = new Set();
  let joyId = null;
  function setStick(e) {
    const r = joy.getBoundingClientRect(), R = r.width / 2;
    let x = (e.clientX - r.left - R) / R, y = (e.clientY - r.top - R) / R;
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    stick.x = x; stick.y = y;
    knob.style.transform = `translate(${x * R * 0.6}px, ${y * R * 0.6}px)`;
  }
  joy.addEventListener('pointerdown', (e) => { joyId = e.pointerId; joy.setPointerCapture(e.pointerId); setStick(e); });
  joy.addEventListener('pointermove', (e) => e.pointerId === joyId && setStick(e));
  const stickUp = (e) => {
    if (e.pointerId !== joyId) return;
    joyId = null; stick.x = 0; stick.y = 0; knob.style.transform = '';
  };
  joy.addEventListener('pointerup', stickUp);
  joy.addEventListener('pointercancel', stickUp);

  $('drink').addEventListener('pointerdown', (e) => { e.preventDefault(); onSip(); });
  // Space/Enter sip only while the DRINK button shows, and never take them from another focused control.
  addEventListener('keydown', (e) => {
    if (e.repeat) return;
    const control = e.target.closest?.('button, input, select, textarea, a');
    if ((e.code === 'Space' || e.code === 'Enter') && !$('drink').hidden && (!control || control.id === 'drink')) {
      e.preventDefault();
      onSip();
    }
    keys.add(e.code);
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());

  return {
    show(on) { $('hud').hidden = !on; if (!on) this.controls(null, null); },
    toast: (text, color = '#fff', ms = 1300) => flash($('toast'), text, color, ms),
    banner: (text, color = '#fff', ms = 1800) => flash($('banner'), text, color, ms),

    // Which team drinks with the button and which team runs with the stick; null hides it.
    controls(drinkTeam, runTeam) {
      $('controls').hidden = drinkTeam === null && runTeam === null;
      $('drink').hidden = drinkTeam === null;
      $('joy').hidden = runTeam === null;
      if (drinkTeam !== null) $('drink').style.setProperty('--c', TEAM_CSS[drinkTeam]);
      if (runTeam !== null) joy.style.setProperty('--c', TEAM_CSS[runTeam]);
    },
    stick() {
      let x = stick.x + (keys.has('KeyD') || keys.has('ArrowRight')) - (keys.has('KeyA') || keys.has('ArrowLeft'));
      let y = stick.y + (keys.has('KeyS') || keys.has('ArrowDown')) - (keys.has('KeyW') || keys.has('ArrowUp'));
      const l = Math.hypot(x, y);
      if (l > 1) { x /= l; y /= l; }
      return { x, y };
    },

    update(state) {
      $('teams').innerHTML = state.teams.map((team, t) => `
        <div class="team" style="--c:${TEAM_CSS[t]}">
          <div class="name">${TEAM_NAMES[t]}${team.control === 'ai' ? ' · AI' : ''}</div>
          <div class="beers">${team.beers.map((b, i) => `<div class="beer ${b <= 0 ? 'done' : ''} ${state.turn.team === t && state.turn.player === i ? 'up' : ''}"><i style="height:${b * 100}%"></i></div>`).join('')}</div>
        </div>`).join('');
      const { team, player, final } = state.turn;
      const who = state.teams[team].beers.length > 1 ? ` · player ${player + 1}` : '';
      const line = { aim: 'throws', flight: 'throws', race: 'hit! Drink!', missed: 'missed', stopp: 'Stopp!' }[state.phase] ?? '';
      $('turn').innerHTML = state.phase === 'over' ? '' :
        `<span style="color:${TEAM_CSS[team]}">${TEAM_NAMES[team]}${who}</span> ${line}${final ? ' · Rückwurf, last throw' : ''}`;
    },
  };
}

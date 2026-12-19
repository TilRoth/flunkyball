import { BOTTLE_H, DT, THROW_DEFAULTS } from './config.js';
import { initPhysics } from './field.js';
import { createHud } from './hud.js';
import { createMatch } from './match.js';
import { DEFAULT_SETTINGS, parseSettings, SETTINGS_OPTIONS } from './rules.js';
import { createThrower } from './thrower.js';
import { createTraining } from './training.js';
import { createView } from './view.js';

await initPhysics();

const $ = (id) => document.getElementById(id);
const load = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };

let settings = parseSettings(load('flunky.settings'));
const savedP = load('flunky.throw') ?? {};
const P = { ...THROW_DEFAULTS };
for (const k of Object.keys(P)) if (Number.isFinite(savedP[k])) P[k] = savedP[k];
const saveP = () => localStorage.setItem('flunky.throw', JSON.stringify(P));

const view = createView($('c'), $('overlay'));
let mode = null; // the running match or training; null on menus
const hud = createHud({ onSip: () => mode?.onSip() });
const thrower = createThrower(view, P, {
  onThrow: (launch) => mode?.onThrow(launch),
  onReject: (text) => hud.toast(text, '#fff', 700),
});
const app = { view, thrower, hud, P, saveP };

// ---------- screens ----------
const screens = ['menu', 'rules', 'over'];
function screen(name) {
  for (const s of screens) $(s).hidden = s !== name;
}
let lastControls = null;
function start(kind, controls) {
  mode?.dispose();
  screen(null);
  if (kind === 'training') {
    mode = createTraining(app, settings, () => go('menu'));
    return;
  }
  lastControls = controls ?? (kind === 'ai' ? ['human', 'ai'] : ['human', 'human']);
  mode = createMatch(app, settings, lastControls, (text, color) => {
    $('overText').textContent = text;
    $('overText').style.color = color;
    screen('over');
  });
}
function go(target) {
  if (target === 'ai' || target === 'hotseat' || target === 'training') return start(target);
  mode?.dispose();
  mode = null;
  idleScene();
  if (target === 'rules') renderRules();
  screen(target);
}
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-go]');
  if (t) go(t.dataset.go);
});
$('quit').onclick = () => go('menu');
$('rematch').onclick = () => start('match', lastControls);

const RULE_TEXT = {
  teamSize: ['Team size', 'Players per team. Everyone has their own beer.', (v) => v],
  beerSize: ['Beer', 'How much each player has to drink.', (v) => `${v} l`],
  drinkers: ['Who drinks on a hit', 'The whole throwing team, or only the player who hit.', (v) => (v === 'team' ? 'Whole team' : 'Thrower only')],
  rueckwurf: ['Rückwurf', 'When a team empties its beers, the other team gets one last throw.', (v) => (v ? 'On' : 'Off')],
  aiLevel: ['AI', 'How good the computer is.', (v) => v[0].toUpperCase() + v.slice(1)],
  bottleSize: ['Bottle', 'Size of the bottle in the middle. Bigger is easier to hit.', (v) => ({ 0.75: 'Small', 1: 'Normal', 1.5: 'Large' })[v]],
};
function renderRules() {
  $('ruleList').innerHTML = Object.entries(SETTINGS_OPTIONS).map(([k, opts]) => {
    const [title, help, fmt] = RULE_TEXT[k];
    return `<div class="rule"><b>${title}</b><small>${help}</small><div class="seg">${opts.map((o, i) =>
      `<button data-rule="${k}" data-i="${i}" class="${settings[k] === o ? 'on' : ''}">${fmt(o)}</button>`).join('')}</div></div>`;
  }).join('') + '<button id="ruleDefaults" class="secondary">Defaults</button>';
}
$('ruleList').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  settings = b.id === 'ruleDefaults' ? { ...DEFAULT_SETTINGS } : { ...settings, [b.dataset.rule]: SETTINGS_OPTIONS[b.dataset.rule][+b.dataset.i] };
  localStorage.setItem('flunky.settings', JSON.stringify(settings));
  renderRules();
  idleScene();
});

// Menu backdrop: the field seen from the side, everyone lined up.
function idleScene() {
  view.setField(7, settings.bottleSize);
  view.setPeople([2, 2]);
  view.bottle.position.set(0, (BOTTLE_H / 2) * settings.bottleSize, 0);
  view.bottle.quaternion.identity();
  view.ball.position.set(0.4, 0.1, 0.3);
  view.ball.visible = true;
  view.camera.position.set(9, 4, 9);
  view.camera.lookAt(0, 0.3, 0);
}

// ---------- install ----------
let installPrompt = null;
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  $('install').hidden = false;
});
$('install').onclick = async () => {
  installPrompt?.prompt();
  await installPrompt?.userChoice;
  installPrompt = null;
  $('install').hidden = true;
};
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('./sw.js');

// ---------- fixed-timestep loop ----------
addEventListener('resize', () => view.resize());
view.resize();
idleScene();
let acc = 0, lastT = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - lastT) / 1000);
  lastT = now;
  if (mode) {
    acc += dt;
    while (acc >= DT && mode) { mode.step(); acc -= DT; }
    mode?.frame(dt);
  } else acc = 0;
  view.render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Test hook: drive the game headless.
window.flunky = {
  go, P,
  match: (controls) => start('match', controls),
  get mode() { return mode; },
  get settings() { return settings; },
  set settings(s) { settings = parseSettings(s); },
  fling: (points) => thrower.fling(points),
};

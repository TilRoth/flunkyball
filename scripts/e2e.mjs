// End-to-end check of the built game, served from a subpath the way GitHub Pages serves it.
// npm run build && npm run e2e        (SHOTS=dir to also save screenshots)
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';
import { DOWN_DEG } from '../src/config.js';

const BASE = '/flunkyball/', DEV_BASE = '/flunkyball-dev/', DIST = new URL('../dist/', import.meta.url).pathname, SHOTS = process.env.SHOTS;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
// The deploy check turns on GitHub Pages' 10 minute HTTP caching and fakes a redeploy by changing the page and sw.js.
// DEV_BASE serves the same build as a second deployment with its own cache version.
const pages = { maxAge: 0, deploy: 1 };
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const base = [BASE, DEV_BASE].find((b) => path.startsWith(b));
  if (!base) { res.writeHead(404).end(); return; }
  const rest = path.slice(base.length);
  const rel = rest ? normalize(rest).replace(/^(\.\.[/\\])+/, '') : 'index.html';
  try {
    let body = await readFile(join(DIST, rel.endsWith('/') ? rel + 'index.html' : rel));
    if (pages.deploy > 1 && rel === 'index.html') body = `${body}<!-- deploy ${pages.deploy} -->`;
    if (pages.deploy > 1 && rel === 'sw.js') body = `${body}// deploy ${pages.deploy}\n`;
    if (base === DEV_BASE && rel === 'sw.js') body = `${body}`.replace(/(const CACHE = .*?)[0-9a-f]{12}/, '$1dev000000000'); // another build
    const cache = pages.maxAge ? { 'cache-control': `max-age=${pages.maxAge}` } : {};
    res.writeHead(200, { 'content-type': TYPES[extname(rel)] ?? 'application/octet-stream', ...cache }).end(body);
  } catch { res.writeHead(404).end(); }
}).listen(0);
const origin = `http://localhost:${server.address().port}`, url = origin + BASE;

let failed = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? `  (${detail})` : ''}`); if (!ok) failed++; return ok; };
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` });

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: false });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const bad = [];
page.on('response', (r) => r.status() >= 400 && bad.push(`${r.status()} ${r.url()}`));

// ---- PWA under the subpath ----
await page.goto(url);
await page.waitForFunction(() => window.flunky);
const sw = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
check(sw === url, 'service worker scope is the subpath', sw);
const manifest = await page.evaluate(async () => {
  const href = document.querySelector('link[rel=manifest]').href;
  const m = await (await fetch(href)).json();
  const icons = await Promise.all(m.icons.map(async (i) => (await fetch(new URL(i.src, href))).status));
  return { href, start: new URL(m.start_url, href).href, scope: new URL(m.scope, href).href, icons };
});
check(manifest.start === url && manifest.scope === url, 'manifest start_url and scope resolve to the subpath', manifest.start);
check(manifest.icons.every((s) => s === 200), 'manifest icons load', manifest.icons.join(','));
await shot(page, 'menu');

// ---- Keyboard: Enter and Space activate a focused menu button ----
for (const key of ['Enter', 'Space']) {
  await page.evaluate(() => window.flunky.go('menu'));
  await page.focus('#menu [data-go=training]');
  await page.keyboard.press(key);
  await page.waitForTimeout(200);
  check(await page.evaluate(() => Array.isArray(window.flunky.mode?.results)), `${key} on a focused menu button opens it`);
}

// ---- The picture must match the visible viewport, or the held ball is drawn off the finger ----
// Stand-in for a phone with the address bar showing: CSS 100vh taller than the visible viewport.
const tall = await page.addStyleTag({ content: '#c, #overlay { height: 115vh; }' });
await page.evaluate(() => dispatchEvent(new Event('resize')));
const sizes = await page.evaluate(() => ['c', 'overlay'].map((id) => document.getElementById(id).getBoundingClientRect().height - innerHeight));
check(sizes.every((d) => Math.abs(d) < 1), 'canvases fill exactly the visible viewport when 100vh is taller', `height - innerHeight: ${sizes.join(', ')} px`);
await tall.evaluate((el) => el.remove());

// ---- Training: the prototype's throw ----
await page.evaluate(() => window.flunky.go('training'));
await page.waitForTimeout(300);
const fling = (pts) => page.evaluate((p) => window.flunky.fling(p), pts);
const straight = (x = 195, len = 200, ms = 70, t0 = 1000) => Array.from({ length: 11 }, (_, i) => [x, 650 - (len * i) / 10, t0 + (ms * i) / 10]);
for (let i = 0; i < 3; i++) {
  await fling(straight());
  await page.waitForFunction((n) => window.flunky.mode.results.length > n, i, { timeout: 8000 });
  await page.waitForTimeout(1600);
}
const tr = await page.evaluate(() => window.flunky.mode.results.map((r) => r.outcome));
check(tr.every((o) => o === 'hit'), 'training: straight flicks hit', tr.join(','));
// One clockwise circle, then a straight flick: the wound ball curves right and misses.
const circle = Array.from({ length: 25 }, (_, i) => { const a = -Math.PI / 2 + (i / 24) * 2 * Math.PI; return [195 + 40 * Math.cos(a), 690 + 40 * Math.sin(a), 1000 + i * 16]; });
await fling([...circle, ...straight(195, 200, 70, 1400).slice(1)]);
await page.waitForFunction(() => window.flunky.mode.results.length > 3, null, { timeout: 8000 });
const wound = await page.evaluate(() => window.flunky.mode.results[3]);
check(wound.curve === 1 && wound.outcome === 'miss' && wound.ballX > 1, 'training: a wound-up straight throw curves right', `ball ended ${wound.ballX.toFixed(2)} m right`);
await shot(page, 'training');
// Touching the screen while the ball is in flight gives it back at once, and the cut-short throw is not counted.
await page.waitForTimeout(1600);
await fling(straight(260));
await page.waitForTimeout(150);
const inFlight = await page.evaluate(() => window.flunky.fling([]) === false);
await page.mouse.click(195, 600);
const back = await page.evaluate(() => [window.flunky.fling([[195, 650, 0]]), window.flunky.mode.results.length]);
check(inFlight && back[0] && back[1] === 4, 'training: a touch during flight gives the ball back without counting the throw', `in flight ${inFlight}, ball back ${back[0]}, results ${back[1]}`);

// ---- Every hit from here on: when the bottle first tilted (impact), passed DOWN_DEG, and the race began ----
await page.evaluate((downDeg) => {
  const falls = window.falls = [];
  let cur = null;
  const tick = () => {
    const m = window.flunky.mode, now = performance.now();
    const phase = m?.state?.phase, tilt = m?.tiltDeg ?? 0;
    if (phase === 'flight' && !cur) cur = { impact: null, down: null };
    if (cur && tilt > 1 && cur.impact === null) cur.impact = now;
    if (cur && tilt > downDeg && cur.down === null) cur.down = now;
    if (cur && phase !== 'flight') { if (phase === 'race') falls.push({ ...cur, race: now }); cur = null; }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}, DOWN_DEG);

// ---- AI vs AI: the whole state machine with physics, runner and drinking ----
await page.evaluate(() => { window.flunky.settings = { teamSize: 1, beerSize: 0.33, aiLevel: 'hard' }; window.flunky.match(['ai', 'ai']); });
const seen = new Set();
const t0 = Date.now();
let raceShot = false, finalTurn = null;
while (Date.now() - t0 < 120000) {
  const { phase: ph, turn, finisher } = await page.evaluate(() => window.flunky.mode.state);
  seen.add(ph);
  if (turn.final && !finalTurn && ph !== 'over') { finalTurn = { team: turn.team, finisher }; await shot(page, 'rueckwurf'); }
  if (ph === 'race' && !raceShot) { await page.waitForTimeout(700); await shot(page, 'race'); raceShot = true; }
  if (ph === 'over') break;
  await page.waitForTimeout(100);
}
const end = await page.evaluate(() => window.flunky.mode.state);
check(end.phase === 'over', 'AI vs AI: a match plays to the end', `${((Date.now() - t0) / 1000).toFixed(0)} s, phases ${[...seen].join(' ')}`);
check(['aim', 'flight', 'race', 'stopp'].every((p) => seen.has(p)), 'AI vs AI: aim, flight, race and Stopp all happened');
check(finalTurn && finalTurn.team === 1 - finalTurn.finisher && end.finisher === finalTurn.finisher,
  'AI vs AI: the team that finished first gave the other a Rückwurf before the end',
  finalTurn ? `${['Blue', 'Red'][finalTurn.finisher]} finished, winner ${end.winner === null ? 'draw' : ['Blue', 'Red'][end.winner]}` : 'no final throw');
await page.waitForTimeout(1500);
const overText = await page.locator('#overText').textContent();
check(overText === (end.winner === null ? 'Draw!' : `${['Blue', 'Red'][end.winner]} wins!`) && await page.locator('#over').isVisible(), 'AI vs AI: the over screen names the result', overText);
await shot(page, 'over');

// ---- Hotseat: human throw, human drinking, human runner steered with the keyboard ----
await page.evaluate(() => { window.flunky.settings = { teamSize: 2, beerSize: 0.5 }; window.flunky.match(['human', 'human']); });
await page.waitForTimeout(600);
await shot(page, 'hotseat-aim');
await fling(straight());
await page.waitForFunction(() => window.flunky.mode.state.phase === 'flight');
check(await page.locator('#drink').isHidden(), 'hotseat: no DRINK button while the ball flies');
await page.waitForFunction(() => ['race', 'missed'].includes(window.flunky.mode.state.phase), null, { timeout: 8000 });
check(await page.evaluate(() => window.flunky.mode.state.phase) === 'race', 'hotseat: straight throw hits');
check(await page.locator('#drink').isVisible(), 'hotseat: DRINK button shows once the bottle is hit');
const sip0 = await page.evaluate(() => window.flunky.mode.state.teams[0].beers[0]);
await page.keyboard.press('Space');
check(await page.evaluate(() => window.flunky.mode.state.teams[0].beers[0]) < sip0, 'hotseat: Space sips in the race');
// Split screen with real pointer input: the runner's stick floats in the top half, DRINK sits in the bottom half.
const raceNow = () => page.evaluate(() => ({ pos: window.flunky.mode.race.pos, beer: window.flunky.mode.state.teams[window.flunky.mode.state.turn.team].beers.reduce((a, b) => a + b) }));
const joyBox = async () => (await page.locator('#joy').isVisible()) ? page.locator('#joy').boundingBox() : null;
// Press at (x, y), drag 80 px right and hold; report where #joy showed, how the runner moved and whether #joy hid on release.
async function pointerDrag(x, y) {
  const before = await raceNow();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(50);
  const box = await joyBox(), pressed = await raceNow();
  await page.mouse.move(x + 80, y, { steps: 4 });
  await page.waitForTimeout(400);
  const dragged = await raceNow();
  await page.mouse.up();
  await page.waitForTimeout(50);
  return { box, sipped: pressed.beer !== before.beer, dx: dragged.pos.x - before.pos.x, dz: dragged.pos.z - before.pos.z, hidden: await page.locator('#joy').isHidden() };
}
const at = (box) => box ? `${(box.x + box.width / 2).toFixed(0)},${(box.y + box.height / 2).toFixed(0)}` : 'hidden';
const mv = (d) => `dx ${d.dx.toFixed(2)} m, dz ${d.dz.toFixed(2)} m`;
const vh = page.viewportSize().height;
const top0 = await pointerDrag(120, vh * 0.3);
check(top0.box && Math.abs(top0.box.x + top0.box.width / 2 - 120) < 2 && Math.abs(top0.box.y + top0.box.height / 2 - vh * 0.3) < 2 && !top0.sipped,
  'hotseat: a press in the top half shows the stick there and does not drink', `stick at ${at(top0.box)}`);
check(top0.dx > 0.3 && Math.abs(top0.dz) < top0.dx / 3, 'hotseat: dragging the stick right runs Red toward world +x', mv(top0));
check(top0.hidden, 'hotseat: releasing the stick hides it');
const low0 = await pointerDrag(60, vh * 0.75);
check(!low0.box && Math.hypot(low0.dx, low0.dz) < 0.01, 'hotseat: a drag in the bottom half beside DRINK neither shows the stick nor moves the runner', mv(low0));
const sip1 = (await raceNow()).beer;
await page.click('#drink');
check((await raceNow()).beer < sip1, 'hotseat: clicking DRINK sips');
const keyFor = { x: ['KeyA', 'KeyD'], z: ['KeyW', 'KeyS'] };
const held = new Set();
let mashes = 0;
while (await page.evaluate(() => window.flunky.mode.state.phase) === 'race') {
  const r = await page.evaluate(() => window.flunky.mode.race);
  const target = r.errands.bottle ? r.bottle : r.errands.ball ? r.ball : { x: r.pos.x, z: r.homeZ + r.side * 1 };
  const want = new Set();
  const dx = target.x - r.pos.x, dz = target.z - r.pos.z;
  if (Math.abs(dx) > 0.15) want.add(keyFor.x[dx > 0 ? 1 : 0]);
  if (Math.abs(dz) > 0.15) want.add(keyFor.z[dz > 0 ? 1 : 0]);
  for (const k of held) if (!want.has(k)) { await page.keyboard.up(k); held.delete(k); }
  for (const k of want) if (!held.has(k)) { await page.keyboard.down(k); held.add(k); }
  await page.locator('#drink').dispatchEvent('pointerdown');
  if (++mashes === 25) await shot(page, 'hotseat-race');
  await page.waitForTimeout(40);
}
for (const k of held) await page.keyboard.up(k);
const after = await page.evaluate(() => window.flunky.mode.state);
check(after.phase === 'stopp', 'hotseat: keyboard runner stands the bottle, fetches the ball and calls Stopp', `${mashes} drink presses`);
check(after.teams[0].beers.every((b) => b < 1) && after.teams[1].beers.every((b) => b === 1), 'hotseat: only the hitting team drank', after.teams[0].beers.map((b) => b.toFixed(2)).join(','));
await page.waitForFunction(() => window.flunky.mode.state.phase === 'aim', null, { timeout: 4000 });
check(await page.evaluate(() => window.flunky.mode.state.turn.team) === 1, 'hotseat: Red throws next');
// Red hits: the race camera looks from Red's end, so Blue's stick still sits in the top half and screen right is world −x.
await fling(straight());
await page.waitForFunction(() => ['race', 'missed'].includes(window.flunky.mode.state.phase), null, { timeout: 8000 });
if (check(await page.evaluate(() => window.flunky.mode.state.phase) === 'race', 'hotseat: Red\'s straight throw hits')) {
  const top1 = await pointerDrag(120, vh * 0.3);
  check(top1.box && !top1.sipped && top1.dx < -0.3 && Math.abs(top1.dz) < -top1.dx / 3,
    'hotseat: when Red drinks, dragging the top-half stick right runs Blue toward world −x', `stick at ${at(top1.box)}, ${mv(top1)}`);
  const sip2 = (await raceNow()).beer;
  await page.click('#drink');
  check((await raceNow()).beer < sip2, 'hotseat: clicking DRINK sips for Red');
  await shot(page, 'hotseat-race-red');
}

// ---- Hotseat Rückwurf: Blue empties its beer, Red's last throw misses; quitting skips the over screen ----
await page.evaluate(() => { window.flunky.settings = { teamSize: 1, beerSize: 0.33 }; window.flunky.match(['human', 'human']); });
await page.waitForTimeout(600);
await fling(straight());
await page.waitForFunction(() => window.flunky.mode.state.phase === 'race', null, { timeout: 8000 });
while (await page.evaluate(() => window.flunky.mode.state.phase) === 'race') { // Red's runner stands still
  await page.locator('#drink').dispatchEvent('pointerdown');
  await page.waitForTimeout(20);
}
const rw = await page.evaluate(() => ({ state: window.flunky.mode.state, banner: document.getElementById('banner').textContent, turn: document.getElementById('turn').textContent }));
check(rw.state.phase === 'aim' && rw.state.turn.team === 1 && rw.state.turn.final && rw.banner === 'Rückwurf!' && /last throw/.test(rw.turn),
  'hotseat: emptying the beer gives Red a Rückwurf', `${rw.banner} / ${rw.turn}`);
check(await page.locator('#drink').isHidden(), 'hotseat: no DRINK button on the last throw');
await shot(page, 'hotseat-rueckwurf');
const wide = Array.from({ length: 11 }, (_, i) => [195 + 12 * i, 650 - 20 * i, 1000 + 7 * i]); // ~30° right
await fling(wide);
await page.waitForFunction(() => window.flunky.mode.state.phase === 'over', null, { timeout: 8000 });
check(await page.evaluate(() => window.flunky.mode.state.winner) === 0, 'hotseat: a missed Rückwurf loses');
await page.click('#quit');
await page.waitForTimeout(1600);
const ui = await page.evaluate(() => ({ menu: document.getElementById('menu').hidden, over: document.getElementById('over').hidden }));
check(!ui.menu && ui.over, 'quitting during the win delay stays on the menu', JSON.stringify(ui));

const falls = await page.evaluate(() => window.falls);
const ms = (f, from) => (f[from] === null ? 'never' : (f.race - f[from]).toFixed(0));
check(falls.length > 0 && falls.every((f) => f.down !== null && f.race - f.down < 200),
  `race starts within 0.2 s of the bottle passing ${DOWN_DEG}°`, `ms after ${DOWN_DEG}°: ${falls.map((f) => ms(f, 'down')).join(',')} · ms after impact: ${falls.map((f) => ms(f, 'impact')).join(',')}`);

// ---- offline ----
await ctx.setOffline(true);
await page.reload();
const offline = await page.waitForFunction(() => window.flunky, null, { timeout: 8000 }).then(() => true, () => false);
check(offline, 'reloads offline from the service worker cache');
await ctx.setOffline(false);

// ---- Deploys: the new worker precaches the new page; a second subpath keeps its own cache ----
pages.maxAge = 600;
const ctx2 = await browser.newContext();
const page2 = await ctx2.newPage();
page2.on('pageerror', (e) => errors.push(e.message));
const loaded = (p) => p.waitForFunction(() => window.flunky, null, { timeout: 8000 }).then(() => true, () => false);
await page2.goto(url);
await loaded(page2);
await page2.evaluate(() => navigator.serviceWorker.ready);
await page2.reload(); // the page now sits fresh in the HTTP cache
await loaded(page2);
pages.deploy = 2;
await page2.evaluate(async () => {
  const reg = await navigator.serviceWorker.getRegistration();
  await reg.update();
  const w = reg.installing || reg.waiting;
  if (w) await new Promise((r) => { if (w.state === 'activated') r(); w.addEventListener('statechange', () => w.state === 'activated' && r()); });
});
const cachedPage = await page2.evaluate(async () => (await (await caches.match('./')).text()).includes('deploy 2'));
check(cachedPage, 'a redeploy precaches the new page, not the HTTP-cached old one');
await page2.goto(origin + DEV_BASE);
await loaded(page2);
await page2.evaluate(() => navigator.serviceWorker.ready);
await page2.waitForTimeout(300);
await (await ctx2.newCDPSession(page2)).send('Network.clearBrowserCache');
await ctx2.setOffline(true);
const offlineBoth = [];
for (const u of [url, origin + DEV_BASE]) {
  await page2.goto(u).catch(() => {});
  offlineBoth.push(await loaded(page2));
}
check(offlineBoth.every(Boolean), 'two subpaths on one origin both load offline', offlineBoth.join(','));
await ctx2.close();

check(errors.length === 0, 'no page errors', errors.slice(0, 3).join(' | '));
check(bad.length === 0, 'no failed requests', bad.slice(0, 3).join(' | '));
await browser.close();
server.close();
process.exit(failed ? 1 : 0);

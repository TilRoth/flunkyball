// Drives timed gestures (and one real mouse drag) through the prototype and prints the outcome of each throw.
// Usage: node sweep.mjs [url]   (serve this folder first: python3 -m http.server 8765)
import { chromium } from 'playwright';

const url = process.argv[2] ?? 'http://localhost:8765/';
const shots = process.env.SHOTS ?? '/tmp';
const W = 390, H = 844;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: W, height: H } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto(url);
await page.waitForFunction(() => window.proto);

// Timed gesture: points spread evenly over `ms`. Headless CDP input lands ~40 ms apart, so flicks
// are injected with explicit timestamps via proto.fling; the DOM pointer path is checked once below.
async function gesture(points, ms) {
  const n = points.length - 1;
  await page.evaluate((pts) => window.proto.fling(pts), points.map(([x, y], i) => [x, y, (ms * i) / n]));
}
const line = (x0, y0, x1, y1, n = 16) => Array.from({ length: n + 1 }, (_, i) => [x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n]);
const arc = (x0, y0, x1, y1, bulgePx, n = 16) => line(x0, y0, x1, y1, n).map(([x, y], i) => [x + bulgePx * 4 * (i / n) * (1 - i / n), y]);

async function throwAndWait() {
  const ok = await page.waitForFunction(() => window.proto.phase !== 'aim', null, { timeout: 1500 }).then(() => true, () => false);
  if (!ok) return null;
  await page.waitForFunction(() => window.proto.phase === 'resolved', null, { timeout: 15000 });
  const r = await page.evaluate(() => window.proto.results.at(-1));
  await page.evaluate(() => window.proto.reset());
  return r;
}

const fmt = (r) => r ? `${r.outcome.padEnd(6)}${r.slept ? ' ' : '*'} ${r.speed.toFixed(1).padStart(5)} m/s yaw ${r.yawDeg.toFixed(1).padStart(5)}° turn ${String(r.turnDeg).padStart(6)}° at bottle x=${String(r.crossX).padStart(5)} tilt ${String(r.tiltDeg).padStart(5)}° t ${r.flightS}s` : 'no throw (gesture rejected)';

// Fixed-timestep sanity: steps over 1 s of wall time should be ~120.
const s0 = await page.evaluate(() => window.proto.steps); await page.waitForTimeout(1000);
console.log(`physics steps in 1s wall: ${(await page.evaluate(() => window.proto.steps)) - s0}`);

const B = await page.evaluate(() => window.proto.bottleScreen);
console.log(`bottle on screen at ${B.x.toFixed(0)},${B.y.toFixed(0)}`);
// Swipe of `len` px from (x0,y0) pointing at the bottle on screen, rotated by `deg`.
const toward = (x0, y0, len, deg = 0) => {
  const a = Math.atan2(B.x - x0, y0 - B.y) + deg * Math.PI / 180;
  return [x0 + Math.sin(a) * len, y0 - Math.cos(a) * len];
};

console.log('\n== power: straight up from centre, 200 px, varying duration ==');
for (const ms of [90, 80, 70, 60, 55, 50, 45]) console.log(`${String(ms).padStart(3)} ms  ` + fmt(await (gesture(line(195, 760, 195, 560), ms), throwAndWait())));
console.log('stop before release:  ' + fmt(await (gesture([...line(195, 760, 195, 560, 10), ...Array(8).fill([195, 560])], 260), throwAndWait())));
console.log('sideways swipe:       ' + fmt(await (gesture(line(195, 760, 395, 740), 100), throwAndWait())));

console.log('\n== curve: release straight at the bottle, path bent before it (bulge px), 60 ms ==');
// Path bulges sideways mid-swipe and ends moving straight up: release heading is the same every time.
const hook = (bulge) => [...line(195, 760, 195 + bulge, 660, 8), ...line(195 + bulge, 660, 195 + bulge, 560, 8).slice(1)];
for (const b of [0, 15, -15, 30]) console.log(`bulge ${String(b).padStart(3)}  ` + fmt(await (gesture(hook(b), 60), throwAndWait())));
console.log('\n== curve: classic arc (bulge px), 60 ms, so release heads back across the chord ==');
for (const b of [20, -20, 40]) console.log(`arc ${String(b).padStart(3)}    ` + fmt(await (gesture(arc(195, 760, 195, 560, b), 60), throwAndWait())));

console.log('\n== messing around first, then a straight 60 ms throw: only the throw should count ==');
const circle = (cx, cy, r, turns, n = 48) => Array.from({ length: n + 1 }, (_, i) => [cx + r * Math.sin(2 * Math.PI * turns * i / n), cy + r * Math.cos(2 * Math.PI * turns * i / n)]);
// Slow circles (1 s), a pause, then a fast straight flick. Timed per segment.
async function messThenThrow(prefix, prefixMs) {
  const pts = prefix.map(([x, y], i) => [x, y, prefixMs * i / (prefix.length - 1)]);
  const [lx, ly] = prefix.at(-1);
  pts.push([lx, ly, prefixMs + 120]); // hold still
  line(lx, ly, lx, ly - 200).slice(1).forEach(([x, y], i) => pts.push([x, y, prefixMs + 120 + 60 * (i + 1) / 16]));
  await page.evaluate((pts) => window.proto.fling(pts), pts);
  return throwAndWait();
}
console.log('2 circles, pause, throw:   ' + fmt(await messThenThrow(circle(195, 700, 60, 2), 1000)));
console.log('2 circles, no pause:       ' + fmt(await messThenThrow(circle(195, 700, 60, 2).concat([[195, 760]]), 1000)));
console.log('drag down-left, straight-up throw from left (misses left, no turn): ' + fmt(await messThenThrow(line(250, 600, 150, 760), 400)));

console.log('\n== off-centre grab, swipe pointed at the bottle, 65 ms ==');
for (const x0 of [80, 140, 250, 310]) {
  const [x1, y1] = toward(x0, 760, 200);
  console.log(`from x=${x0}  ` + fmt(await (gesture(line(x0, 760, x1, y1), 65), throwAndWait())));
}

console.log('\n== aim window: swipe rotated off the bottle (deg), from centre, 65 ms ==');
const row = [];
for (const deg of [-6, -4, -3, -2, -1, 0, 1, 2, 3, 4, 6]) {
  const [x1, y1] = toward(195, 760, 200, deg);
  const r = await (gesture(line(195, 760, x1, y1), 65), throwAndWait());
  row.push(`${deg}°:${r ? r.outcome[0] : '-'}`);
}
console.log(row.join(' '));

// Real pointer path: the ball follows the cursor while held, then a fast real drag throws.
await page.mouse.move(195, 700); await page.mouse.down(); await page.waitForTimeout(150);
const b0 = await page.evaluate(() => window.proto.ball);
await page.mouse.move(120, 620); await page.waitForTimeout(150);
const b1 = await page.evaluate(() => window.proto.ball);
await page.screenshot({ path: `${shots}/holding.png` });
console.log(`\nheld ball at (${b0.map((v) => v.toFixed(2))}) then after cursor moved left/up (${b1.map((v) => v.toFixed(2))})`);
for (const [x, y] of [[125, 560], [130, 480], [135, 400]]) await page.mouse.move(x, y);
await page.mouse.up();
await page.waitForTimeout(350);
await page.screenshot({ path: `${shots}/flight.png` });
console.log('DOM drag throw: ' + fmt(await throwAndWait()));

console.log('\nerrors:', errors.length ? errors : 'none');
await browser.close();

# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

A physics-based Flunkyball game, to ship as an installable PWA hosted as a static site on GitHub Pages under the repo subpath (`/<repo>/`). Every asset path, the manifest, and the service worker scope must work under that subpath.

- Rules are a pure reducer (`src/rules.js`): aim → flight → race (hit) or missed → stopp → next turn, then `over`. House rules (team size, beer size, who drinks, Rückwurf, AI level, bottle size) are settings parsed from localStorage by `parseSettings`, which ignores unknown keys.
- **Rückwurf** (on by default) removes the first-mover advantage. When a team empties its last beer in its race, the race ends at once, `state.finisher` records that team, and the other team gets one throw with `turn.final` set, even if it threw first. A miss, or a hit followed by Stopp, ends the match with the finisher as the winner. If the losing team empties its own beers in that last race, the match is a draw (`winner: null`). With Rückwurf off, the first team to empty its beers wins at once.
- The DRINK button and Space/Enter sips only exist in the `race` phase, for the hitting team. A sip at any other time does nothing.
- **Race controls are split for two players opposite each other.** The race camera looks from the end of the team holding the phone (the drinker if human, else the human runner). DRINK is fixed in the bottom half. The runner's floating stick lives in the half at the runner's end, which is the top half in hotseat, and appears where the runner first touches. Neither half reacts to the other's control. The stick is screen-space, so `match.js` maps it to world through `race.screen`.
- Physics runs on a fixed 120 Hz step. A hit is called the moment the bottle tilts past `DOWN_DEG` (60°, `src/config.js`), while it still falls or rolls, so the race starts at once. A bottle that never gets that far is judged once it comes to rest, a hit if tilted past `tiltDeg` (50°). `scripts/down-sweep.mjs` is the evidence for 60°: in its 2266-throw sweep no bottle that tilted past 24° came back up. Rerun it if bottle or ball physics change.
- On a hit, the throwing team fills its drink meter by button mashing while the other team's runner (Rapier kinematic character controller) stands the bottle back up, picks up the ball and crosses back behind its line: "Stopp".
- v1 is hotseat local multiplayer plus an AI opponent, and a Training mode. Online play (lockstep for turns, rollback for the race window) comes later.

## Workflow

Never work directly on `main`. Start every new piece of work (feature, fix, refactor, doc change) in its own git worktree on a new branch, using the `EnterWorktree` tool (worktrees live under the git-ignored `.claude/worktrees/`). A worktree has no `node_modules`, so run `npm install` there before testing or building. Leave the branch for the user to review; merge into `main` or open a PR only when asked.

## Commands

```sh
npm install && npx playwright install chromium   # first time only
npm run dev            # Vite dev server
npm test               # vitest: rules reducer + headless Rapier throw/runner physics
npm run build          # dist/, with a generated dist/sw.js
npm run e2e            # needs a fresh build; serves dist/ under /flunkyball/ and plays the real game headless
SHOTS=/some/dir npm run e2e   # also writes screenshots
npx vitest run tests/rules.test.js -t Rückwurf   # a single test
node scripts/down-sweep.mjs   # ~3 min: max vs settled tilt over many throws, to check DOWN_DEG
npm run icons          # redraw public/icons/*.png
```

`.github/workflows/pages.yml` tests, builds, runs e2e and deploys `dist/` to GitHub Pages on push to `main`.

## Architecture

- **Subpath-safe PWA.** `vite.config.js` uses `base: './'`, so every URL in the build is relative. The `flunky-sw` plugin in it fills `sw.template.js` with this build's file list and emits `dist/sw.js`. The service worker's scope is the folder it is served from. The manifest's `start_url` and `scope` are `./`. Any new file in `public/` must be added to `PUBLIC_FILES` there to be precached. Vite's `build.license` writes `dist/third-party-licenses.md` with the license of every bundled package, because minifying strips their notices. The `flunky-sw` hook runs with `order: 'post'` so that file is precached too. The worker precaches with `cache: 'reload'` (GitHub Pages sends `max-age=600`, so the HTTP cache would hand a fresh deploy the old `index.html`), and its cache names carry `registration.scope`, so it only deletes its own old caches, never those of another deployment on the same origin.
- **Frames.** The bottle sits at the origin, team 0's line at z = +7 and team 1's at z = −7. Throw code works in a thrower's frame (line at z = 0, bottle at z = −7) and converts with `teamFrame`/`toWorld` in `src/config.js`.
- **Layers.** `gesture.js` (pure gesture → shot math) → `thrower.js` (pointer input, ball in hand, overlay) → `match.js`/`training.js` (modes) ← `field.js` (Rapier world per turn: `createField`, `createJudge`, `createRunner`) and `view.js` (three.js, cameras). `main.js` owns screens, the fixed-step loop and the `window.flunky` test hook. The match reacts to rules changes only through `dispatch` → `reduce` → `enter(phase)`.
- **AI** (`ai.js`) throws straight with level-dependent noise around 6.8 m/s, mashes at a fixed rate, and runs the nearer errand first after a reaction delay (`reactS`, 0.25 to 0.7 s by level) counted from the race start.
- `prototypes/throw-controls/` is the throwaway feel prototype the throw controls came from. It is not part of the build.

## Gotchas
- **Rapier never sleeps a lying cylinder.** Contacts creep it at ~3 cm/s indefinitely, regardless of damping or mass properties. The game must own "settled": `createJudge` treats the bottle as settled after 0.4 s below a speed threshold, then force-sleeps it and scores hit/miss by tilt. Without this, every hit runs to the timeout. Waiting to settle took 0.6 to 5 s after impact (a bottle on its side rolls), which is why clearly-down bottles skip it. The race therefore starts with the bottle and ball still moving: the runner chases their current positions, and `standBottle` stops and parks a moving bottle.
- **"Touched" means the bottle moved, not that it woke.** Setting a body's pose with `wake = true` wakes it without any hit; `createJudge` checks velocity so a freshly stood bottle doesn't count as touched.
- **This Rapier build has no `ColliderDesc.halfspace`.** The ground is a large cuboid.
- **Headless Chromium mouse input arrives ~40 ms per move over CDP,** so real-time flicks can't be timed through `page.mouse`. That's why `window.flunky.fling(points)` exists.
- **Launch Playwright's Chromium with default flags.** Forcing `--use-gl=angle --use-angle=swiftshader` left stale strokes on the 2D overlay canvas that were not in the app.

## Throw-control decisions (from playtesting)
Curve flick with grab-and-throw. No touch offset under the finger. The ball leaves at the release angle of the swipe. Perspective-based aim was tried and rejected as unintuitive. Curve comes only from a one-circle binary wind-up, because curving from the swipe shape made near-straight swipes curve by accident. Current defaults: `gain` 2, `dirMs` 40, `curveDeg` 80, hit tilt threshold 50°, bottle 7 m away.

You can use subagents.

## pstack

When a pstack skill is invoked (for example `/pstack:poteto-mode`), follow it completely, however small the task looks. Read the principle skill file for every principle you apply, copy the matching playbook's steps into a todo list, and run every step it requires.

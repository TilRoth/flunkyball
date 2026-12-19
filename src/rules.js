// Flunkyball rules as a pure reducer. The match is one value; every change goes through reduce().
//
// Phases:  aim → flight → race (hit) → stopp → aim of the next turn
//                       ↘ missed (miss) ↗
//          race → over when the drinking team empties every beer, or with Rückwurf:
//          race → aim of the other team's final throw; its miss or Stopp → over (finisher wins),
//          or it empties every beer in its race → over (draw, winner null)

export const SETTINGS_OPTIONS = {
  teamSize: [1, 2, 3, 4],
  beerSize: [0.33, 0.5],
  drinkers: ['team', 'thrower'], // on a hit, the whole throwing team drinks, or only the thrower
  rueckwurf: [true, false], // a team that empties its beers gives the other team one last throw
  aiLevel: ['easy', 'normal', 'hard'],
  bottleSize: [0.75, 1, 1.5], // scale of the bottle in the middle: bigger is easier to hit
};

export const DEFAULT_SETTINGS = {
  teamSize: 2, beerSize: 0.5, drinkers: 'team', rueckwurf: true, aiLevel: 'normal', bottleSize: 1,
};

// Saved settings come from localStorage: keep only known values, fall back to defaults.
export function parseSettings(raw) {
  const s = { ...DEFAULT_SETTINGS };
  for (const [k, options] of Object.entries(SETTINGS_OPTIONS)) {
    if (raw && options.includes(raw[k])) s[k] = raw[k];
  }
  return s;
}

export const PRESSES_PER_LITRE = 180; // a 0.5 l beer takes 90 drink presses

export function newMatch(settings, controls = ['human', 'ai']) {
  return {
    settings,
    phase: 'aim',
    winner: null, // team index, or null while playing and for a draw
    finisher: null, // with Rückwurf: the team that emptied its beers first, awaiting the final throw
    teams: controls.map((control, i) => ({
      control,
      beers: Array(settings.teamSize).fill(1), // remaining beer per player, 1 = full
      next: i === 0 ? 1 % settings.teamSize : 0, // who throws on this team's next turn
    })),
    turn: { team: 0, player: 0 }, // final: true on the Rückwurf throw
    events: [], // what the last action caused, for the HUD
  };
}

export const unfinished = (team) => team.beers.flatMap((b, i) => (b > 0 ? [i] : []));

export function reduce(prev, action) {
  if (prev.phase === 'over') return prev;
  const s = structuredClone(prev);
  s.events = [];
  const T = s.turn.team;
  switch (action.type) {
    case 'throw':
      if (s.phase === 'aim') s.phase = 'flight';
      break;
    case 'resolved':
      if (s.phase !== 'flight') break;
      if (action.hit) {
        s.phase = 'race';
        s.events.push({ type: 'hit', team: T, player: s.turn.player });
      } else {
        s.events.push({ type: 'miss', team: T });
        if (s.turn.final) end(s, s.finisher);
        else s.phase = 'missed';
      }
      break;
    case 'sip':
      if (s.phase === 'race' && action.team === T) drink(s, T, action.n ?? 1);
      break;
    case 'stopp':
      if (s.phase !== 'race') break;
      s.events.push({ type: 'stopp', team: 1 - T });
      if (s.turn.final) end(s, s.finisher);
      else s.phase = 'stopp';
      break;
    case 'next':
      if (s.phase === 'stopp' || s.phase === 'missed') advance(s);
      break;
  }
  return s;
}

function drink(s, t, presses) {
  const team = s.teams[t];
  const sip = presses / (PRESSES_PER_LITRE * s.settings.beerSize);
  const who = s.settings.drinkers === 'team' ? unfinished(team) : [s.turn.player];
  for (const i of who) {
    if (team.beers[i] <= 0) continue;
    team.beers[i] = Math.max(0, team.beers[i] - sip);
    if (team.beers[i] === 0) s.events.push({ type: 'finished', team: t, player: i });
  }
  if (unfinished(team).length > 0) return;
  if (s.turn.final) end(s, null); // both teams empty: the Rückwurf drew level
  else if (!s.settings.rueckwurf) end(s, t);
  else {
    s.finisher = t;
    s.events.push({ type: 'rueckwurf', team: 1 - t });
    advance(s);
    s.turn.final = true;
  }
}

function end(s, winner) {
  s.phase = 'over';
  s.winner = winner;
  s.events.push(winner === null ? { type: 'draw' } : { type: 'win', team: winner });
}

// The other team's next thrower who still has beer.
function advance(s) {
  s.phase = 'aim';
  const t = 1 - s.turn.team;
  const team = s.teams[t];
  const n = team.beers.length;
  let p = team.next;
  while (team.beers[p] <= 0) p = (p + 1) % n; // finished players stop throwing
  team.next = (p + 1) % n;
  s.turn = { team: t, player: p };
}

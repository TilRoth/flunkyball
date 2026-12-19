// Flunkyball rules as a pure reducer. The match is one value; every change goes through reduce().
//
// Phases:  aim → flight → race (hit) → stopp → aim of the next turn
//                       ↘ missed (miss) ↗
//          any → over (a team has emptied every beer)

export const SETTINGS_OPTIONS = {
  teamSize: [1, 2, 3, 4],
  beerSize: [0.33, 0.5],
  drinkers: ['team', 'thrower'], // on a hit, the whole throwing team drinks, or only the thrower
  penalty: ['off', 'mild', 'strict'], // Frühtrinken: drinking while the ball is still in the air
  konterwurf: [false, true], // a team that was just hit gets two throws on its next turn
  aiLevel: ['easy', 'normal', 'hard'],
};

export const DEFAULT_SETTINGS = {
  teamSize: 2, beerSize: 0.5, drinkers: 'team', penalty: 'mild', konterwurf: false, aiLevel: 'normal',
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
export const PENALTY_BEER = { off: 0, mild: 0.1, strict: 0.25 }; // fraction of a beer added

export function newMatch(settings, controls = ['human', 'ai']) {
  return {
    settings,
    phase: 'aim',
    winner: null,
    teams: controls.map((control, i) => ({
      control,
      beers: Array(settings.teamSize).fill(1), // remaining beer per player, 1 = full
      next: i === 0 ? 1 % settings.teamSize : 0, // who throws on this team's next turn
      konter: false,
      penalized: false, // one Frühtrinken penalty per team per turn
    })),
    turn: { team: 0, player: 0, throwsLeft: 1 },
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
        if (s.settings.konterwurf) s.teams[1 - T].konter = true;
      } else {
        s.phase = 'missed';
        s.events.push({ type: 'miss', team: T });
      }
      break;
    case 'sip':
      if (s.phase === 'race' && action.team === T) drink(s, T, action.n ?? 1);
      else if (s.phase === 'flight' && action.team === T) penalize(s, T);
      break;
    case 'stopp':
      if (s.phase !== 'race') break;
      s.phase = 'stopp';
      s.events.push({ type: 'stopp', team: 1 - T });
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
  if (unfinished(team).length === 0) {
    s.phase = 'over';
    s.winner = t;
    s.events.push({ type: 'win', team: t });
  }
}

function penalize(s, t) {
  const extra = PENALTY_BEER[s.settings.penalty];
  const team = s.teams[t];
  if (!extra || team.penalized) return;
  team.penalized = true;
  for (const i of unfinished(team)) team.beers[i] = Math.min(1, team.beers[i] + extra);
  s.events.push({ type: 'penalty', team: t, amount: extra });
}

function advance(s) {
  s.phase = 'aim';
  if (s.turn.throwsLeft > 1) {
    s.turn.throwsLeft--;
    return;
  }
  const t = 1 - s.turn.team;
  const team = s.teams[t];
  const n = team.beers.length;
  let p = team.next;
  while (team.beers[p] <= 0) p = (p + 1) % n; // finished players stop throwing
  team.next = (p + 1) % n;
  s.turn = { team: t, player: p, throwsLeft: team.konter ? 2 : 1 };
  team.konter = false;
  for (const tm of s.teams) tm.penalized = false;
}

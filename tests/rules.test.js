import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, newMatch, parseSettings, reduce, PRESSES_PER_LITRE } from '../src/rules.js';

const play = (s, ...actions) => actions.reduce(reduce, s);
const match = (over = {}) => newMatch({ ...DEFAULT_SETTINGS, ...over }, ['human', 'human']);
const pressesFor = (beerSize) => Math.ceil(PRESSES_PER_LITRE * beerSize);

describe('turn flow', () => {
  it('a miss passes the turn to the other team', () => {
    const s = play(match(), { type: 'throw' }, { type: 'resolved', hit: false });
    expect(s.phase).toBe('missed');
    const n = reduce(s, { type: 'next' });
    expect(n.phase).toBe('aim');
    expect(n.turn).toEqual({ team: 1, player: 0 });
  });

  it('a hit starts the race, Stopp ends it, then the other team throws', () => {
    let s = play(match(), { type: 'throw' }, { type: 'resolved', hit: true });
    expect(s.phase).toBe('race');
    s = play(s, { type: 'stopp' });
    expect(s.phase).toBe('stopp');
    expect(s.events).toEqual([{ type: 'stopp', team: 1 }]);
    expect(reduce(s, { type: 'next' }).turn.team).toBe(1);
  });

  it('players on a team take turns throwing', () => {
    const turn = (s) => play(s, { type: 'throw' }, { type: 'resolved', hit: false }, { type: 'next' });
    let s = match({ teamSize: 3 });
    const throwers = [];
    for (let i = 0; i < 6; i++) { throwers.push(`${s.turn.team}:${s.turn.player}`); s = turn(s); }
    expect(throwers).toEqual(['0:0', '1:0', '0:1', '1:1', '0:2', '1:2']);
  });

  it('actions out of phase change nothing', () => {
    const s = match();
    expect(reduce(s, { type: 'stopp' }).phase).toBe('aim');
    expect(reduce(s, { type: 'resolved', hit: true }).phase).toBe('aim');
    expect(reduce(s, { type: 'next' }).turn.team).toBe(0);
  });
});

describe('drinking', () => {
  it('only drinks during the own race, and the whole team drinks by default', () => {
    let s = play(match(), { type: 'throw' }, { type: 'sip', team: 0, n: 9 });
    expect(s.teams[0].beers).toEqual([1, 1]);
    expect(s.events).toEqual([]);
    s = play(s, { type: 'resolved', hit: true }, { type: 'sip', team: 0, n: 9 });
    expect(s.teams[0].beers[0]).toBeCloseTo(0.9);
    expect(s.teams[0].beers[1]).toBeCloseTo(0.9);
    s = reduce(s, { type: 'sip', team: 1, n: 9 });
    expect(s.teams[1].beers).toEqual([1, 1]);
  });

  it('with thrower-only drinking, teammates keep their beer', () => {
    const s = play(match({ drinkers: 'thrower' }), { type: 'throw' }, { type: 'resolved', hit: true }, { type: 'sip', team: 0, n: 9 });
    expect(s.teams[0].beers[1]).toBe(1);
    expect(s.teams[0].beers[0]).toBeLessThan(1);
  });

  it('without Rückwurf, emptying every beer of a team wins the match at once', () => {
    const s = play(match({ teamSize: 1, rueckwurf: false }), { type: 'throw' }, { type: 'resolved', hit: true }, { type: 'sip', team: 0, n: pressesFor(0.5) });
    expect(s.phase).toBe('over');
    expect(s.winner).toBe(0);
    expect(s.events.map((e) => e.type)).toEqual(['finished', 'win']);
  });

  it('players who finished stop throwing', () => {
    let s = play(match({ drinkers: 'thrower', teamSize: 2 }), { type: 'throw' }, { type: 'resolved', hit: true },
      { type: 'sip', team: 0, n: pressesFor(0.5) }, { type: 'stopp' }, { type: 'next' });
    expect(s.teams[0].beers[0]).toBe(0);
    s = play(s, { type: 'throw' }, { type: 'resolved', hit: false }, { type: 'next' });
    expect(s.turn).toMatchObject({ team: 0, player: 1 });
    s = play(s, { type: 'throw' }, { type: 'resolved', hit: false }, { type: 'next' },
      { type: 'throw' }, { type: 'resolved', hit: false }, { type: 'next' });
    expect(s.turn).toMatchObject({ team: 0, player: 1 });
  });
});

describe('Rückwurf', () => {
  const hit = [{ type: 'throw' }, { type: 'resolved', hit: true }];
  const miss = [{ type: 'throw' }, { type: 'resolved', hit: false }];
  const empty = (team) => ({ type: 'sip', team, n: pressesFor(0.5) });
  // Team 0 throws first, hits and empties its beer.
  const team0Finishes = () => play(match({ teamSize: 1 }), ...hit, empty(0));

  it('when the team that threw first empties its beers, the other team gets one last throw', () => {
    const s = team0Finishes();
    expect(s.phase).toBe('aim');
    expect(s.finisher).toBe(0);
    expect(s.winner).toBe(null);
    expect(s.turn).toEqual({ team: 1, player: 0, final: true });
    expect(s.events.map((e) => e.type)).toEqual(['finished', 'rueckwurf']);
    expect(s.events[1].team).toBe(1);
  });

  it('the team that threw first gets the last throw when the other team finishes', () => {
    const s = play(match({ teamSize: 1 }), ...miss, { type: 'next' }, ...hit, empty(1));
    expect(s.finisher).toBe(1);
    expect(s.turn).toEqual({ team: 0, player: 0, final: true });
  });

  it('a missed last throw loses', () => {
    const s = play(team0Finishes(), ...miss);
    expect(s.phase).toBe('over');
    expect(s.winner).toBe(0);
  });

  it('a hit last throw races, and Stopp still loses', () => {
    let s = play(team0Finishes(), ...hit, { type: 'sip', team: 1, n: 9 });
    expect(s.phase).toBe('race');
    expect(s.teams[1].beers[0]).toBeLessThan(1);
    s = reduce(s, { type: 'stopp' });
    expect(s.phase).toBe('over');
    expect(s.winner).toBe(0);
  });

  it('emptying every beer in the last race is a draw', () => {
    const s = play(team0Finishes(), ...hit, empty(1));
    expect(s.phase).toBe('over');
    expect(s.winner).toBe(null);
    expect(s.events.map((e) => e.type)).toEqual(['finished', 'draw']);
  });

  it('a last throw goes to the next player who still has beer', () => {
    // Thrower-only drinking: Blue's first player empties early, then Red empties both beers.
    let s = play(match({ teamSize: 2, drinkers: 'thrower' }), ...hit, empty(0), { type: 'stopp' }, { type: 'next' },
      ...hit, empty(1), { type: 'stopp' }, { type: 'next' }, ...miss, { type: 'next' });
    expect(s.turn).toEqual({ team: 1, player: 1 });
    s = play(s, ...hit, empty(1));
    expect(s.teams[0].beers).toEqual([0, 1]);
    expect(s.finisher).toBe(1);
    expect(s.turn).toEqual({ team: 0, player: 1, final: true });
  });
});

describe('house rules', () => {
  it('parseSettings keeps known values and drops the rest', () => {
    expect(parseSettings({ teamSize: 3, beerSize: 2, penalty: 'mild', konterwurf: true })).toEqual({ ...DEFAULT_SETTINGS, teamSize: 3 });
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
  });
});

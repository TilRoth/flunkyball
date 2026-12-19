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
    expect(n.turn).toEqual({ team: 1, player: 0, throwsLeft: 1 });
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
    let s = play(match(), { type: 'throw' }, { type: 'resolved', hit: true }, { type: 'sip', team: 0, n: 9 });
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

  it('emptying every beer of a team wins the match', () => {
    const s = play(match({ teamSize: 1 }), { type: 'throw' }, { type: 'resolved', hit: true }, { type: 'sip', team: 0, n: pressesFor(0.5) });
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

describe('house rules', () => {
  it('Frühtrinken while the ball flies adds beer once per turn', () => {
    let s = play(match({ penalty: 'mild' }), { type: 'throw' }, { type: 'resolved', hit: true }, { type: 'sip', team: 0, n: 18 },
      { type: 'stopp' }, { type: 'next' }, { type: 'throw' }, { type: 'resolved', hit: false }, { type: 'next' }, { type: 'throw' });
    const before = s.teams[0].beers[0];
    s = reduce(s, { type: 'sip', team: 0 });
    expect(s.events).toEqual([{ type: 'penalty', team: 0, amount: 0.1 }]);
    expect(s.teams[0].beers[0]).toBeCloseTo(before + 0.1);
    s = reduce(s, { type: 'sip', team: 0 });
    expect(s.teams[0].beers[0]).toBeCloseTo(before + 0.1);
  });

  it('no penalty when penalties are off, and a full beer never overflows', () => {
    const s = play(match({ penalty: 'off' }), { type: 'throw' }, { type: 'sip', team: 0 });
    expect(s.events).toEqual([]);
    const strict = play(match({ penalty: 'strict' }), { type: 'throw' }, { type: 'sip', team: 0 });
    expect(strict.teams[0].beers).toEqual([1, 1]);
  });

  it('Konterwurf gives the team that was hit two throws', () => {
    let s = play(match({ konterwurf: true }), { type: 'throw' }, { type: 'resolved', hit: true }, { type: 'stopp' }, { type: 'next' });
    expect(s.turn).toEqual({ team: 1, player: 0, throwsLeft: 2 });
    s = play(s, { type: 'throw' }, { type: 'resolved', hit: false }, { type: 'next' });
    expect(s.turn).toEqual({ team: 1, player: 0, throwsLeft: 1 });
    s = play(s, { type: 'throw' }, { type: 'resolved', hit: false }, { type: 'next' });
    expect(s.turn.team).toBe(0);
  });

  it('parseSettings keeps known values and drops the rest', () => {
    expect(parseSettings({ teamSize: 3, penalty: 'brutal', konterwurf: true })).toEqual({ ...DEFAULT_SETTINGS, teamSize: 3, konterwurf: true });
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
  });
});

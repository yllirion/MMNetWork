import test from 'node:test';
import assert from 'node:assert/strict';
import { apply } from '../core/engine.js';
import { volleyBreakdown } from '../core/attack.js';
import { game, mech, playWith } from './helpers.js';

test('SHARPSHOOTER makes one automatic replacement per ballistic weapon in an open volley', () => {
  const cases = [
    // weapon, distance, rolled faces, effective faces, miss
    ['ac5', 4, [2, 1], [2, 0], false],
    ['ac5', 4, [1, 1], [0, 1], true],
    ['ac5', 2, [0, 0], [3, 0], false],
    ['lppc', 7, [2], [0], false],
    ['gauss', 4, [2, 2], [2, 0], false],
    ['fist', 1, [0], [0], false],
  ];
  const s = playWith(game([mech('a', 1, 'medium', 4, 8, { weapons: cases.map(c => c[0]) }),
    mech('b', 2, 'medium', 8, 8)]), apply, 1, 'a', []);
  const source = s.skills.track.includes(20) ? s.skills.track : s.skills.deck;
  const i = source.indexOf(20);
  [source[i], s.skills.track[0]] = [s.skills.track[0], source[i]];
  s.activation.initialEvade = 2;
  s.activation.attack = { attackerId: 'a', targetId: 'b', ams: {}, shots: cases.map(([type, dist, ballistic], i) => ({
    wid: 'w' + i, dist, fireHexes: 0, rolls: type === 'lppc' ? { ballistic, energy: [0] } : { ballistic },
  })) };
  const bought = apply(s, { player: 1, type: 'BUY_SKILL', pos: 0 });
  assert.ok(bought.ok, bought.error);
  const state = bought.state;
  const results = volleyBreakdown(state).results;
  for (const [i, [, , raw, effective, miss]] of cases.entries()) {
    assert.deepEqual(results[i].ev.faces.ballistic, effective);
    assert.equal(results[i].ev.miss, miss);
    assert.deepEqual(state.activation.attack.shots[i].rolls.ballistic, raw);
  }
  assert.equal(results[1].ev.missIndex, 1); // the other mark still causes a miss after the replacement
  assert.equal(results[3].dmg, 1); // PPC retains its energy die
  assert.equal(results[4].unblockable, 1);
  state.weather.current = 'perfectVisibility';
  const weatherResult = volleyBreakdown(state).results[1];
  assert.equal(weatherResult.ev.miss, false);
  assert.equal(weatherResult.ev.missIndex, -1);
  assert.deepEqual(weatherResult.ev.faces.ballistic, [1, 0]);
  const finished = apply(state, { player: 1, type: 'RESOLVE_ATTACK' });
  assert.ok(finished.ok, finished.error);
  assert.deepEqual(finished.events.filter(e => e.type === 'attack')[1].faces, weatherResult.ev.faces);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { apply } from '../core/engine.js';
import { game, mech, playWith } from './helpers.js';

test('FORTRESS repairs exactly one chosen damage or crit and discards the purchased copy', () => {
  const s = playWith(game([mech('a', 1, 'medium', 4, 8), mech('b', 2, 'medium', 8, 8)]), apply, 1, 'a', []);
  const source = s.skills.track.includes(14) ? s.skills.track : s.skills.deck;
  const index = source.indexOf(14);
  [source[index], s.skills.track[0]] = [s.skills.track[0], source[index]];
  s.activation.initialEvade = 2;
  const repair = (state, system, player = 1) => apply(state, { type: 'REPAIR_FORTRESS', system, player });
  s.mechs.a.damage = 2;
  assert.equal(repair(s, 'hit').ok, false);
  const bought = apply(s, { type: 'BUY_SKILL', pos: 0, player: 1 });
  assert.ok(bought.ok, bought.error);
  const state = bought.state;
  assert.equal(repair(state, 'armor').ok, false);
  assert.equal(repair(state, 'hit', 2).ok, false);
  assert.equal(repair(state, 'overheat').ok, false);
  state.mechs.a.crits = { armor: 2, control: 2, cooling: 2 };
  for (const system of ['hit', 'armor', 'control', 'cooling']) {
    const r = repair(state, system);
    assert.ok(r.ok, r.error);
    const m = r.state.mechs.a;
    assert.equal(m.damage, system === 'hit' ? 1 : 2);
    for (const [key, level] of Object.entries(m.crits)) assert.equal(level, key === system ? 1 : 2);
    assert.deepEqual(r.state.hands[1], []);
    assert.deepEqual(r.state.skills.discard, [14]);
    assert.equal(repair(r.state, system).ok, false);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { apply } from '../core/engine.js';
import { volleyBreakdown } from '../core/attack.js';
import { game, mech, playWith } from './helpers.js';

function setup() {
  const s = playWith(game([
    mech('a', 1, 'medium', 5, 8, { weapons: ['plasma_s'], equipment: { ga: 1 } }),
    mech('b', 2, 'medium', 6, 8),
  ]), apply, 1, 'a', ['laser', 'laser']);
  const source = s.skills.track.includes(18) ? s.skills.track : s.skills.deck;
  const index = source.indexOf(18);
  [source[index], s.skills.track[0]] = [s.skills.track[0], source[index]];
  s.holdAttack = true;
  s.activation.initialEvade = 2;
  return s;
}

function act(s, type, fields = {}) {
  const r = apply(s, { player: 1, type, ...fields });
  assert.ok(r.ok, r.error);
  return r;
}

test('LUXOR applies to the initial roll, an open volley and correction rolls', () => {
  for (const buyBefore of [true, false]) {
    let s = setup();
    if (buyBefore) s = act(s, 'BUY_SKILL', { pos: 0 }).state;
    s.rngState = 4; // first die is the three-heat face
    s = act(s, 'FIRE', { weaponId: 'w0', targetId: 'b', pipIds: ['d0'] }).state;
    assert.equal(volleyBreakdown(s).dmg, buyBefore ? 2 : 3);
    if (!buyBefore) s = act(s, 'BUY_SKILL', { pos: 0 }).state;
    assert.equal(volleyBreakdown(s).dmg, 2);
    s.rngState = 4;
    s = act(s, 'CORRECT', { mode: 'reroll', group: 'energy', index: 0, pipIds: ['d1'] }).state;
    const r = act(s, 'RESOLVE_ATTACK');
    const shot = r.events.find(e => e.type === 'attack');
    assert.deepEqual(shot.rolls.energy, [2]);
    assert.deepEqual(shot.faces.energy, [4]);
    assert.equal(shot.damage, 2);
    assert.equal(r.state.activation.heat.weapons, 2);
  }
});

test('GA uses the same energy weapon die; LUXOR expires with the activation', () => {
  let s = act(setup(), 'BUY_SKILL', { pos: 0 }).state;
  s.rngState = 4;
  const r = act(s, 'USE_GA', { radius: 1 });
  assert.equal(r.state.activation.heat.equipment, 2);
  s = act(r.state, 'END_ACTIVATION').state;
  assert.ok(s.skills.discard.includes(18));
  s = playWith(s, apply, 2, 'b', []);
  assert.ok(!s.activation.luxor);
});

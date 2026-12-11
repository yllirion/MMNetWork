import test from 'node:test';
import assert from 'node:assert/strict';
import { apply } from '../core/engine.js';
import { applyDamageFaces, destroyMech } from '../core/damage.js';
import { victoryPoints } from '../core/state.js';
import { makeRng } from '../core/rng.js';
import { game, mech, playWith } from './helpers.js';

function setup() {
  const s = playWith(game([
    mech('a', 1, 'medium', 4, 8, { weapons: ['ac2'] }),
    mech('b', 2, 'medium', 8, 8), mech('c', 2, 'heavy', 3, 4),
  ]), apply, 1, 'a', ['ballistic']);
  for (const [pos, card] of [[0, 15], [1, 16]]) {
    const source = s.skills.track.includes(card) ? s.skills.track : s.skills.deck;
    const i = source.indexOf(card);
    [source[i], s.skills.track[pos]] = [s.skills.track[pos], source[i]];
  }
  s.activation.initialEvade = 5;
  return s;
}
function action(s, type, fields) {
  const r = apply(s, { player: s.turn.player, type, ...fields });
  assert.ok(r.ok, r.error);
  return r.state;
}

test('buy MARK during a shot, choose any active enemy, then play the other copy', () => {
  let s = setup();
  s.holdAttack = true;
  s = action(s, 'FIRE', { targetId: 'b', weaponId: 'w0', pipIds: ['d0'] });
  const attack = s.activation.attack;
  assert.ok(attack);
  s = action(s, 'BUY_SKILL', { pos: 0 });
  assert.deepEqual(s.pending.options, ['b', 'c']);
  assert.equal(apply(s, { player: 2, type: 'RESOLVE_DECISION', choice: 'c' }).ok, false);
  assert.equal(apply(s, { player: 1, type: 'RESOLVE_DECISION', choice: 'a' }).ok, false);
  s = action(s, 'RESOLVE_DECISION', { choice: 'c' });
  assert.deepEqual(s.activation.attack, attack);
  s = action(s, 'BUY_SKILL', { pos: 1 });
  assert.equal(s.mark.targetId, 'c');
  s = action(s, 'RESOLVE_DECISION', { choice: 'b' });
  assert.deepEqual(s.mark, { targetId: 'b', card: 16 });
  assert.deepEqual(s.hands[1], []);
  assert.deepEqual(s.skills.discard, [15]);
});

test('MARK adds one VP on first casualty and releases the card once', () => {
  for (const disableFirst of [true, false]) {
    let s = action(setup(), 'BUY_SKILL', { pos: 0 });
    s = action(s, 'RESOLVE_DECISION', { choice: 'b' });
    s = action(s, 'END_ACTIVATION', {});
    const events = [], rng = makeRng(1);
    if (disableFirst) applyDamageFaces(s, rng, events, s.mechs.b, [2, 2, 2]);
    destroyMech(s, rng, events, s.mechs.b, { detonate: false });
    assert.equal(victoryPoints(s, 1), 3);
    assert.deepEqual(events.filter(e => e.vp).map(e => e.vp), [{ player: 1, points: 3, mark: true }]);
    assert.equal(s.skills.discard.filter(c => c === 15).length, 1);
    assert.equal(s.mark, undefined);
  }
});

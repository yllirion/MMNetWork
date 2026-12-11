import test from 'node:test';
import assert from 'node:assert/strict';
import { apply } from '../core/engine.js';
import { volleyBreakdown } from '../core/attack.js';
import { game, mech, playWith } from './helpers.js';

test('SURE STRIKE replaces missile faces before defense and removes only their LRM turn points', () => {
  for (const [weapon, distance, raw, original] of [
    ['lrm20', 6, [0, 2, 4, 5], 5],
    ['srm6', 3, [0, 2, 5], 3],
    ['srm6', 2, [0, 2, 5], 5],
  ]) {
    let s = playWith(game([
      mech('a', 1, 'medium', 4, 8, { weapons: [weapon] }),
      mech('b', 2, 'medium', 4 + distance, 8),
    ]), apply, 1, 'a', ['missile']);
    const source = s.skills.track.includes(19) ? s.skills.track : s.skills.deck;
    const i = source.indexOf(19);
    [source[i], s.skills.track[0]] = [s.skills.track[0], source[i]];
    s.activation.initialEvade = 2;
    const act = (type, fields) => {
      const r = apply(s, { player: 1, type, ...fields });
      assert.ok(r.ok, r.error);
      s = r.state;
      return r.events;
    };
    act('BUY_SKILL', { pos: 0 });
    act('FIRE', { weaponId: 'w0', targetId: 'b', pipIds: ['d0'] });
    s.activation.attack.shots[0].rolls.missile = raw;
    s.mechs.b.evade = 2;
    const toggle = selected => act('SELECT_SHOT_SKILL', { pos: 0, selected });
    toggle(true);
    const preview = volleyBreakdown(s);
    const expected = raw.map(f => f === 5 ? 2 : 1);
    assert.deepEqual(preview.results[0].ev.rolls.missile.map(f => f.dmg), expected);
    assert.equal(preview.turns, 0);
    assert.equal(preview.dmg, expected.reduce((a, b) => a + b) - (distance === 2 ? 1 : 2));
    toggle(false);
    assert.equal(volleyBreakdown(s).raw, original);
    assert.equal(volleyBreakdown(s).turns, weapon === 'lrm20' ? 1 : 0);
    toggle(true);
    const events = act('RESOLVE_ATTACK');
    const hit = events.find(e => e.type === 'attack');
    assert.deepEqual(hit.faces, preview.results[0].ev.faces);
    assert.equal(hit.damage, preview.raw);
    assert.equal(s.skills.discard.includes(19), true);
    assert.deepEqual(s.hands[1], []);
    assert.ok(!s.turnQueue && s.pending?.type !== 'TURN_TARGET');
  }
});

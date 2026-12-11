import test from 'node:test';
import assert from 'node:assert/strict';
import { apply } from '../core/engine.js';
import { shotPreview, volleyBreakdown } from '../core/attack.js';
import { WEAPONS } from '../core/data/weapons.js';
import { game, mech, playWith, at } from './helpers.js';

function setup() {
  const s = playWith(game([
    mech('a', 1, 'medium', 3, 8, { weapons: ['srm2', 'lrm5'] }), mech('b', 2, 'medium', 6, 8),
  ]), apply, 1, 'a', ['missile']);
  const source = s.skills.track.includes(21) ? s.skills.track : s.skills.deck;
  const i = source.indexOf(21);
  [source[i], s.skills.track[0]] = [s.skills.track[0], source[i]];
  s.activation.initialEvade = 2;
  s.holdAttack = true;
  return s;
}
function action(s, type, fields) {
  const r = apply(s, { player: 1, type, ...fields });
  assert.ok(r.ok, r.error);
  return r.state;
}

test('R RANGE choice changes only missile bands and shifts their limit before BLIND', () => {
  const bought = action(setup(), 'BUY_SKILL', { pos: 0 });
  for (const [player, choice] of [[2, '+1'], [1, '0']]) {
    assert.equal(apply(bought, { player, type: 'RESOLVE_DECISION', choice }).ok, false);
  }
  for (const mode of bought.pending.options) {
    const s = action(bought, 'RESOLVE_DECISION', { choice: mode });
    const shift = Number(mode);
    for (const blind of [0, 1, 4]) {
      s.mechs.a.blind = blind;
      for (let d = 1; d <= 11; d++) {
        s.mechs.b.pos = at(3 + d, 8);
        for (const [i, id] of ['srm2', 'lrm5'].entries()) {
          const preview = shotPreview(s, s.mechs.a, s.mechs.b, WEAPONS[id]);
          const max = Math.max(1, 9 + shift - 2 * blind);
          const allowed = d <= max && (i === 0 ? d >= 1 + shift && d <= 5 + shift : d >= 6 + shift);
          assert.equal(preview.maxRange, max);
          assert.equal(preview.ok, allowed);
          if (allowed) assert.equal(preview.band, i === 1 ? 'long' : d <= 2 + shift ? 'short' : 'medium');
          assert.equal(apply(s, { player: 1, type: 'FIRE', weaponId: 'w' + i, targetId: 'b', pipIds: ['d0'] }).ok, allowed);
        }
      }
    }
  }
});

test('shifted SRM band controls the special damage face and both evade discounts', () => {
  for (const [mode, dist, damage] of [['+1', 3, 2], ['-1', 2, 0]]) {
    let s = action(setup(), 'BUY_SKILL', { pos: 0 });
    s = action(s, 'RESOLVE_DECISION', { choice: mode });
    s.mechs.b.pos = at(3 + dist, 8);
    s.mechs.b.evade = 1;
    s.mechs.b.virtualEvade = 1;
    s = action(s, 'FIRE', { weaponId: 'w0', targetId: 'b', pipIds: ['d0'] });
    s.activation.attack.shots[0].rolls.missile = [2];
    const v = volleyBreakdown(s);
    assert.equal(v.results[0].evFlat, damage ? 0 : 2);
    assert.equal(v.dmg, damage);
    const result = apply(s, { player: 1, type: 'RESOLVE_ATTACK' });
    assert.ok(result.ok, result.error);
    assert.equal(result.events.find(e => e.type === 'attack').damage, damage);
  }
});

test('buying R RANGE during correction preserves the range of the shot already fired', () => {
  let s = action(setup(), 'FIRE', { weaponId: 'w0', targetId: 'b', pipIds: ['d0'] });
  s.activation.attack.shots[0].rolls.missile = [2];
  s = action(s, 'BUY_SKILL', { pos: 0 });
  s = action(s, 'RESOLVE_DECISION', { choice: '+1' });
  assert.equal(volleyBreakdown(s).raw, 0);
  assert.equal(shotPreview(s, s.mechs.a, s.mechs.b, WEAPONS.srm2).band, 'short');
  s = action(s, 'RESOLVE_ATTACK', {});
  s = action(s, 'END_ACTIVATION', {});
  assert.ok(s.skills.discard.includes(21));
  s = playWith(s, apply, 2, 'b', []);
  assert.equal(s.activation.rangeShift, undefined);
});

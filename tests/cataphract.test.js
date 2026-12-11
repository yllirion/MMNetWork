import test from 'node:test';
import assert from 'node:assert/strict';
import { apply } from '../core/engine.js';
import { shotPreview } from '../core/attack.js';
import { WEAPONS } from '../core/data/weapons.js';
import { game, mech, playWith } from './helpers.js';

test('CATAPHRACT spends original dice for armor until the next activation of the buyer', () => {
  let s = playWith(game([mech('a', 1, 'medium', 5, 8, { armorClass: 0 }),
    mech('b', 2, 'medium', 8, 8, { facing: 3, weapons: ['ac2'] })]), apply, 1, 'a', ['move', 'jumpjet', 'laser']);
  const act = (type, fields = {}) => {
    const r = apply(s, { type, player: s.turn.player, ...fields });
    assert.ok(r.ok, r.error);
    s = r.state;
    return r.events;
  };
  const conversion = { kind: 'cataphract', pipIds: ['d0', 'd1'], to: 'armor' };
  assert.equal(apply(s, { type: 'CONVERT', player: 1, ...conversion }).ok, false);
  s.activation.initialEvade = 2;
  s.skills.track[0] = 11;
  act('BUY_SKILL', { pos: 0 });
  act('CONVERT', conversion);
  assert.equal(s.activation.pool.filter(p => p.spent && p.usedForArmor).length, 2);
  assert.equal(apply(s, { type: 'CONVERT', player: 1, ...conversion }).ok, false);
  s.activation.pool[2].origin = 'converted';
  assert.equal(apply(s, { type: 'CONVERT', player: 1, ...conversion, pipIds: ['d2'] }).ok, false);
  act('END_ACTIVATION');
  s = playWith(s, apply, 2, 'b', ['ballistic']);
  assert.equal(s.mechs.a.cataphractArmor, 2);
  const preview = shotPreview(s, s.mechs.b, s.mechs.a, WEAPONS.ac2);
  assert.equal(preview.armor.total, 2);
  s.holdAttack = true;
  act('FIRE', { weaponId: 'w0', targetId: 'a', pipIds: ['d0'] });
  s.activation.attack.shots[0].rolls.ballistic = [3]; // one damage against the bonus armor
  const events = act('RESOLVE_ATTACK');
  assert.equal(events.find(e => e.type === 'armor').bonusArmor, 2);
  assert.equal(s.mechs.a.cataphractArmor, 2);
  act('END_ACTIVATION');
  act('ACTIVATE', { mechId: 'a' });
  assert.equal(s.mechs.a.cataphractArmor, 0);
});

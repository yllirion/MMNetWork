import test from 'node:test';
import assert from 'node:assert/strict';
import { apply } from '../core/engine.js';
import { at, game, mech, playWith } from './helpers.js';

function setup() {
  const s = playWith(game([
    mech('a', 1, 'medium', 5, 8, { speed: 'X', weapons: ['fist', 'ac2', 'ac2'], equipment: { jumpjets: 2 } }),
    mech('b', 2, 'medium', 6, 8),
  ]), apply, 1, 'a', ['ballistic', 'ballistic', 'jumpjet', 'jumpjet']);
  s.holdAttack = true;
  return s;
}
const run = (s, type, fields = {}) => apply(s, { player: 1, type, ...fields });

test('Leg charges exactly one extra action on the first step, turn, ram or melee strike', () => {
  for (const [type, fields, base] of [
    ['MOVE_STEP', { to: at(5, 9) }, 2], ['TURN', { turn: 1 }, 1],
    ['RAM', { targetId: 'b', extraActions: 1 }, 3], ['FIRE', { weaponId: 'w0', targetId: 'b' }, 1],
  ]) {
    const s = setup();
    s.mechs.a.legCard = 9;
    s.activation.movePips = base;
    assert.equal(run(s, type, fields).ok, false, type);
    assert.equal(s.mechs.a.legCard, 9);
    s.activation.movePips++;
    const r = run(s, type, fields);
    assert.ok(r.ok, r.error);
    assert.equal(r.state.activation.moveSpent, base + 1);
    assert.equal(r.state.mechs.a.legCard, undefined);
    assert.ok(r.state.skills.discard.includes(9));
  }
});

test('Cockpit gives one armor bonus for the entire volley and expires even on a miss', () => {
  for (const face of [1, 3]) {
    const s = setup();
    s.mechs.a.cockpitCard = 10;
    s.mechs.b.pos = at(9, 8);
    const r = run(s, 'FIRE', { targetId: 'b', weapons: [
      { weaponId: 'w1', pipIds: ['d0'] }, { weaponId: 'w2', pipIds: ['d1'] },
    ] });
    assert.ok(r.ok, r.error);
    for (const shot of r.state.activation.attack.shots) shot.rolls.ballistic = [face];
    const end = run(r.state, 'RESOLVE_ATTACK');
    assert.ok(end.ok, end.error);
    assert.equal(end.state.mechs.a.cockpitCard, undefined);
    assert.ok(end.state.skills.discard.includes(10));
    const armor = end.events.filter(e => e.type === 'armor');
    assert.deepEqual(armor.map(e => e.bonusArmor), face === 3 ? [1] : []);
  }
});

test('a jump keeps Leg, while a jump ram spends one movement action in addition to its jets', () => {
  const s = setup();
  s.mechs.a.legCard = 9;
  const jump = run(s, 'JUMP', { to: s.mechs.a.pos, pipIds: ['d2'] });
  assert.ok(jump.ok, jump.error);
  assert.equal(jump.state.mechs.a.legCard, 9);
  s.mechs.b.cls = 'light';
  const fields = { via: 'jump', targetId: 'b', pipIds: ['d2', 'd3'] };
  assert.equal(run(s, 'RAM', fields).ok, false);
  s.activation.movePips++;
  const ram = run(s, 'RAM', fields);
  assert.ok(ram.ok, ram.error);
  assert.equal(ram.state.activation.moveSpent, 1);
  assert.equal(ram.state.mechs.a.legCard, undefined);
});

test('Cockpit protects an enemy mine against one blockable damage', () => {
  const s = setup();
  s.mechs.a.cockpitCard = 10;
  s.mines.m1 = { id: 'm1', owner: 2, pos: at(6, 9), activated: false };
  const r = run(s, 'FIRE', { targetMineId: 'm1', weaponId: 'w1', pipIds: ['d0'] });
  assert.ok(r.ok, r.error);
  r.state.activation.attack.shots[0].rolls.ballistic = [3];
  const end = run(r.state, 'RESOLVE_ATTACK');
  assert.ok(end.ok, end.error);
  assert.ok(end.state.mines.m1);
  assert.equal(end.state.mechs.a.cockpitCard, undefined);
});

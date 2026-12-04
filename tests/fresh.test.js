import test from 'node:test';
import assert from 'node:assert/strict';
import { apply } from '../core/engine.js';
import { at, game, mech, playWith } from './helpers.js';

function setup() {
  const s = playWith(game([
    mech('a', 1, 'medium', 5, 8, { weapons: ['laser_s'], equipment: { jumpjets: 1 } }),
    mech('b', 2, 'medium', 9, 8, { facing: 3 }),
  ], { map: { terrain: [{ col: 6, row: 8, type: 'fire' }] } }), apply, 1, 'a', ['laser', 'jumpjet', 'move']);
  s.holdAttack = true;
  s.activation.initialEvade = 2;
  for (const [slot, number] of [[0, 7], [1, 6]]) {
    const source = s.skills.track.includes(number) ? s.skills.track : s.skills.deck;
    const index = source.indexOf(number);
    [source[index], s.skills.track[slot]] = [s.skills.track[slot], source[index]];
  }
  return s;
}

function action(s, type, fields = {}) {
  const r = apply(s, { player: 1, type, ...fields });
  assert.ok(r.ok, r.error);
  return r.state;
}

test('FRESH immediately removes one overheat or grants a cooling token', () => {
  for (const overheat of [0, 1, 3]) {
    const s = setup();
    s.mechs.a.overheat = overheat;
    const after = action(s, 'BUY_SKILL', { pos: 0 });
    assert.equal(after.mechs.a.overheat, Math.max(0, overheat - 1));
    assert.equal(after.mechs.a.coolingTokens, overheat === 0 ? 1 : 0);
    assert.equal(after.activation.readySkills?.[0], undefined);
  }
});

test('the attacker can buy immediate and selectable skills during the same shot', () => {
  let s = setup();
  s.activation.initialEvade = 5;
  s = action(s, 'FIRE', { weaponId: 'w0', targetId: 'b', pipIds: ['d0'] });
  const roll = s.activation.attack.shots;
  assert.equal(apply(s, { type: 'BUY_SKILL', player: 2, pos: 0 }).ok, false);
  s = action(s, 'BUY_SKILL', { pos: 0 });
  s = action(s, 'BUY_SKILL', { pos: 1 });
  assert.deepEqual(s.activation.attack.shots, roll);
  s = action(s, 'SELECT_SHOT_SKILL', { pos: 1, selected: true });
  s = action(s, 'RESOLVE_ATTACK');
  assert.equal(s.mechs.b.overheat, 1);
  assert.equal(s.mechs.a.coolingTokens, 1);
  assert.equal(s.activation.evadeSpent, 5);
});

test('walking or jumping into fire trades cooling for the fire overheat', () => {
  for (const type of ['MOVE_STEP', 'JUMP']) {
    let s = action(setup(), 'BUY_SKILL', { pos: 0 });
    if (type === 'MOVE_STEP') s = action(s, 'COMMIT_MOVE', { pipIds: ['d2'] });
    s = action(s, type, { to: at(6, 8), pipIds: ['d1'] });
    assert.equal(s.mechs.a.coolingTokens, 0);
    assert.equal(s.mechs.a.overheat, 0);
  }
});

test('cooling cancels one excess heat token and expires even without excess', () => {
  for (const extra of [0, 5, 7]) {
    const s = action(setup(), 'BUY_SKILL', { pos: 0 });
    s.activation.heat.weapons = extra;
    const r = apply(s, { type: 'END_ACTIVATION', player: 1 });
    assert.ok(r.ok, r.error);
    const heat = r.events.find(e => e.type === 'heat_control');
    assert.equal(heat.tokensAdded, Math.max(0, heat.generated - heat.capacity - 1));
    assert.equal(r.state.mechs.a.coolingTokens, 0);
  }
});

test('cooling can cancel overheat acquired after buying FRESH', () => {
  const s = action(setup(), 'BUY_SKILL', { pos: 0 });
  s.mechs.a.overheat = 2;
  s.activation.initialEvade = 0;
  assert.equal(action(s, 'END_ACTIVATION').mechs.a.overheat, 0);
});

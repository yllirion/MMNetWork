import test from 'node:test';
import assert from 'node:assert/strict';
import { apply } from '../core/engine.js';
import { game, mech, playWith } from './helpers.js';

const action = (s, type, fields = {}) => {
  const r = apply(s, { player: 1, type, ...fields });
  assert.ok(r.ok, r.error);
  return r.state;
};

function setup(card = 6) {
  const s = playWith(game([
    mech('a', 1, 'medium', 5, 8, { weapons: ['ac2'] }),
    mech('b', 2, 'medium', 9, 8, { facing: 3, weapons: ['ac2'] }),
  ], { map: { terrain: [{ col: 9, row: 8, type: 'rock' }] } }), apply, 1, 'a', ['ballistic']);
  s.activation.initialEvade = 2;
  // Put IGNIS in the cheapest slot without changing the deck composition.
  const source = s.skills.track.includes(card) ? s.skills.track : s.skills.deck;
  const i = source.indexOf(card);
  [source[i], s.skills.track[0]] = [s.skills.track[0], source[i]];
  return action(s, 'BUY_SKILL', { pos: 0 });
}

test('IGNIS stays ready until used on a hit, including a hit absorbed by armor', () => {
  const bought = setup();
  assert.equal(bought.activation.readySkills[0], 6);
  assert.equal(bought.mechs.b.overheat, 0);
  assert.equal(apply(bought, { player: 1, type: 'BUY_SKILL', pos: 0 }).ok, false);
  const shot = action(bought, 'FIRE', { weaponId: 'w0', targetId: 'b', pipIds: ['d0'] });
  const select = { type: 'SELECT_SHOT_SKILL', pos: 0, selected: true };
  assert.equal(apply(shot, { ...select, player: 2 }).ok, false);
  assert.equal(apply(shot, { ...select, player: 1, pos: 1 }).ok, false);
  const checked = action(shot, select.type, select);
  const unchecked = action(checked, select.type, { ...select, selected: false });
  for (const [start, face, used] of [[unchecked, 3, false], [checked, 1, false], [checked, 3, true]]) {
    const s = structuredClone(start);
    s.activation.attack.shots[0].rolls.ballistic = [face]; // 1 misses at medium range; 3 hits for 1
    const result = action(s, 'RESOLVE_ATTACK');
    assert.equal(result.mechs.b.overheat, used ? 1 : 0);
    assert.equal(result.mechs.b.damage, 0);
    assert.equal(result.hands[1].includes(6), !used);
    assert.equal(result.skills.discard.includes(6), used);
    assert.equal(result.activation.readySkills[0], used ? undefined : 6);
    const end = action(result, 'END_ACTIVATION');
    assert.equal(end.skills.discard.filter(c => c === 6).length, 1);
    assert.equal(end.skills.track.filter(c => c != null).length, 10);
  }
});

test('Target Arm Actuator transfers on hit, survives activation end and is discarded after the next attack', () => {
  let s = setup(8);
  const shot = action(s, 'FIRE', { weaponId: 'w0', targetId: 'b', pipIds: ['d0'] });
  const checked = action(shot, 'SELECT_SHOT_SKILL', { pos: 0, selected: true });
  checked.activation.attack.shots[0].rolls.ballistic = [1];
  assert.equal(action(checked, 'RESOLVE_ATTACK').activation.readySkills[0], 8);
  checked.activation.attack.shots[0].rolls.ballistic = [3];
  s = action(action(checked, 'RESOLVE_ATTACK'), 'END_ACTIVATION');
  assert.equal(s.mechs.b.arcCard, 8);
  assert.ok(!s.skills.discard.includes(8));
  s = playWith(s, apply, 2, 'b', ['ballistic']);
  const fire = { player: 2, targetId: 'a', weaponId: 'w0', pipIds: ['d0'] };
  s.mechs.b.facing = 2;
  assert.equal(apply(s, { type: 'FIRE', ...fire }).ok, false);
  assert.equal(s.mechs.b.arcCard, 8);
  s.mechs.b.facing = 3;
  s.holdAttack = true;
  s = action(s, 'FIRE', fire);
  s.activation.attack.shots[0].rolls.ballistic = [1];
  s = action(s, 'RESOLVE_ATTACK', { player: 2 });
  assert.equal(s.mechs.b.arcCard, undefined);
  assert.equal(s.skills.discard.filter(c => c === 8).length, 1);
});

for (const [card, slot] of [[9, 'legCard'], [10, 'cockpitCard']]) {
  test(`card ${card} transfers only on hit and stays on the mech after activation`, () => {
    const shot = action(setup(card), 'FIRE', { weaponId: 'w0', targetId: 'b', pipIds: ['d0'] });
    const checked = action(shot, 'SELECT_SHOT_SKILL', { pos: 0, selected: true });
    checked.activation.attack.shots[0].rolls.ballistic = [1];
    assert.equal(action(checked, 'RESOLVE_ATTACK').activation.readySkills[0], card);
    checked.activation.attack.shots[0].rolls.ballistic = [3];
    const end = action(action(checked, 'RESOLVE_ATTACK'), 'END_ACTIVATION');
    assert.equal(end.mechs.b[slot], card);
    assert.ok(!end.skills.discard.includes(card));
  });
}

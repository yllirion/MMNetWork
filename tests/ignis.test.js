import test from 'node:test';
import assert from 'node:assert/strict';
import { apply } from '../core/engine.js';
import { game, mech, playWith } from './helpers.js';

const action = (s, type, fields = {}) => {
  const r = apply(s, { player: 1, type, ...fields });
  assert.ok(r.ok, r.error);
  return r.state;
};

function setup() {
  const s = playWith(game([
    mech('a', 1, 'medium', 5, 8, { weapons: ['ac2'] }),
    mech('b', 2, 'medium', 9, 8, { facing: 3 }),
  ], { map: { terrain: [{ col: 9, row: 8, type: 'rock' }] } }), apply, 1, 'a', ['ballistic']);
  s.activation.initialEvade = 2;
  // Put IGNIS in the cheapest slot without changing the deck composition.
  const source = s.skills.track.includes(6) ? s.skills.track : s.skills.deck;
  const i = source.indexOf(6);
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

import test from 'node:test';
import assert from 'node:assert/strict';
import { apply } from '../core/engine.js';
import { anchorTax } from '../core/movement.js';
import { RULES } from '../core/rules.js';
import { neighbor } from '../core/hex.js';
import { game, mech, playWith } from './helpers.js';

const POOL = 8;
const ids = Array.from({ length: POOL }, (_, i) => `d${i}`);

// A medium mech with a big movement budget, ready to act (all `move` dice committed).
function moving(extra = {}) {
  let s = game([mech('a1', 1, 'medium', 5, 8, { speed: 'X', ...extra }), mech('b1', 2, 'medium', 13, 8)]);
  s = playWith(s, apply, 1, 'a1', Array(POOL).fill('move'));
  return apply(s, { type: 'COMMIT_MOVE', player: 1, pipIds: ids }).state;
}
const withFlag = (value, fn) => { const old = RULES.anchorStacks; RULES.anchorStacks = value; try { fn(); } finally { RULES.anchorStacks = old; } };

test('anchorTax: one extra action per token when anchors stack, flat +1 otherwise', () => {
  withFlag(true, () => assert.deepEqual([0, 1, 2, 3].map((anchor) => anchorTax({ anchor })), [0, 1, 2, 3]));
  withFlag(false, () => assert.deepEqual([0, 1, 2, 3].map((anchor) => anchorTax({ anchor })), [0, 1, 1, 1]));
});

test('anchor stacks: side-front step = (turn 1+n) + (step 1+n), virtual evade = 2+n', () => {
  withFlag(true, () => {
    const s = moving(); const pos = s.mechs.a1.pos;
    for (const n of [0, 1, 2, 3]) {
      const p = structuredClone(s); p.mechs.a1.anchor = n;
      assert.equal(apply(p, { type: 'MOVE_STEP', player: 1, to: neighbor(pos, 1) }).state.activation.moveSpent, 2 + 2 * n, `step, anchor ${n}`);
      assert.equal(apply(p, { type: 'MOVE_STEP', player: 1, to: neighbor(pos, 0) }).state.activation.moveSpent, 1 + n, `straight step, anchor ${n}`);
      assert.equal(apply(p, { type: 'VIRTUAL_EVADE', player: 1 }).state.activation.moveSpent, 2 + n, `virtual evade, anchor ${n}`);
      assert.equal(apply(p, { type: 'TURN', player: 1, turn: 1 }).state.activation.moveSpent, 1 + n, `turn in place, anchor ${n}`);
    }
  });
});

test('anchorStacks=false keeps the old flat +1', () => {
  withFlag(false, () => {
    const s = moving(); const pos = s.mechs.a1.pos;
    for (const n of [1, 2, 3]) {
      const p = structuredClone(s); p.mechs.a1.anchor = n;
      assert.equal(apply(p, { type: 'MOVE_STEP', player: 1, to: neighbor(pos, 1) }).state.activation.moveSpent, 4);
      assert.equal(apply(p, { type: 'VIRTUAL_EVADE', player: 1 }).state.activation.moveSpent, 3);
    }
  });
});

test('anchor stacks: a move-paid ram costs one extra action per token', () => {
  withFlag(true, () => {
    const mk = () => {
      let s = game([mech('a1', 1, 'assault', 6, 8, { weapons: ['sword'], speed: 'X' }), mech('b1', 2, 'light', 7, 8, { facing: 3 })]);
      s.turn = { rank: 4, player: 1 };
      s = playWith(s, apply, 1, 'a1', Array(POOL).fill('move'));
      return apply(s, { type: 'COMMIT_MOVE', player: 1, pipIds: ids }).state;
    };
    for (const n of [0, 1, 2]) {
      const p = mk(); p.mechs.a1.anchor = n;
      const r = apply(p, { type: 'RAM', player: 1, targetId: 'b1', extraActions: 0 });
      assert.ok(r.ok, r.error);
      assert.equal(r.state.activation.moveSpent, 2 + n, `ram, anchor ${n}`);
    }
    const tight = mk(); tight.mechs.a1.anchor = POOL;           // more tokens than the budget can pay for
    assert.equal(apply(tight, { type: 'RAM', player: 1, targetId: 'b1', extraActions: 0 }).ok, false);
  });
});

test('anchor tokens wear off one per own activation; the price follows the remaining count', () => {
  withFlag(true, () => {
    const s = moving(); s.mechs.a1.anchor = 3;
    const r = apply(s, { type: 'END_ACTIVATION', player: 1 });
    assert.ok(r.ok, r.error);
    assert.equal(r.state.mechs.a1.anchor, 2);
    assert.equal(anchorTax(r.state.mechs.a1), 2);
  });
});

test('anchor stacks: a melee weapon (sword, 2 actions) costs one extra action per token', () => {
  withFlag(true, () => {
    let s = game([mech('a1', 1, 'medium', 6, 8, { weapons: ['sword'], speed: 'X' }), mech('b1', 2, 'medium', 7, 8, { facing: 3, armorClass: 0 })]);
    s = playWith(s, apply, 1, 'a1', ['move', 'move', 'move', 'move', 'move', 'move', 'ballistic', 'ballistic']);
    s = apply(s, { type: 'COMMIT_MOVE', player: 1, pipIds: ['d0', 'd1', 'd2', 'd3', 'd4', 'd5'] }).state;
    for (const n of [0, 1, 2]) {
      const p = structuredClone(s); p.mechs.a1.anchor = n;
      const r = apply(p, { type: 'FIRE', player: 1, mechId: 'a1', weaponId: 'w0', targetId: 'b1', pipIds: ['d6', 'd7'] });
      assert.ok(r.ok, `anchor ${n}: ${r.error}`);
      assert.equal(r.state.activation.moveSpent, 2 + n, `sword, anchor ${n}`);
    }
  });
});

test('anchor charges jump dice once per manoeuvre, including jumps separated by a paid step', () => {
  const s = playWith(game([
    mech('a1', 1, 'medium', 5, 8, { speed: '1+', equipment: { jumpjets: 2 } }),
    mech('b1', 2, 'medium', 13, 8),
  ]), apply, 1, 'a1', ['jumpjet', 'jumpjet', 'jumpjet', 'jumpjet', 'move']);
  s.mechs.a1.anchor = 1;
  const start = s.mechs.a1.pos, first = neighbor(start, 0), second = neighbor(first, 0);
  const jump = (state, jumps, to, pipIds) => apply(state, { type: 'JUMP', player: 1, jumps, to, pipIds });
  assert.equal(jump(s, 1, start, ['d0']).ok, false);
  const long = jump(s, 2, second, ['d0', 'd1', 'd2']);
  assert.ok(long.ok, long.error);
  assert.equal(long.state.activation.pool[3].spent, false);
  const j = jump(s, 1, first, ['d0', 'd1']);
  assert.ok(j.ok, j.error);
  const move = apply(j.state, { type: 'COMMIT_MOVE', player: 1, pipIds: ['d4'] });
  assert.ok(move.ok, move.error);
  const step = apply(move.state, { type: 'MOVE_STEP', player: 1, to: second });
  assert.ok(step.ok, step.error);
  const last = jump(step.state, 1, neighbor(second, 0), ['d2', 'd3']);
  assert.ok(last.ok, last.error);
  assert.ok(last.state.activation.pool.every(p => p.spent));
  for (const result of [long, last]) {
    assert.equal(result.state.activation.jumpsUsed, 2);
    assert.equal(result.state.activation.heat.jumps, 4);
    assert.equal(result.state.mechs.a1.virtualEvade, 2);
    assert.equal(result.state.mechs.a1.anchor, 1);
  }
  s.mechs.a1.anchor = 2;
  assert.equal(jump(s, 1, start, ['d0', 'd1']).ok, false);
  assert.ok(jump(s, 1, start, ['d0', 'd1', 'd2']).ok);
});

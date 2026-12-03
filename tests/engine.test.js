import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, Game } from '../core/engine.js';
import { victoryPoints } from '../core/state.js';
import { applyDamageFaces, destroyMech } from '../core/damage.js';
import { addOverheat } from '../core/heat.js';
import { CLASSES } from '../core/data/classes.js';
import { RULES } from '../core/rules.js';
import { neighbor } from '../core/hex.js';
import { at, game, mech, playWith } from './helpers.js';

test('round order: smallest class first; more mechs goes first; tie → player 1', () => {
  let s = game([mech('a1', 1, 'medium', 5, 8), mech('b1', 2, 'medium', 11, 8), mech('b2', 2, 'light', 11, 6)]);
  assert.deepEqual(s.turn, { rank: 1, player: 2 });        // only the light mech exists
  s = game([mech('a1', 1, 'medium', 5, 8), mech('b1', 2, 'medium', 11, 8)]);
  assert.deepEqual(s.turn, { rank: 2, player: 1 });        // tie
  s = game([mech('a1', 1, 'medium', 5, 8), mech('b1', 2, 'medium', 11, 8), mech('b2', 2, 'medium', 11, 6)]);
  assert.equal(s.turn.player, 2);                          // 2 vs 1
});

test('activations alternate, leftovers finish the class, then new round', () => {
  let s = game([mech('a1', 1, 'medium', 5, 8), mech('b1', 2, 'medium', 11, 8), mech('b2', 2, 'medium', 11, 6)]);
  const order = [];
  for (let i = 0; i < 6; i++) {
    const id = Object.values(s.mechs).find((m) => m.owner === s.turn.player && !m.activated && m.status === 'active').id;
    order.push(id);
    s = playWith(s, apply, s.turn.player, id, []);
    const r = apply(s, { type: 'END_ACTIVATION', player: s.turn.player });
    assert.ok(r.ok, r.error); s = r.state;
  }
  assert.deepEqual(order.slice(0, 3).map((x) => x[0]), ['b', 'a', 'b']);
  assert.equal(s.round, 3);
});

test('class changes alternate from the last activation, skipping empty classes and unavailable players', () => {
  let s = game([mech('light', 1, 'light', 5, 8), mech('medium1', 1, 'medium', 6, 8),
    mech('medium2', 2, 'medium', 11, 8), mech('assault', 1, 'assault', 7, 8)]);
  for (const [id, rank, player, startsClass] of [
    ['light', 2, 2, true], ['medium2', 2, 1, false], ['medium1', 4, 1, true], ['assault', 1, 1, false],
  ]) {
    const owner = s.mechs[id].owner;
    const result = apply(playWith(s, apply, owner, id, []), { type: 'END_ACTIVATION', player: owner });
    assert.ok(result.ok, result.error);
    s = result.state;
    assert.deepEqual(s.turn, { rank, player });
    assert.deepEqual(result.events.filter(e => e.type === 'class_started'),
      startsClass ? [{ type: 'class_started', rank, player }] : []);
  }
  assert.equal(s.round, 2);
});

test('wrong player / wrong class are rejected', () => {
  const s = game([mech('a1', 1, 'heavy', 5, 8), mech('b1', 2, 'light', 11, 8)]);
  assert.equal(apply(s, { type: 'ACTIVATE', player: 1, mechId: 'a1' }).ok, false);
  assert.equal(apply(s, { type: 'ACTIVATE', player: 2, mechId: 'b1' }).ok, true);
});

test('pilot roll: 6 dice, evade is face === die index, deterministic per seed', () => {
  const s = game([mech('a1', 1, 'medium', 5, 8), mech('b1', 2, 'medium', 11, 8)]);
  const r1 = apply(s, { type: 'ACTIVATE', player: 1, mechId: 'a1' });
  const r2 = apply(r1.state, { type: 'ROLL_PILOT', player: 1 });
  const r3 = apply(r1.state, { type: 'ROLL_PILOT', player: 1 });
  assert.deepEqual(r2.state, r3.state);
  const pool = r2.state.activation.pool;
  assert.equal(pool.length, 6);
  const faces = ['laser', 'ballistic', 'missile', 'jumpjet', 'move', 'move'];
  pool.forEach((p) => assert.ok(faces.includes(p.color)));
  assert.equal(r2.state.activation.initialEvade, pool.filter((p) => p.evade).length);
});

test('one overheat and one cooling crit draw four distinct dice from the whole bag', () => {
  const s = game([mech('a1', 1, 'medium', 5, 8), mech('b1', 2, 'medium', 11, 8)]);
  s.mechs.a1.overheat = 1;
  s.mechs.a1.crits.cooling = 1;
  const ready = apply(s, { type: 'ACTIVATE', player: 1, mechId: 'a1' }).state;
  const sets = new Set();
  let moveEvade = false;
  for (let seed = 0; seed < 128; seed++) {
    const roll = apply({ ...ready, rngState: seed }, { type: 'ROLL_PILOT', player: 1 });
    const pool = roll.state.activation.pool;
    const dice = pool.map((p) => p.die).sort();
    assert.equal(dice.length, 4);
    assert.equal(new Set(dice).size, 4);
    assert.ok(dice.every((die) => die >= 0 && die < 6));
    sets.add(dice.join(','));
    if (pool.some((p) => p.color === 'move' && p.evade && p.die >= 4)) moveEvade = true;
  }
  assert.equal(sets.size, 15); // all four-die subsets of six
  assert.ok(moveEvade);
});

test('overheat tokens and cooling crit shrink the pilot roll; control crit forces a discard', () => {
  const s0 = game([mech('a1', 1, 'medium', 5, 8), mech('b1', 2, 'medium', 11, 8)]);
  s0.mechs.a1.overheat = 3; s0.mechs.a1.crits.cooling = 1; s0.mechs.a1.crits.control = 1;
  let r = apply(apply(s0, { type: 'ACTIVATE', player: 1, mechId: 'a1' }).state, { type: 'ROLL_PILOT', player: 1 });
  assert.equal(r.state.activation.pool.length, 2);            // 6 - 3 tokens - 1 cooling crit
  assert.equal(r.state.activation.phase, 'DISCARD');          // control crit: drop 1 of the 2
  assert.equal(apply(r.state, { type: 'DISCARD_DICE', player: 1, dieIds: ['d0', 'd1'] }).ok, false);
  r = apply(r.state, { type: 'DISCARD_DICE', player: 1, dieIds: ['d0'] });
  assert.equal(r.state.activation.phase, 'PLAY');
  const s1 = game([mech('a1', 1, 'medium', 5, 8), mech('b1', 2, 'medium', 11, 8)]); s1.mechs.a1.overheat = 2;
  const q = apply(apply(s1, { type: 'ACTIVATE', player: 1, mechId: 'a1' }).state, { type: 'ROLL_PILOT', player: 1 });
  assert.equal(q.state.activation.pool.length, 4); assert.equal(q.state.activation.phase, 'PLAY');
});

test('side-front step: turn first (1) then step (1); anchor adds 1 per part; virtual evade +1 with anchor', () => {
  let s = game([mech('a1', 1, 'medium', 5, 8, { speed: 'X' }), mech('b1', 2, 'medium', 13, 8)]);
  s = playWith(s, apply, 1, 'a1', ['move', 'move', 'move', 'move', 'move']);
  s = apply(s, { type: 'COMMIT_MOVE', player: 1, pipIds: ['d0', 'd1', 'd2', 'd3', 'd4'] }).state;
  const pos = s.mechs.a1.pos;
  const side = apply(s, { type: 'MOVE_STEP', player: 1, to: neighbor(pos, 1) });
  assert.ok(side.ok, side.error); assert.equal(side.state.activation.moveSpent, 2); assert.equal(side.state.mechs.a1.facing, 1);
  const free = apply(s, { type: 'MOVE_STEP', player: 1, to: neighbor(pos, 0), turn: 1 });   // free 60° turn after the step
  assert.equal(free.state.activation.moveSpent, 1); assert.equal(free.state.mechs.a1.facing, 1);
  const ahead = apply(s, { type: 'MOVE_STEP', player: 1, to: neighbor(pos, 0) });
  assert.equal(ahead.state.activation.moveSpent, 1);
  s.mechs.a1.anchor = 1;
  assert.equal(apply(s, { type: 'MOVE_STEP', player: 1, to: neighbor(pos, 1) }).state.activation.moveSpent, 4); // (turn 1+1) + (step 1+1)
  assert.equal(apply(s, { type: 'VIRTUAL_EVADE', player: 1 }).state.activation.moveSpent, 3);
});

test('fire hex: starting the activation there gives an overheat token', () => {
  const s0 = game([mech('a1', 1, 'medium', 5, 8), mech('b1', 2, 'medium', 11, 8)], { map: { terrain: [{ col: 5, row: 8, type: 'fire' }] } });
  assert.equal(apply(s0, { type: 'ACTIVATE', player: 1, mechId: 'a1' }).state.mechs.a1.overheat, 1);
});

test('movement: commit pips, step, turn, costs, heat', () => {
  let s = game([mech('a1', 1, 'medium', 5, 8, { speed: '2+' }), mech('b1', 2, 'medium', 13, 8)],
    { map: { terrain: [{ col: 7, row: 8, type: 'mud' }] } });
  s = playWith(s, apply, 1, 'a1', ['move', 'move', 'move', 'laser']);
  const step = (to, turn = 0) => apply(s, { type: 'MOVE_STEP', player: 1, to, turn });
  assert.equal(step(at(6, 8)).ok, false, 'no movement actions yet');
  s = apply(s, { type: 'COMMIT_MOVE', player: 1, pipIds: ['d0', 'd1', 'd2'] }).state; // 3 pips → 3+2 = 5 actions
  let r = step(at(6, 8)); assert.ok(r.ok, r.error); s = r.state;                       // 1
  r = step(at(7, 8)); assert.ok(r.ok, r.error); s = r.state;                           // mud: 2
  assert.equal(s.activation.moveSpent, 3);
  assert.equal(apply(s, { type: 'MOVE_STEP', player: 1, to: at(6, 8) }).ok, false); // back step costs 3, only 2 actions left
});

test('backward step costs 3 and sideways steps are refused', () => {
  let s = game([mech('a1', 1, 'medium', 8, 8, { speed: 'X' }), mech('b1', 2, 'medium', 13, 8)]);
  s = playWith(s, apply, 1, 'a1', ['move', 'move', 'move', 'move']);
  s = apply(s, { type: 'COMMIT_MOVE', player: 1, pipIds: ['d0', 'd1', 'd2'] }).state;      // X: 3 actions
  const back = apply(s, { type: 'MOVE_STEP', player: 1, to: at(7, 8) });                    // behind a facing-east mech
  assert.ok(back.ok); assert.equal(back.state.activation.moveSpent, 3);
  const pos = s.mechs.a1.pos;
  const side = apply(s, { type: 'MOVE_STEP', player: 1, to: neighbor(pos, 2) });             // rear-left side: not allowed
  assert.equal(side.ok, false);
  const fwd = apply(s, { type: 'MOVE_STEP', player: 1, to: neighbor(pos, 1) });              // front-right: turn + step
  assert.ok(fwd.ok, fwd.error); assert.equal(fwd.state.mechs.a1.facing, 1);
});

test('heat control: move heat, capacity, tokens, cooling', () => {
  let s = game([mech('a1', 1, 'medium', 5, 8, { speed: 'X', coolers: 'standard' }), mech('b1', 2, 'medium', 13, 8)]);
  s = playWith(s, apply, 1, 'a1', ['move', 'move', 'move', 'move']);
  s = apply(s, { type: 'COMMIT_MOVE', player: 1, pipIds: ['d0', 'd1', 'd2', 'd3'] }).state; // 4 move pips → 2 heat
  s.activation.initialEvade = 1;                                                              // +1 uncontrolled → 3 heat
  const r = apply(s, { type: 'END_ACTIVATION', player: 1 });
  const hc = r.events.find((e) => e.type === 'heat_control');
  assert.equal(hc.generated, 3); assert.equal(hc.capacity, 2); assert.equal(hc.tokensAdded, 1);
  assert.equal(r.state.mechs.a1.overheat, 1);
});

test('double coolers remove 2 tokens; cooling crit counts in overflow but not as a token; water cools extra', () => {
  const base = () => game([mech('a1', 1, 'medium', 5, 8, { coolers: 'double' }), mech('b1', 2, 'medium', 13, 8)],
    { map: { terrain: [{ col: 5, row: 8, type: 'water' }] } });
  let s = base(); s.mechs.a1.overheat = 4;
  s = playWith(s, apply, 1, 'a1', []);
  let r = apply(s, { type: 'END_ACTIVATION', player: 1 });
  const coolingEvent = r.events.find(e => e.type === 'heat_control');
  assert.equal(coolingEvent.cooled, 3);
  assert.deepEqual(coolingEvent.cooling, { sink: 'double', sinkCooling: 2, shutdownCooling: 0, terrain: 'water', terrainCooling: 1 });
  assert.equal(r.state.mechs.a1.overheat, 1);            // 4 -2 (double) -1 (water)
  s = base(); s.mechs.a1.overheat = 1; s.mechs.a1.crits.cooling = 1;
  s = playWith(s, apply, 1, 'a1', []);
  r = apply(s, { type: 'END_ACTIVATION', player: 1 });
  assert.equal(r.state.mechs.a1.overheat, 0);           // token is removed normally (no lock anymore)
  // Overflow check with no cooling available: standard coolers remove 1, water removes another 1 → 6 tokens left.
  const dry = () => game([mech('a1', 1, 'medium', 5, 8), mech('b1', 2, 'medium', 13, 8)]);
  s = dry(); s.mechs.a1.crits.cooling = 1;
  s = playWith(s, apply, 1, 'a1', []);
  s.mechs.a1.overheat = RULES.maxOverheat;   // set after activation start so cooling doesn't remove tokens first
  r = apply(s, { type: 'END_ACTIVATION', player: 1 });
  let hc = r.events.find((e) => e.type === 'heat_control');
  assert.equal(hc.overflow, 0);                           // 5 tokens + 1 crit = 6 → exactly at the limit
  s = dry(); s.mechs.a1.crits.cooling = 2;
  s = playWith(s, apply, 1, 'a1', []);
  s.mechs.a1.overheat = RULES.maxOverheat;
  r = apply(s, { type: 'END_ACTIVATION', player: 1 });
  hc = r.events.find((e) => e.type === 'heat_control');
  assert.equal(hc.overflow, 1);                           // 5 tokens + 2 crits = 7 > 6 → 1 unblockable die
  assert.equal(r.state.mechs.a1.overheat, RULES.maxOverheat);
});

test('minor activity gives virtual evade; emergency shutdown does not', () => {
  let s = game([mech('a1', 1, 'medium', 5, 8), mech('b1', 2, 'medium', 13, 8)]);
  let r = apply(playWith(s, apply, 1, 'a1', []), { type: 'END_ACTIVATION', player: 1 });
  assert.equal(r.state.mechs.a1.virtualEvade, 1);
  s = game([mech('a1', 1, 'medium', 5, 8), mech('b1', 2, 'medium', 13, 8)]); s.mechs.a1.overheat = 2;
  r = apply(apply(s, { type: 'ACTIVATE', player: 1, mechId: 'a1' }).state, { type: 'EMERGENCY_SHUTDOWN', player: 1 });
  assert.ok(r.ok); assert.equal(r.state.mechs.a1.virtualEvade, 0); assert.equal(r.state.mechs.a1.overheat, 0);
});

test('class abilities: light swap, medium any→choice, triple conversion', () => {
  let s = game([mech('a1', 1, 'light', 5, 8), mech('b1', 2, 'light', 13, 8)]);
  s = playWith(s, apply, 1, 'a1', ['laser', 'ballistic', 'missile', 'jumpjet', 'move', 'move']);
  for (const id of ['d0', 'd1', 'd2']) { const r = apply(s, { type: 'CONVERT', player: 1, kind: 'toMove', pipIds: [id], to: 'move' }); assert.ok(r.ok, r.error); s = r.state; }
  assert.equal(apply(s, { type: 'CONVERT', player: 1, kind: 'toMove', pipIds: ['d3'], to: 'move' }).ok, false);   // only 3 swaps, and jumpjet isn't swappable
  const r = apply(s, { type: 'CONVERT', player: 1, kind: 'triple', pipIds: ['d3', 'd4', 'd5'], to: 'laser' });
  assert.ok(r.ok, r.error);
  assert.equal(r.state.activation.pool.filter((p) => !p.spent && p.color === 'laser').length >= 1, true);
});

test('undo works until dice are rolled', () => {
  const g = new Game(game([mech('a1', 1, 'medium', 5, 8, { speed: 'X' }), mech('b1', 2, 'medium', 13, 8)]));
  g.dispatch({ type: 'ACTIVATE', player: 1, mechId: 'a1' });
  assert.ok(g.canUndo());
  g.dispatch({ type: 'ROLL_PILOT', player: 1 });
  assert.equal(g.canUndo(), false);                       // roll is a barrier
  g.state.activation.pool.forEach((p) => (p.color = 'move'));
  g.dispatch({ type: 'COMMIT_MOVE', player: 1, pipIds: ['d0', 'd1'] });
  g.dispatch({ type: 'MOVE_STEP', player: 1, to: at(6, 8) });
  assert.deepEqual(g.state.mechs.a1.pos, at(6, 8));
  g.undo();
  assert.deepEqual(g.state.mechs.a1.pos, at(5, 8));
});

test('activation records the route and the starting facing', () => {
  let s = game([mech('a1', 1, 'medium', 5, 8, { speed: 'X' }), mech('b1', 2, 'medium', 13, 8)]);
  s = playWith(s, apply, 1, 'a1', ['move', 'move']);
  s = apply(s, { type: 'COMMIT_MOVE', player: 1, pipIds: ['d0', 'd1'] }).state;
  s = apply(s, { type: 'MOVE_STEP', player: 1, to: neighbor(s.mechs.a1.pos, 0) }).state;
  assert.equal(s.activation.route.length, 2); assert.equal(s.activation.startFacing, 0);
});

test('a discarded die keeps its evade; converting a die into its own color is refused', () => {
  const s0 = game([mech('a1', 1, 'medium', 5, 8), mech('b1', 2, 'medium', 11, 8)]); s0.mechs.a1.crits.control = 1;
  let s = apply(apply(s0, { type: 'ACTIVATE', player: 1, mechId: 'a1' }).state, { type: 'ROLL_PILOT', player: 1 }).state;
  s.activation.pool = ['laser', 'ballistic', 'move', 'move', 'move', 'move'].map((color, i) => ({ id: `d${i}`, die: i, color, evade: i === 0, spent: false, origin: 'roll' }));
  const r = apply(s, { type: 'DISCARD_DICE', player: 1, dieIds: ['d0'] });
  assert.equal(r.state.mechs.a1.evade, 1);                              // laser die dropped, its evade stays
  assert.equal(apply(r.state, { type: 'CONVERT', player: 1, kind: 'any1', to: 'move', pipIds: ['d2'] }).ok, false);
});

test('a die obtained by a conversion cannot be converted again', () => {
  let s = game([mech('a1', 1, 'light', 5, 8), mech('b1', 2, 'light', 13, 8)]);
  s = playWith(s, apply, 1, 'a1', ['laser', 'ballistic', 'missile', 'move', 'move', 'move']);
  let r = apply(s, { type: 'CONVERT', player: 1, kind: 'triple', pipIds: ['d3', 'd4', 'd5'], to: 'laser' }); assert.ok(r.ok, r.error);
  const made = r.state.activation.pool.find((p) => p.origin === 'converted').id;
  const r2 = apply(r.state, { type: 'CONVERT', player: 1, kind: 'triple', pipIds: ['d0', 'd1', made], to: 'move' });
  assert.equal(r2.ok, false); assert.match(r2.error, /cannot be converted again/);
  assert.ok(apply(r.state, { type: 'CONVERT', player: 1, kind: 'toMove', pipIds: ['d0'], to: 'move' }).ok);   // the rolled dice still can
});

test('victory points count each opposing casualty once, including destruction by overheating', () => {
  const s = game([mech('light', 1, 'light', 4, 8), mech('medium', 1, 'medium', 6, 8),
    mech('heavy', 2, 'heavy', 10, 8), mech('assault', 2, 'assault', 12, 8)]);
  const scores = () => s.players.map(player => victoryPoints(s, player));
  assert.deepEqual(scores(), [0, 0]);
  const light = s.mechs.light;
  light.damage = CLASSES.light.durability;
  light.overheat = RULES.maxOverheat;
  const events = [], rng = { int: () => 0 };
  addOverheat(s, rng, events, light, 1);
  assert.deepEqual(events.find(e => e.type === 'destroyed').vp, { player: 2, points: 1 });
  assert.equal(light.status, 'destroyed');
  assert.deepEqual(scores(), [0, 1]);
  applyDamageFaces(s, rng, events, s.mechs.heavy, [2, 2, 2]);
  assert.deepEqual(events.find(e => e.type === 'disabled').vp, { player: 1, points: 3 });
  assert.deepEqual(scores(), [3, 1]);
  destroyMech(s, rng, events, s.mechs.heavy, { detonate: false });
  assert.equal(events.find(e => e.type === 'destroyed' && e.mechId === 'heavy').vp, undefined);
  s.mechs.medium.status = 'disabled';
  s.mechs.assault.status = 'destroyed';
  assert.deepEqual(scores(), [7, 3]);
});

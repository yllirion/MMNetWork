import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, apply } from '../core/engine.js';
import { getCell, victoryPoints } from '../core/state.js';
import { game, mech, at } from './helpers.js';

const point = { col: 5, row: 8, type: 'rock', cover: 1, conquestPoint: true };
const zone = [5, 6, 7].map(col => ({ col, row: 8, type: 'plain', inConquestArea: true }));
const activate = { type: 'ACTIVATE', player: 1, mechId: 'a' };
function scenario(terrain, enemyCol = 11) {
  return game([
    mech('a', 1, 'light', 5, 8), mech('b', 2, 'light', enemyCol, 8),
    mech('reserve', 2, 'assault', 11, 9),
  ], { map: { terrain } });
}
function start(state, action = activate) {
  const r = apply(state, action);
  assert.ok(r.ok, r.error);
  return r;
}

test('claiming CP consumes only the marker; undo restores it and rolls back the VP', () => {
  const g = new Game(scenario([point]));
  const claim = () => g.dispatch(activate);
  const r = claim();
  assert.ok(r.ok, r.error);
  const cell = getCell(g.state.map, at(5, 8));
  assert.deepEqual([cell.conquestPoint, cell.terrain, cell.cover], [undefined, 'rock', 1]);
  assert.deepEqual(r.events.find(e => e.type === 'activation_started').vp,
    { player: 1, points: 1, conquest: 'point' });
  assert.equal(victoryPoints(g.state, 1), 1);
  assert.equal(claim().ok, false);
  g.undo();
  assert.equal(getCell(g.state.map, at(5, 8)).conquestPoint, true);
  assert.equal(victoryPoints(g.state, 1), 0);
  assert.ok(claim().ok);
  const afterRoll = start(g.state, { type: 'ROLL_PILOT', player: 1 }).state;
  assert.equal(victoryPoints(afterRoll, 1), 1);
});

test('an adjacent active enemy contests CP and zones, casualties do not', () => {
  for (const terrain of [[point], zone]) {
    for (const status of ['active', 'disabled', 'destroyed']) {
      const s = scenario(terrain, 4);
      s.mechs.b.status = status;
      const before = victoryPoints(s, 1);
      const { state, events } = start(s);
      const award = status === 'active' ? 0 : 1;
      const activation = events.find(e => e.type === 'activation_started');
      assert.equal(!!activation.vp, !!award);
      assert.deepEqual(activation.conquestBlocked, award ? undefined : {
        conquest: terrain[0].conquestPoint ? 'point' : 'zone', reason: 'adjacent',
      });
      assert.equal(victoryPoints(state, 1) - before, award);
      if (terrain[0].conquestPoint) assert.equal(!!getCell(state.map, at(5, 8)).conquestPoint, !award);
    }
  }
});

test('a distant enemy contests only its connected zone', () => {
  const s = scenario(zone, 7);
  const { state, events } = start(s);
  assert.equal(victoryPoints(state, 1), 0);
  assert.deepEqual(events.find(e => e.type === 'activation_started').conquestBlocked,
    { conquest: 'zone', reason: 'contested' });
  getCell(s.map, at(6, 8)).inConquestArea = false;
  assert.equal(victoryPoints(start(s).state, 1), 1);
});

test('two friendly mechs activating in the same zone earn one VP each', () => {
  const s = game([mech('a', 1, 'light', 5, 8), mech('ally', 1, 'light', 6, 8),
    mech('b', 2, 'assault', 11, 9)], { map: { terrain: zone } });
  const first = start(s, { ...activate, then: 'shutdown' }).state;
  const second = start(first, { ...activate, mechId: 'ally', then: 'roll' }).state;
  assert.equal(victoryPoints(second, 1), 2);
  assert.equal(getCell(second.map, at(6, 8)).inConquestArea, true);
});

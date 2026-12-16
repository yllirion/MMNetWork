import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newGameState } from '../client/scenario.js';
import { getCell } from '../core/state.js';

test('random terrain follows the scenario seed, board outline and deployment', () => {
  const first = newGameState(21, 'random');
  assert.deepEqual(first.map, newGameState(21, 'random').map);
  assert.notDeepEqual(first.map, newGameState(22, 'random').map);
  assert.deepEqual(first.mechs, newGameState(21).mechs);
  for (const m of Object.values(first.mechs)) {
    const cell = getCell(first.map, m.pos);
    assert.equal(cell.terrain, 'plain');
    assert.equal(cell.cover, 0);
  }
  assert.equal(Object.keys(first.map.cells).length, 281);
});

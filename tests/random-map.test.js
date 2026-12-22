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

test('random conquest layouts keep their markers on plain, terrain and cover cells', () => {
  const layouts = [[0, 0], [1, 17], [4, 19], [3, 43]];
  const marked = [];
  for (const [seed, size] of layouts) {
    const cells = Object.values(newGameState(seed, 'random').map.cells).filter(c => c.inConquestArea);
    assert.equal(cells.length, size);
    marked.push(...cells);
  }
  assert.ok(marked.some(c => c.terrain === 'plain' && !c.cover));
  assert.ok(marked.some(c => c.terrain !== 'plain'));
  assert.ok(marked.some(c => c.cover > 0));
  assert.ok(Object.values(newGameState(3).map.cells).every(c => !c.inConquestArea));
});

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
  // [row, first column, last column], numbered from 1 as on the reference maps.
  const center = [[8, 8, 9], [9, 8, 10], [10, 8, 9]];
  const layouts = [
    [0, []],
    [1, [[4, 6, 11], [9, 7, 11], [14, 6, 11]]],
    [4, center],
    [3, [[1, 8, 10], [2, 8, 9], ...center, [16, 8, 9], [17, 8, 10]]],
  ];
  const marked = [];
  for (const [seed, rows] of layouts) {
    const cells = Object.values(newGameState(seed, 'random').map.cells).filter(c => c.inConquestArea);
    const expected = rows.flatMap(([row, first, last]) =>
      Array.from({ length: last - first + 1 }, (_, i) => `${first + i},${row}`));
    assert.deepEqual(new Set(cells.map(c => `${c.col + 1},${c.row + 1}`)), new Set(expected));
    marked.push(...cells);
  }
  assert.ok(marked.some(c => c.terrain === 'plain' && !c.cover));
  assert.ok(marked.some(c => c.terrain !== 'plain'));
  assert.ok(marked.some(c => c.cover > 0));
  assert.ok(Object.values(newGameState(3).map.cells).every(c => !c.inConquestArea));
});

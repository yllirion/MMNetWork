import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newGameState } from '../client/scenario.js';
import { canDeployBothSides } from '../core/deployment.js';
import { DIRS, distance, key, offsetToAxial } from '../core/hex.js';

test('random terrain follows the scenario seed, board outline and deployment', () => {
  const first = newGameState(21, 'random');
  assert.deepEqual(first.map, newGameState(21, 'random').map);
  assert.notDeepEqual(first.map, newGameState(22, 'random').map);
  const standard = newGameState(21);
  assert.equal(standard.deployment, undefined);
  assert.deepEqual(first.mechs, {});
  assert.deepEqual(Object.keys(first.deployment.reserve), Object.keys(standard.mechs));
  assert.ok(canDeployBothSides(first));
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

test('conquest points occupy six rays at one radius and the center only on zoneless random boards', () => {
  const center = offsetToAxial(8, 8);
  const radii = new Set();
  for (const seed of [0, 1, 2, 3, 4, 7, 10, 15, 17, 19]) {
    const cells = Object.values(newGameState(seed, 'random').map.cells);
    const zoneSize = cells.filter(c => c.inConquestArea).length;
    const points = cells.filter(c => c.conquestPoint);
    if (zoneSize > 7) { assert.equal(points.length, 0); continue; }
    const radius = Math.max(...points.map(c => distance(center, c)));
    assert.ok(radius >= 2 && radius <= 5);
    radii.add(radius);
    const expected = new Set(DIRS.map(d => key({ q: center.q + d.q * radius, r: center.r + d.r * radius })));
    if (zoneSize === 0) expected.add(key(center));
    assert.deepEqual(new Set(points.map(key)), expected);
    assert.ok(points.every(c => !c.inConquestArea));
  }
  assert.deepEqual(radii, new Set([2, 3, 4, 5]));
  assert.ok(Object.values(newGameState(0).map.cells).every(c => !c.conquestPoint));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { WEAPONS } from '../core/data/weapons.js';
import { apply } from '../core/engine.js';
import { lineVariants, shotPaths } from '../core/hex.js';
import { getCell } from '../core/state.js';
import { shotPreview, volleyBreakdown, volleyPath } from '../core/attack.js';
import { game, mech, playWith } from './helpers.js';

function setup(col = 8, row = 8) {
  const s = game([mech('a', 1, 'medium', 2, 4, { weapons: ['lrm5', 'ac10'] }),
    mech('b', 2, 'medium', col, row)]);
  const { a, b } = s.mechs;
  const rays = lineVariants(a.pos, b.pos);
  const cell = (ray, step) => getCell(s.map, rays[ray][step]);
  const preview = w => shotPreview(s, a, b, w);
  return { s, a, b, rays, cell, preview };
}

test('each of four disputed edges is independent; a mixed path can give all four shields', () => {
  const { s, rays, cell, preview } = setup();
  const paths = [...shotPaths(...rays)];
  assert.equal(new Set(paths.map(p => JSON.stringify(p))).size, 16);
  const desired = [...rays[0]];
  for (const [i, step] of [1, 3, 5, 7].entries()) {
    cell(i % 2, step).terrain = 'forest';
    desired[step] = rays[i % 2][step];
  }
  assert.equal(preview(WEAPONS.ac10).armor.total, 2);
  s.lineMode = 'priority';
  const p = preview(WEAPONS.ac10);
  assert.deepEqual(p.variants, [desired]);
  assert.equal(p.armor.total, 4);
  assert.deepEqual(preview(WEAPONS.ac10).variants, p.variants);
});

test('a blocking cliff precedes ballistic reach; LRM ignores interior obstacles', () => {
  const { s, a, b, rays, cell, preview } = setup();
  s.lineMode = 'priority';
  cell(0, 3).cover = 2;
  cell(1, 3).terrain = 'cliff';
  const mixed = volleyPath(s, a, b, [WEAPONS.lrm5, WEAPONS.ac10]);
  assert.deepEqual(mixed[0][3], rays[1][3]);
  assert.match(shotPreview(s, a, b, WEAPONS.ac10, mixed).error, /blocked/);
  assert.equal(shotPreview(s, a, b, WEAPONS.lrm5, mixed).ok, true);
  cell(1, 3).terrain = 'forest';
  assert.match(preview(WEAPONS.ac10).error, /effective range/);
});

test('large cover precedes shields only for missiles with damage left; shields precede small cover', () => {
  const { s, b, cell, preview } = setup(5, 6);
  s.lineMode = 'priority';
  cell(0, 1).terrain = 'forest';
  cell(1, 1).cover = 2;
  assert.equal(preview(WEAPONS.ac10).armor.total, 1);
  assert.equal(preview(WEAPONS.srm2).cover, 2);
  b.evade = 3;
  assert.equal(preview(WEAPONS.srm2).armor.total, 1);
  b.evade = 0;
  cell(1, 1).cover = 1;
  assert.equal(preview(WEAPONS.srm2).armor.total, 1);
  cell(0, 1).terrain = 'plain';
  assert.equal(preview(WEAPONS.srm2).cover, 1);
});

test('the game mode is shared state; preview, stored trajectory and volley armor agree', () => {
  const { s, cell } = setup();
  cell(1, 3).terrain = 'forest';
  assert.equal(apply(s, { type: 'SET_LINE_MODE', player: 2, mode: 'priority' }).ok, false);
  const change = apply(s, { type: 'SET_LINE_MODE', player: 1, mode: 'priority' });
  assert.ok(change.ok, change.error);
  assert.equal(change.usedRng, false);
  const state = playWith(change.state, apply, 1, 'a', ['missile','ballistic']);
  state.holdAttack = true;
  const { a, b } = state.mechs;
  const path = volleyPath(state, a, b, [WEAPONS.lrm5, WEAPONS.ac10]);
  assert.deepEqual(volleyPath(state, a, b, [WEAPONS.ac10, WEAPONS.lrm5]), path);
  const r = apply(state, { type: 'FIRE', player: 1, targetId: 'b',
    weapons: [{ weaponId: 'w0', pipIds: ['d0'] }, { weaponId: 'w1', pipIds: ['d1'] }] });
  assert.ok(r.ok, r.error);
  assert.deepEqual(r.state.activation.attack.trajectory.variants, path);
  assert.equal(volleyBreakdown(r.state).protection.armor.total, 1);
  assert.equal(apply(r.state, { type: 'SET_LINE_MODE', player: 1, mode: 'legacy' }).ok, false);
});

test('rejected forest hexes cannot ignite when a mixed volley follows missile cover', () => {
  const s = game([mech('a', 1, 'medium', 2, 4, { weapons: ['laser_m', 'srm2'] }),
    mech('b', 2, 'medium', 5, 6)]);
  const rays = lineVariants(s.mechs.a.pos, s.mechs.b.pos);
  getCell(s.map, rays[0][1]).terrain = 'forest';
  getCell(s.map, rays[1][1]).cover = 2;
  s.lineMode = 'priority';
  s.holdAttack = true;
  const state = playWith(s, apply, 1, 'a', ['laser', 'missile']);
  const fired = apply(state, { type: 'FIRE', player: 1, targetId: 'b',
    weapons: [{ weaponId: 'w0', pipIds: ['d0'] }, { weaponId: 'w1', pipIds: ['d1'] }] });
  assert.ok(fired.ok, fired.error);
  fired.state.activation.attack.shots[0].rolls.energy = [5, 5];
  const resolved = apply(fired.state, { type: 'RESOLVE_ATTACK', player: 1 });
  assert.ok(resolved.ok, resolved.error);
  assert.equal(getCell(resolved.state.map, rays[0][1]).terrain, 'forest');
});

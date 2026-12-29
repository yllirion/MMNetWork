import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../core/game.js';
import { deploymentCells, inDeploymentZone } from '../core/deployment.js';
import { CLASSES } from '../core/data/classes.js';
import { newGameState } from '../client/scenario.js';
import { at, game, mech } from './helpers.js';

test('larger force chooses side and places first, then finishes after the opponent', () => {
  const g = new Game(game([mech('l',1,'light',0,0), mech('a',1,'assault',0,0), mech('h',1,'heavy',0,0), mech('m',2,'medium',0,0)], { deployment:true, weather:'dust' }));
  const act = action => g.dispatch({ player:g.state.turn.player, ...action });
  assert.equal(g.state.turn.player, 1);
  assert.equal(Object.keys(g.state.pilots).length, 4);
  assert.equal(act({type:'ACTIVATE',mechId:'l'}).ok, false);
  assert.equal(act({type:'CHOOSE_DEPLOYMENT_SIDE',player:2,side:'left'}).ok, false);
  assert.ok(act({type:'CHOOSE_DEPLOYMENT_SIDE',side:'right'}).ok);
  assert.deepEqual(g.state.deployment.sides, {1:'right',2:'left'});
  assert.equal(act({type:'CHOOSE_DEPLOYMENT_SIDE',side:'left'}).ok, false);
  for (const [id, facing] of [['l',5],['m',4],['h',3],['a',2]]) {
    const cells = deploymentCells(g.state,id);
    assert.ok(cells.length);
    const m = g.state.deployment.reserve[id], side = g.state.deployment.sides[m.owner];
    assert.ok(cells.every(c => inDeploymentZone(g.state.map,c,side) && c.edge >= CLASSES[m.cls].edgeMin));
    const action = {type:'DEPLOY_MECH',mechId:id,to:cells[0],facing};
    assert.equal(act({...action,facing:6}).ok, false);
    assert.equal(act({...action,to:at(8,8)}).ok, false);
    assert.ok(act(action).ok);
    assert.equal(g.state.mechs[id].facing, facing);
    assert.equal(g.canUndo(), false);
    assert.equal(g.state.winner, null);
  }
  assert.equal(g.state.round, 1);
  assert.equal(g.state.deployment, undefined);
  assert.equal(g.state.turn.player, 1);
  assert.ok(Object.values(g.state.mechs).every(m => m.blind === 2));
  assert.ok(act({type:'ACTIVATE',mechId:'l'}).ok);
});

test('deployment reserves the last assault hex even if a light could occupy it', () => {
  const g = new Game(game([mech('l',1,'light',0,0), mech('a',1,'assault',0,0), mech('b',2,'light',0,0)], { deployment:true }));
  g.dispatch({type:'CHOOSE_DEPLOYMENT_SIDE',side:'left',player:1});
  const available = deploymentCells(g.state,'a');
  assert.ok(available.length > 1);
  for (const cell of available.slice(1)) cell.terrain = 'cliff';
  const last = available[0];
  assert.deepEqual(deploymentCells(g.state,'a'), [last]);
  assert.ok(!deploymentCells(g.state,'l').includes(last));
  assert.equal(g.dispatch({type:'DEPLOY_MECH',player:1,mechId:'l',to:last,facing:0}).ok,false);
});

test('default test map starts in combat, optional deployment uses seeded tie-break and row widths', () => {
  const standard = newGameState(1);
  const starters = new Set();
  for (let seed=0; seed<12; seed++) {
    const s = newGameState(seed,'standard','priority',true);
    assert.deepEqual(s.map,standard.map);
    assert.equal(s.round,0);
    assert.equal(s.weather.card,null);
    assert.equal(s.turn.player,newGameState(seed,'standard','priority',true).turn.player);
    starters.add(s.turn.player);
  }
  assert.deepEqual(starters,new Set([1,2]));
  for (const side of ['left','right']) for (const row of [7,8]) {
    const cols = Object.values(standard.map.cells).filter(c => c.row === row && inDeploymentZone(standard.map,c,side)).map(c => c.col);
    const first = side === 'left' ? 0 : 13 - (row & 1);
    assert.deepEqual(cols,[first,first+1,first+2,first+3]);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { io } from 'socket.io-client';
import { startServer } from '../server.js';
import { BUILDS } from '../client/builds.js';

test('global builds persist; confirmed teams survive restart and use the actual builds for deployment', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'mm-library-'));
  const options = { port: 0, host: '127.0.0.1', dbPath: join(dir, 'game.sqlite') };
  let srv = await startServer(options);
  const url = () => 'http://127.0.0.1:' + srv.port;
  const sockets = [];
  async function leave() {
    sockets.splice(0).forEach(socket => socket.close());
    await srv.close();
  }
  t.after(async () => { await leave(); await rm(dir, { recursive: true, force: true }); });
  async function enter(token) {
    const socket = io(url(), { transports: ['websocket'], reconnection: false });
    sockets.push(socket);
    const ack = await socket.timeout(3000).emitWithAck('join', { room: 'squad', token, libraryTeams: true });
    return { ack, send: (...args) => socket.timeout(3000).emitWithAck(...args) };
  }
  const build = BUILDS.Heavy_Armor3_Speed2;
  async function publish(body) {
    return fetch(url() + '/api/builds', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  }
  const entry = { name: 'Молот', build };
  const id = (await (await publish(entry)).json()).id;
  assert.ok(id);
  assert.equal((await (await publish(entry)).json()).id, id);
  assert.equal((await publish({ name: '', build })).status, 400);
  const unusual = await (await publish({ ...entry, build: { ...build, slotModifiers: { 0: ['BLIND'] } } })).json();
  const first = await enter('captain-one'), second = await enter('captain-two'), observer = await enter('observer-three');
  const phase = first.ack.state.teamSelection.id;
  const pick = (client, ids, rev = 0) => client.send('pickTeam', ids, phase, rev);
  assert.equal((await pick(observer, [id])).ok, false);
  assert.equal((await pick(first, [unusual.id])).ok, false);
  assert.equal((await pick(second, [id + 1000])).ok, false);
  assert.equal((await first.send('action', { type: 'CHOOSE_DEPLOYMENT_SIDE', side: 'left' })).ok, false);
  assert.equal((await pick(first, [id,id])).ok, true);
  await leave();
  srv = await startServer(options);
  const saved = await (await fetch(url() + '/api/builds')).json();
  assert.equal(saved.length, 2);
  assert.ok(saved.find(e => e.id === unusual.id).issue);
  const resumed = await enter('captain-two');
  assert.equal(resumed.ack.seat, 2);
  assert.deepEqual(resumed.ack.state.teamSelection.teams, { 1: [id,id] });
  assert.equal((await pick(resumed, [id], 0)).ok, true); // independent confirmations can share an older room revision
  const game = (await enter('captain-one')).ack.state;
  assert.equal(game.teamSelection, undefined);
  assert.equal(game.turn.player, 1);
  const mechs = Object.values(game.deployment.reserve);
  assert.deepEqual(mechs.map(m => m.owner), [1,1,2]);
  assert.equal(new Set(mechs.map(m => m.id)).size, 3);
  for (const mech of mechs) {
    assert.equal(mech.cls, 'heavy');
    assert.equal(mech.heatCapacity, build.heatcapacity);
    assert.equal(mech.equipment.cc, true);
    assert.equal(mech.weapons.length, 4);
    assert.ok(mech.name.startsWith('Молот'));
  }
});

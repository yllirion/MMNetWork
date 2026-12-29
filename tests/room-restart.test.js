import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { io } from 'socket.io-client';
import { Game } from '../core/game.js';
import { apply } from '../core/engine.js';
import { RoomStore } from '../room-store.js';
import { publicState } from '../server.js';
import { mech, game, playWith } from './helpers.js';

test('two seats resume the same weapon and armor rolls across process crashes', { timeout: 20000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'metalmadness-restart-'));
  const dbPath = join(dir, 'rooms.sqlite');
  const id = 'duel';
  const state = playWith(game([
    mech('a', 1, 'medium', 6, 8, { weapons: ['ac10'] }),
    mech('b', 2, 'medium', 8, 8, { armorClass: 1, facing: 3 }),
  ]), apply, 1, 'a', ['ballistic']);
  state.holdAttack = true;
  state.rngState = 9;
  const reference = new Game(state);
  const store = new RoomStore(dbPath);
  store.save(id, { game: reference, revision: 0, log: [], seats: {} });
  store.close();

  let child, port;
  const clients = [];
  async function stop() {
    for (const socket of clients.splice(0)) socket.close();
    if (child && child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, 'exit');
      child.kill('SIGKILL');
      await stopped;
    }
  }
  t.after(async () => { await stop(); await rm(dir, { recursive: true, force: true }); });
  async function start() {
    child = spawn(process.execPath, ['server.js'], {
      cwd: new URL('../', import.meta.url), env: { ...process.env, ROOM_DB_PATH: dbPath, HOST: '127.0.0.1', PORT: '0' },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const [line] = await once(child.stdout, 'data');
    port = Number(new URL(String(line).trim().split(' ').pop()).port);
  }
  async function enter(token, seat, remembered = []) {
    const socket = io('http://127.0.0.1:' + port, { transports: ['websocket'], reconnection: false });
    clients.push(socket);
    const joined = await socket.timeout(3000).emitWithAck('join', { room: id, token, remembered });
    assert.equal(joined.seat, seat);
    return { socket, joined };
  }
  const fire = { type: 'FIRE', targetId: 'b', weaponId: 'w0', pipIds: ['d0'] };
  const resolve = { type: 'RESOLVE_ATTACK' };
  const take = { type: 'RESOLVE_DECISION', choice: 'take' };
  async function act(socket, action, player, revision) {
    const expected = reference.dispatch({ ...action, player });
    assert.ok(expected.ok, expected.error);
    const received = once(socket, 'update');
    const ack = await socket.timeout(3000).emitWithAck('action', { ...action, revision });
    assert.ok(ack.ok, ack.error);
    const [update] = await received;
    assert.deepEqual(update.state, JSON.parse(JSON.stringify(publicState(reference.state))));
    assert.deepEqual(update.events, JSON.parse(JSON.stringify(expected.events)));
    return update;
  }

  await start();
  let attacker = await enter('duel-attacker', 1);
  await enter('duel-defender', 2);
  const fired = await act(attacker.socket, fire, 1, 0);
  assert.ok(fired.state.activation.attack.shots[0].rolls.ballistic.length);
  await stop();
  await start();
  const lobby = io('http://127.0.0.1:' + port, { transports: ['websocket'], reconnection: false });
  clients.push(lobby);
  const list = claims => lobby.timeout(3000).emitWithAck('listRooms', claims);
  assert.deepEqual(await list([{ id, token: 'duel-spectator' }]), { ok: true, rooms: [] });
  const savedRooms = await list([{ id, token: 'duel-defender' }, { id, token: 'duel-attacker' }]);
  assert.equal(savedRooms.rooms.length, 1);
  const [summary] = savedRooms.rooms;
  assert.ok(summary.savedAt > 0);
  assert.deepEqual(summary, { id, round: fired.state.round, player: 1, winner: null, savedAt: summary.savedAt });
  await enter('duel-spectator', 0); // listing did not occupy a seat
  // Ordinary room URL in two fresh tabs: only the per-browser tokens survived.
  let defender = await enter('fresh-tab-red', 2, ['duel-defender']);
  attacker = await enter('fresh-tab-blue', 1, ['duel-attacker']);
  assert.equal(defender.joined.token, 'duel-defender');
  assert.equal(attacker.joined.token, 'duel-attacker');
  for (const { joined } of [attacker, defender]) {
    assert.deepEqual(joined.state, fired.state);
    assert.equal(joined.revision, fired.revision);
    assert.equal(joined.undo, fired.undo);
  }

  const defended = await act(attacker.socket, resolve, 1, fired.revision);
  assert.equal(defended.state.pending.type, 'DEFENDER_DECISION');
  assert.equal(defended.state.pending.dice, 2);
  assert.ok(defended.events.find(e => e.type === 'armor').faces.length);
  await stop();
  await start();
  defender = await enter('duel-defender', 2);
  attacker = await enter('duel-attacker', 1);
  for (const { joined } of [attacker, defender]) {
    assert.deepEqual(joined.state, defended.state);
    assert.deepEqual(joined.log.at(-1).events, defended.events);
    assert.equal(joined.revision, defended.revision);
  }

  assert.equal((await attacker.socket.emitWithAck('action', { ...take, revision: defended.revision })).ok, false);
  const otherView = once(attacker.socket, 'update');
  const done = await act(defender.socket, take, 2, defended.revision);
  assert.deepEqual((await otherView)[0], done);
  assert.match((await defender.socket.emitWithAck('action', { ...take, revision: defended.revision })).error, /устарело/);
  // The private RNG and deck also continue identically to the uninterrupted game.
  await stop();
  const saved = new RoomStore(dbPath);
  try {
    const final = saved.load(id);
    assert.equal(final.revision, done.revision);
    assert.deepEqual(final.game.state, JSON.parse(JSON.stringify(reference.state)));
    assert.equal(final.log.length, 3);
  } finally { saved.close(); }
});

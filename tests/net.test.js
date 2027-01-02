import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import Database from 'libsql';
import { RoomStore } from '../room-store.js';
import { io } from 'socket.io-client';
import { startServer } from '../server.js';
import { apply } from '../core/engine.js';

const emit = (s, ev, ...args) => new Promise((res) => s.emit(ev, ...args, res));
const next = (s, ev) => new Promise((res) => s.once(ev, res));
const client = (port) => new Promise((res) => { const s = io(`http://localhost:${port}`, { transports: ['websocket'], forceNew: true }); s.on('connect', () => res(s)); });
const firstMech = (state) => Object.values(state.mechs).find((m) => m.owner === state.turn.player && !m.activated && m.status === 'active'
  && apply(state, { type: 'ACTIVATE', player: state.turn.player, mechId: m.id }).ok);

test('two players share one room; the server owns turns, dice and undo', async () => {
  const srv = await startServer({ port: 0, dbPath: ':memory:' });
  const a = await client(srv.port), b = await client(srv.port), c = await client(srv.port);
  try {
    const ja = await emit(a, 'join', { room: 'r1', token: 'token-aaaaaaaa' });
    const jb = await emit(b, 'join', { room: 'r1', token: 'token-bbbbbbbb' });
    const jc = await emit(c, 'join', { room: 'r1', token: 'token-cccccccc' });
    assert.deepEqual([ja.seat, jb.seat, jc.seat], [1, 2, 0], 'seats: 1, 2, then spectators');
    assert.equal(ja.state.rngState, 0, 'rng is hidden from clients');
    assert.equal(ja.state.seed, 0);
    assert.notEqual(srv.rooms.get('r1').game.state.rngState, 0, 'the server keeps the real rng');
    const realDeck = srv.rooms.get('r1').game.state.skills.deck;
    assert.equal(ja.state.skills.deck.length, realDeck.length, 'deck size is public');
    assert.ok(ja.state.skills.deck.every((c) => c === 0), 'deck order is hidden');
    assert.ok(realDeck.some((c) => c !== 0), 'the server keeps the real deck');
    assert.deepEqual(ja.state.skills.track, srv.rooms.get('r1').game.state.skills.track, 'the track is open');

    const turn = ja.state.turn.player, [cur, other] = turn === 1 ? [a, b] : [b, a];
    const mech = firstMech(ja.state);

    // the seat comes from the connection: a forged `player` field does not help the other side
    const forged = await emit(other, 'action', { type: 'ACTIVATE', mechId: mech.id, player: turn });
    assert.equal(forged.ok, false);
    assert.equal((await emit(c, 'action', { type: 'ACTIVATE', mechId: mech.id })).ok, false, 'spectators cannot act');
    assert.equal((await emit(cur, 'action', null)).ok, false);
    assert.equal((await emit(cur, 'action', { type: 'NO_SUCH' })).ok, false);

    // a valid action reaches everybody in the room
    let seen = [next(a, 'update'), next(b, 'update'), next(c, 'update')];
    assert.equal((await emit(cur, 'action', { type: 'ACTIVATE', mechId: mech.id })).ok, true);
    let ups = await Promise.all(seen);
    for (const u of ups) { assert.equal(u.state.activation.mechId, mech.id); assert.equal(u.by, turn); assert.equal(u.state.rngState, 0); }
    assert.equal(ups[0].undo, 1, 'activation used no dice, so it can be undone');

    // undo: only the player whose turn it is
    assert.equal((await emit(other, 'undo')).ok, false);
    seen = [next(a, 'undone'), next(b, 'undone')];
    assert.equal((await emit(cur, 'undo')).ok, true);
    ups = await Promise.all(seen);
    assert.equal(ups[0].state.activation, null);
    assert.equal(ups[1].undo, 0);

    // dice are rolled on the server; after a roll there is nothing to undo
    seen = [next(other, 'update')];
    await emit(cur, 'action', { type: 'ACTIVATE', mechId: mech.id });
    await Promise.all(seen);
    seen = [next(other, 'update')];
    const roll = await emit(cur, 'action', { type: 'ROLL_PILOT' });
    if (roll.ok) {
      const [u] = await Promise.all(seen);
      assert.ok(u.events.some((e) => e.type === 'pilot_roll'));
      assert.equal(u.undo, 0);
      assert.equal(u.state.rngState, 0);
    }
    assert.equal((await emit(cur, 'undo')).ok, roll.ok ? false : true);

    // reconnect: same token → same seat, whole state and log again
    const before = srv.rooms.get('r1').log.length;
    cur.disconnect();
    const again = await client(srv.port);
    const jr = await emit(again, 'join', { room: 'r1', token: turn === 1 ? 'token-aaaaaaaa' : 'token-bbbbbbbb' });
    assert.equal(jr.seat, turn);
    assert.equal(jr.log.length, before);
    assert.equal(jr.state.activation.mechId, mech.id);

    // rooms are independent
    const d = await client(srv.port);
    const jd = await emit(d, 'join', { room: 'r2', token: 'token-dddddddd' });
    assert.equal(jd.seat, 1);
    assert.equal(jd.state.activation, null);
    assert.equal((await emit(d, 'join', { room: '../x', token: 'token-dddddddd' })).ok, false);

    // new game resets the room for both
    seen = [next(other, 'reset')];
    assert.equal((await emit(again, 'newGame')).ok, true);
    const [rs] = await Promise.all(seen);
    assert.equal(rs.state.activation, null);
    assert.equal(srv.rooms.get('r1').log.length, 0);
    // The selected map is generated once by the server for the entire room.
    seen = [next(again, 'reset'), next(other, 'reset')];
    assert.equal((await emit(other, 'newGame', 'random')).ok, true);
    const [first, second] = await Promise.all(seen);
    assert.deepEqual(first.state.map, second.state.map);
    assert.deepEqual(first.state.map, srv.rooms.get('r1').game.state.map);
    assert.notDeepEqual(first.state.map, rs.state.map);
    again.disconnect(); d.disconnect();
  } finally {
    a.disconnect(); b.disconnect(); c.disconnect();
    await srv.close();
  }
});

test('static files: only client/ and core/ are served', async () => {
  const srv = await startServer({ port: 0, dbPath: ':memory:' });
  try {
    const get = (p) => fetch(`http://localhost:${srv.port}${p}`, { redirect: 'manual' });
    assert.equal((await get('/')).status, 302);
    assert.equal((await get('/client/')).status, 200);
    assert.equal((await get('/client/img/missing-test-disabled.gif')).status, 404);
    assert.equal((await get('/core/engine.js')).status, 200);
    assert.equal((await get('/server.js')).status, 404);
    assert.equal((await get('/package.json')).status, 404);
    assert.equal((await get('/client/..%2Fserver.js')).status, 404);
    assert.equal((await get('/client/..%5Cserver.js')).status, 404);
    assert.equal((await get('/client/%5C..%5C..%5Cserver.js')).status, 404);
    assert.equal((await get('/socket.io/socket.io.js')).status, 200);
  } finally { await srv.close(); }
});

test('a live aim is scoped to the acting seat and expires with the action or connection', async () => {
  const srv = await startServer({ port: 0, dbPath: ':memory:' });
  const a = await client(srv.port), b = await client(srv.port);
  try {
    const joined = await emit(a, 'join', { room: 'aim', token: 'aim-player-a' });
    await emit(b, 'join', { room: 'aim', token: 'aim-player-b' });
    const seat = joined.state.turn.player, [actor, viewer] = seat === 1 ? [a, b] : [b, a];
    const mech = firstMech(joined.state);
    await emit(actor, 'action', { type: 'ACTIVATE', mechId: mech.id });
    const room = srv.rooms.get('aim');
    room.game.state.activation.phase = 'PLAY';
    const msg = { revision: room.revision, aim: { mechId: mech.id, weapons: [mech.weapons[0].id], dice: [],
      targetId: Object.values(joined.state.mechs).find(m => m.owner !== seat).id } };
    const logs = room.log.length;
    const shown = next(viewer, 'aim');
    actor.emit('aim', msg);
    assert.deepEqual(await shown, msg.aim);
    viewer.emit('aim', { ...msg, aim: null });
    await emit(viewer, 'action', null); // wait for earlier messages on this connection
    assert.deepEqual(room.aim, msg.aim);
    assert.equal(room.log.length, logs);

    const late = await client(srv.port);
    try {
      const snapshot = await emit(late, 'join', { room: 'aim', token: 'aim-spectator' });
      assert.deepEqual(snapshot.aim, msg.aim);
    } finally { late.close(); }
    const hidden = next(viewer, 'aim');
    actor.emit('aim', { ...msg, aim: null });
    assert.equal(await hidden, null);
    const again = next(viewer, 'aim');
    actor.emit('aim', msg);
    await again;
    const gone = next(viewer, 'aim');
    actor.disconnect();
    assert.equal(await gone, null);
    await emit(viewer, 'newGame');
    assert.equal(room.aim, null);
    assert.ok(room.revision > msg.revision);
  } finally { a.close(); b.close(); await srv.close(); }
});

test('undo and new game commit atomically, including when SQLite refuses a write', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'mm-save-'));
  const dbPath = join(dir, 'rooms.sqlite');
  const srv = await startServer({ port: 0, dbPath });
  const viewer = new RoomStore(dbPath);
  const db = new Database(dbPath);
  const socket = await client(srv.port);
  t.after(async () => {
    socket.close(); db.close(); viewer.close(); await srv.close();
    await rm(dir, { recursive: true, force: true });
  });
  const id = 'save-test';
  const joined = await emit(socket, 'join', { room: id, token: 'save-player' });
  const activate = { type: 'ACTIVATE', mechId: firstMech(joined.state).id };
  const initial = viewer.load(id);
  const live = srv.rooms.get(id);
  assert.ok((await emit(socket, 'action', activate)).ok);
  const activated = viewer.load(id);
  assert.equal(activated.game.history.length, 1);
  assert.deepEqual(activated.game.history[0], initial.game.state);

  db.exec("CREATE TRIGGER full_disk BEFORE UPDATE ON rooms BEGIN SELECT RAISE(ABORT, 'simulated save failure'); END");
  for (const [event, args] of [['undo', [1]], ['newGame', ['random', 1]]]) {
    assert.equal((await emit(socket, event, ...args)).ok, false);
    assert.deepEqual(viewer.load(id), activated);
    assert.equal(live.revision, 1);
    assert.equal(live.game.state.activation.mechId, activate.mechId);
    assert.equal(live.game.history.length, 1);
  }
  db.exec('DROP TRIGGER full_disk');
  assert.ok((await emit(socket, 'undo', 1)).ok);
  assert.deepEqual(viewer.load(id).game.state, initial.game.state);
  assert.equal(viewer.load(id).log.length, 0);
  assert.ok((await emit(socket, 'newGame', 'random', 2)).ok);
  const reset = viewer.load(id);
  assert.equal(reset.revision, 3);
  assert.deepEqual(reset.seats, initial.seats);
  assert.deepEqual(reset.game.state.map, live.game.state.map);
  assert.deepEqual(reset.game.history, []);
});

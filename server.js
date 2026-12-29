// MetalMadness network server: static files + Socket.IO rooms.
//   npm start  →  http://localhost:3000/   (PORT / HOST env vars override)
// The server is the only place where the real game state lives. Clients send actions,
// the server runs them through the same pure core (`apply`) and broadcasts the result.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, dirname, posix } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Server } from 'socket.io';
import { targetOf } from './core/state.js';
import { RoomStore } from './room-store.js';
import { Game } from './core/game.js';
import { battleIssue, serveBuildLibrary } from './build-library.js';
import { checkTeamFits, newGameState, teamSelectionState } from './client/scenario.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.css': 'text/css; charset=utf-8', '.json': 'application/json' };
const STATIC = ['/client/', '/core/'];                 // the only folders that are served
const SEATS = [1, 2];
const LOG_LIMIT = 2000, ROOM_TTL = 6 * 60 * 60 * 1000;
const ROOM_RE = /^[A-Za-z0-9_-]{1,40}$/, TOKEN_RE = /^[A-Za-z0-9_-]{8,64}$/;

// What clients see: the same JSON state minus what nobody should know in advance:
//  - the RNG (seed / rngState): otherwise a local dry run of `apply` would show the dice before the roll;
//  - the ORDER of the skill deck: only its size is public (the track and the discard pile are open).
// Legality checks and previews on the client do not depend on either.
export const publicState = (s) => ({
  ...s, seed: 0, rngState: 0,
  ...(s.skills ? { skills: { ...s.skills, deck: s.skills.deck.map(() => 0) } } : {}),
});

// apply() returns a new state. Only the undo array needs copying to stage an action before committing it.
function stagedGame(game) {
  const next = new Game(game.state);
  next.history = [...game.history];
  return next;
}

export function startServer({ port = 3000, host, dbPath = process.env.ROOM_DB_PATH ?? join(ROOT, 'data', 'rooms.sqlite') } = {}) {
  const store = new RoomStore(dbPath);
  const rooms = new Map();

  const http = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      if (url.pathname === '/api/builds') return await serveBuildLibrary(req, res, store);
      if (url.pathname === '/') { res.writeHead(302, { location: '/client/' + url.search }).end(); return; }
      if (url.pathname === '/favicon.ico') { res.writeHead(204).end(); return; }      // the browser asks for it on every page
      // URL paths always use '/': posix.normalize keeps them that way on Windows too (plain normalize turns them into '\\')
      const p = posix.normalize(decodeURIComponent(url.pathname));
      if (p.includes('..') || p.includes('\\') || p.includes('\0') || !STATIC.some((d) => p.startsWith(d))) throw new Error('forbidden');
      if ((p === '/client/' || p === '/client/index.html') && !url.searchParams.get('room') && !url.searchParams.has('local')) {
        res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-cache' }).end(await readFile(join(ROOT, 'client/rooms.html')));
        return;
      }
      const f = join(ROOT, ...(p.endsWith('/') ? p + 'index.html' : p).split('/'));
      res.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream', 'cache-control': 'no-cache' }).end(await readFile(f));
    } catch { res.writeHead(404).end('not found'); }
  });
  const io = new Server(http);

  const snapshot = (room) => ({ revision: room.revision, state: publicState(room.game.state), undo: room.game.history.length, players: SEATS.map((s) => ({ seat: s, taken: !!room.seats[s], online: (room.online[s] ?? 0) > 0 })) });
  const presence = (id, room) => io.to(id).emit('presence', snapshot(room).players);

  io.on('connection', (socket) => {
    let roomId = null, room = null, seat = 0;

    function commit(game, log, cb) {
      const next = { game, log, seats: room.seats, revision: room.revision + 1 };
      try { store.save(roomId, next); }
      catch (err) {
        console.error('Room save failed', roomId, err);
        cb({ ok: false, error: 'Не удалось сохранить партию. Повторите действие.' });
        return false;
      }
      Object.assign(room, next, { aim: null, aimSocket: null, touched: Date.now() });
      cb({ ok: true });
      return true;
    }

    function currentRevision(revision, cb) {
      if (revision === undefined || revision === room.revision) return true; // legacy clients omit it
      cb({ ok: false, error: 'Партия уже изменилась. Действие устарело.' });
      return false;
    }

    socket.on('listRooms', (claims, cb) => {
      if (typeof cb !== 'function') return;
      if (!Array.isArray(claims) || !claims.every(c => typeof c?.id === 'string' && ROOM_RE.test(c.id)
        && typeof c.token === 'string' && TOKEN_RE.test(c.token))) return cb({ ok: false, error: 'Некорректный запрос комнат' });
      try { cb({ ok: true, rooms: store.list(claims) }); }
      catch (err) {
        console.error('Room list failed', err);
        cb({ ok: false, error: 'Не удалось загрузить комнаты.' });
      }
    });

    socket.on('join', (msg, cb) => {
      if (typeof cb !== 'function') return;
      if (room) return cb({ ok: false, error: 'already joined' });
      const id = msg?.room, token = msg?.token;
      if (typeof id !== 'string' || typeof token !== 'string' || !ROOM_RE.test(id) || !TOKEN_RE.test(token)) return cb({ ok: false, error: 'bad room or token' });
      try {
        const next = rooms.get(id) ?? {
          ...(store.load(id) ?? { game: new Game(msg.libraryTeams === true ? teamSelectionState('standard', 'legacy') : newGameState()), revision: 0, log: [], seats: {} }),
          online: {}, aim: null, aimSocket: null,
        };
        // A tab or explicit return link has priority. A fresh tab can reclaim a remembered offline seat.
        const remembered = Array.isArray(msg.remembered) ? msg.remembered.slice(0, SEATS.length) : [];
        const known = SEATS.filter(s => next.seats[s] && remembered.includes(next.seats[s]));
        seat = SEATS.find(s => next.seats[s] === token)
          ?? known.find(s => !next.online[s])
          ?? SEATS.find(s => !next.seats[s])
          ?? (known.length === 1 ? known[0] : 0);
        if (seat && !next.seats[seat]) {
          const seats = { ...next.seats, [seat]: token };
          store.save(id, { ...next, seats });
          next.seats = seats;
        }
        room = next;
        roomId = id;
        rooms.set(id, room);
      } catch (err) {
        console.error('Room open failed', id, err);
        return cb({ ok: false, error: 'Не удалось открыть сохранение комнаты.' });
      }
      if (seat) room.online[seat] = (room.online[seat] ?? 0) + 1;
      room.touched = Date.now();
      socket.join(id);
      cb({ ok: true, seat, ...(seat && { token: room.seats[seat] }), aim: room.aim, log: room.log, ...snapshot(room) });
      presence(id, room);
    });

    socket.on('aim', (message) => {
      if (!room || !seat || message?.revision !== room.revision) return;
      const s = room.game.state, a = s.activation;
      const mech = a && s.mechs[a.mechId];
      if (mech?.owner !== seat || a.phase !== 'PLAY' || a.attack || s.pending || s.winner !== null) return;
      const aim = message.aim;
      if (aim === null) {
        if (room.aimSocket !== socket.id) return;
        room.aim = null;
        room.aimSocket = null;
      } else {
        if (aim?.mechId !== mech.id || typeof aim.targetId !== 'string' || aim.targetId.length > 100) return;
        const target = targetOf(s, aim.targetId);
        if (target?.status !== 'active' || target.id !== aim.targetId || !target.pos || target.owner === seat) return;
        const validIds = (ids, available) => Array.isArray(ids) && ids.length <= available.length &&
          new Set(ids).size === ids.length && ids.every(id => available.some(item => item.id === id));
        if (!validIds(aim.weapons, mech.weapons) || !aim.weapons.length || !validIds(aim.dice, a.pool)) return;
        room.aim = { mechId: mech.id, targetId: target.id, weapons: aim.weapons, dice: aim.dice };
        room.aimSocket = socket.id;
      }
      socket.to(roomId).emit('aim', room.aim);
    });

    socket.on('action', (a, cb) => {
      if (typeof cb !== 'function') return;
      if (!room) return cb({ ok: false, error: 'not in a room' });
      if (!seat) return cb({ ok: false, error: 'spectators cannot act' });
      if (!a || typeof a !== 'object' || typeof a.type !== 'string') return cb({ ok: false, error: 'bad action' });
      if (!currentRevision(a.revision, cb)) return;
      if (room.game.state.teamSelection) return cb({ ok: false, error: 'Идёт выбор команд' });
      const game = stagedGame(room.game);
      let r;
      try { r = game.dispatch({ ...a, player: seat }); }      // the seat comes from the connection, never from the message
      catch (e) { console.error('action failed', a, e); return cb({ ok: false, error: 'bad action' }); }
      if (!r.ok) return cb({ ok: false, error: r.error });
      const log = room.log.concat({ type: a.type, by: seat, events: r.events }).slice(-LOG_LIMIT);
      if (!commit(game, log, cb)) return;
      io.to(roomId).emit('update', { type: a.type, by: seat, events: r.events, ...snapshot(room) });
    });

    // Undo follows the hot-seat rule (Game): back to the last action that rolled dice; only the player whose turn it is may undo.
    socket.on('undo', (revision, cb) => {
      if (typeof revision === 'function') { cb = revision; revision = undefined; }
      if (typeof cb !== 'function') return;
      const s = room?.game.state;
      if (!room || !seat) return cb({ ok: false, error: 'not a player' });
      if (!currentRevision(revision, cb)) return;
      if (!room.game.canUndo() || s.pending || s.turn.player !== seat) return cb({ ok: false, error: 'nothing to undo' });
      const game = stagedGame(room.game);
      game.undo();
      if (!commit(game, room.log.slice(0, -1), cb)) return;
      io.to(roomId).emit('undone', { by: seat, ...snapshot(room) });
    });

    socket.on('newGame', (mapMode, revision, cb) => {
      // Clients predating the map selector send only the acknowledgement callback.
      if (typeof revision === 'function') { cb = revision; revision = undefined; }
      if (typeof mapMode === 'function') { cb = mapMode; mapMode = 'standard'; }
      if (typeof cb !== 'function') return;
      if (!room || !seat) return cb({ ok: false, error: 'not a player' });
      if (!currentRevision(revision, cb)) return;
      const library = mapMode?.libraryTeams === true;
      const deployment = mapMode?.deployment === true;
      if (typeof mapMode === 'object') mapMode = mapMode?.mapMode;
      if (mapMode !== 'standard' && mapMode !== 'random') return cb({ ok: false, error: 'unknown map mode' });
      let game;
      try { game = new Game(library ? teamSelectionState(mapMode, room.game.state.lineMode) : newGameState(undefined, mapMode, room.game.state.lineMode, deployment)); }
      catch (err) {
        console.error('New game creation failed', err);
        return cb({ ok: false, error: 'Не удалось создать карту' });
      }
      if (!commit(game, [], cb)) return;
      io.to(roomId).emit('reset', { by: seat, ...snapshot(room) });
    });

    socket.on('pickTeam', (ids, setupId, revision, cb) => {
      if (typeof cb !== 'function') return;
      const state = room?.game.state, setup = state?.teamSelection;
      if (!seat || !setup) return cb({ ok: false, error: 'Выбор команды недоступен' });
      if (setup.id !== setupId || !Number.isSafeInteger(revision)) return cb({ ok: false, error: 'Выбор команды устарел' });
      if (setup.teams[seat] && !currentRevision(revision, cb)) return;
      if (!Array.isArray(ids) || !ids.length || ids.length > 4 * state.map.height ||
          !ids.every(id => Number.isSafeInteger(id) && id > 0)) return cb({ ok: false, error: 'Выбери команду, которая поместится в зоне расстановки' });
      try {
        const teams = { ...setup.teams, [seat]: ids };
        const forces = {};
        for (const [owner, picks] of Object.entries(teams)) {
          forces[owner] = picks.map(id => {
            const entry = store.getBuild(id);
            if (!entry) throw new Error('Сборка отсутствует в библиотеке');
            const issue = battleIssue(entry.build);
            if (issue) throw new Error(issue);
            return entry;
          });
        }
        checkTeamFits(forces[seat], setup.mapMode);
        let next;
        if (forces[1] && forces[2]) {
          next = newGameState(undefined, setup.mapMode, state.lineMode, true, forces);
        } else {
          next = structuredClone(state);
          next.teamSelection.teams = teams;
          next.turn.player = seat === 1 ? 2 : 1;
        }
        if (commit(new Game(next), [], cb)) io.to(roomId).emit('reset', { by: seat, ...snapshot(room) });
      } catch (err) { cb({ ok: false, error: err.message }); }
    });

    socket.on('disconnect', () => {
      if (!room) return;
      if (room.aimSocket === socket.id) {
        room.aim = null;
        room.aimSocket = null;
        socket.to(roomId).emit('aim', null);
      }
      if (seat) room.online[seat] = Math.max(0, (room.online[seat] ?? 1) - 1);
      presence(roomId, room);
    });
  });

  const sweep = setInterval(() => {                      // evict idle rooms from RAM; the SQLite snapshot remains
    for (const [id, r] of rooms) if (Date.now() - r.touched > ROOM_TTL && !io.sockets.adapter.rooms.has(id)) rooms.delete(id);
  }, 10 * 60 * 1000);
  sweep.unref();

  return new Promise((resolve) => http.listen(port, host, () => resolve({
    port: http.address().port, rooms,
    close: () => new Promise((done) => { clearInterval(sweep); io.close(() => { store.close(); done(); }); }),
  })));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { port } = await startServer({ port: +(process.env.PORT ?? 3000), host: process.env.HOST });
  console.log(`MetalMadness: http://localhost:${port}/`);
}

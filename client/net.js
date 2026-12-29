// Network layer of the client. When the page is served by server.js, Socket.IO is available and the game
// runs in a room; otherwise (file://, the single-file build, ?local) connect() resolves to null and the client stays hot-seat.
export const randomId = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');

function loadIo() {
  return new Promise((resolve) => {
    if (globalThis.io) return resolve(globalThis.io);
    const s = document.createElement('script');
    s.src = '/socket.io/socket.io.js';
    s.onload = () => resolve(globalThis.io ?? null);
    s.onerror = () => resolve(null);
    document.head.append(s);
  });
}

// handlers: { joined(msg), update(msg), undone(msg), reset(msg), presence(players), status(online) }
export async function connect(handlers) {
  const q = new URLSearchParams(location.search);
  if (!location.protocol.startsWith('http') || q.has('local')) return null;
  const io = await loadIo();
  if (!io) return null;

  let room = q.get('room');
  if (!room) { room = randomId(6); q.set('room', room); history.replaceState(null, '', `${location.pathname}?${q}`); }
  // A personal return link carries the seat token in its fragment. Ordinary room links stay shareable.
  const url = new URL(location.href);
  const returned = new URLSearchParams(url.hash.slice(1)).get('seat');
  url.hash = '';
  const link = url.href;
  let token = /^[A-Za-z0-9_-]{8,64}$/.test(returned ?? '') ? returned : null;
  const key = 'mm.seat.' + room;
  try {
    token ??= sessionStorage.getItem(key) ?? randomId(24);
    sessionStorage.setItem(key, token);
    if (returned) history.replaceState(null, '', link);
  } catch { token ??= randomId(24); }

  // Remember confirmed seats per room and per player. Separate keys let two test tabs keep both places.
  function rememberedTokens() {
    try { return [1, 2].map(seat => localStorage.getItem(key + '.' + seat)).filter(Boolean); }
    catch { return []; }
  }

  let remembered = returned ? [] : rememberedTokens();
  const socket = io();
  const net = { room, seat: 0, online: false, players: [], link, returnLink: link + '#seat=' + token };
  let revision, lastAim = 'null';
  function syncRevision(message) {
    revision = message.revision;
    lastAim = 'null';
  }
  net.shareAim = aim => {
    if (!net.online || !net.seat) return;
    const key = JSON.stringify(aim);
    if (key === lastAim) return;
    lastAim = key;
    socket.emit('aim', { revision, aim });
  };
  const ack = (cb) => (r) => cb?.(r ?? { ok: false, error: 'no answer' });
  net.action = (a, cb) => socket.timeout(8000).emit('action', { ...a, revision }, (err, r) => ack(cb)(err ? { ok: false, error: 'сервер не отвечает' } : r));
  net.pickTeam = (ids, setupId, cb) => socket.timeout(8000).emit('pickTeam', ids, setupId, revision, (err, r) => ack(cb)(err ? { ok: false, error: 'Сервер не отвечает' } : r));
  net.undo = (cb) => socket.timeout(8000).emit('undo', revision, (err, r) => ack(cb)(err ? { ok: false, error: 'сервер не отвечает' } : r));
  net.newGame = (mapMode, cb) => socket.timeout(8000).emit('newGame', mapMode, revision, (err, r) => ack(cb)(err ? { ok: false, error: 'сервер не отвечает' } : r));

  socket.on('connect', () => {                 // also fires after every reconnect: the server sends the whole state again
    socket.emit('join', { room, token, remembered, libraryTeams: q.get('teams') === 'library' }, (r) => {
      if (!r?.ok) { handlers.status?.(false, r?.error); return; }
      net.seat = r.seat; net.online = true; net.players = r.players;
      remembered = []; // subsequent reconnects use this tab's own identity
      if (r.seat) {
        token = r.token ?? token;
        net.returnLink = link + '#seat=' + token;
        try { sessionStorage.setItem(key, token); } catch {}
        try { localStorage.setItem(key + '.' + r.seat, token); } catch {}
      }
      syncRevision(r);
      handlers.joined(r);
    });
  });
  socket.on('disconnect', () => { net.online = false; handlers.status?.(false); });
  socket.on('aim', aim => handlers.aim(aim));
  socket.on('update', (m) => { syncRevision(m); net.players = m.players; handlers.update(m); });
  socket.on('undone', (m) => { syncRevision(m); net.players = m.players; handlers.undone(m); });
  socket.on('reset', (m) => { syncRevision(m); net.players = m.players; handlers.reset(m); });
  socket.on('presence', (p) => { net.players = p; handlers.presence?.(p); });
  return net;
}

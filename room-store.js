// One atomic SQLite write contains everything needed to resume a room, including private game state.
import Database from 'libsql';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { Game } from './core/game.js';

export class RoomStore {
  constructor(path) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.db = new Database(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      CREATE TABLE IF NOT EXISTS builds (id INTEGER PRIMARY KEY, name TEXT NOT NULL, data TEXT NOT NULL, UNIQUE(name, data));
      CREATE TABLE IF NOT EXISTS rooms (id TEXT PRIMARY KEY, snapshot TEXT NOT NULL);
    `);
    this.lookup = this.db.prepare('SELECT snapshot FROM rooms WHERE id = ?');
    this.summary = this.db.prepare(`
      SELECT rooms.id, json_type(snapshot, '$.state.teamSelection') IS NOT NULL AS choosing, json_extract(snapshot, '$.state.round') AS round,
        coalesce(json_extract(snapshot, '$.state.pending.player'), json_extract(snapshot, '$.state.turn.player')) AS player,
        json_extract(snapshot, '$.state.winner') AS winner, json_extract(snapshot, '$.savedAt') AS savedAt
      FROM json_each(?) AS claim JOIN rooms ON rooms.id = json_extract(claim.value, '$.id')
      WHERE json_extract(claim.value, '$.token') IN (json_extract(snapshot, '$.seats."1"'), json_extract(snapshot, '$.seats."2"'))
      GROUP BY rooms.id ORDER BY savedAt DESC, rooms.id
    `);
    this.upsert = this.db.prepare('INSERT INTO rooms (id, snapshot) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET snapshot = excluded.snapshot');
  }

  addBuild({ name, build }) {
    const data = JSON.stringify(build);
    this.db.prepare('INSERT INTO builds(name,data) VALUES (?,?) ON CONFLICT(name,data) DO NOTHING').run(name, data);
    return this.db.prepare('SELECT id FROM builds WHERE name=? AND data=?').get(name, data).id;
  }

  listBuilds() {
    return this.db.prepare('SELECT id,name,data FROM builds ORDER BY id DESC').all()
      .map(({ id, name, data }) => ({ id, name, build: JSON.parse(data) }));
  }

  getBuild(id) {
    const row = this.db.prepare('SELECT name,data FROM builds WHERE id=?').get(id);
    return row && { name: row.name, build: JSON.parse(row.data) };
  }

  load(id) {
    const row = this.lookup.get(id);
    if (!row) return null;
    const { version, state, history, revision, log, seats } = JSON.parse(row.snapshot);
    if (version !== 1 || !state?.mechs || !Array.isArray(history) || !Array.isArray(log) || !seats || !Number.isSafeInteger(revision)) {
      throw new Error('Invalid room snapshot');
    }
    const game = new Game(state);
    game.history = history;
    return { game, revision, log, seats };
  }

  list(claims) {
    return this.summary.all(JSON.stringify(claims)).map(({ choosing, ...room }) => choosing ? { ...room, teamSelection: true } : room);
  }

  save(id, { game, revision, log, seats }) {
    this.upsert.run(id, JSON.stringify({ version: 1, savedAt: Date.now(), state: game.state, history: game.history, revision, log, seats }));
  }

  close() { this.db.close(); }
}

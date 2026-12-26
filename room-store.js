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
      CREATE TABLE IF NOT EXISTS rooms (id TEXT PRIMARY KEY, snapshot TEXT NOT NULL);
    `);
    this.lookup = this.db.prepare('SELECT snapshot FROM rooms WHERE id = ?');
    this.upsert = this.db.prepare('INSERT INTO rooms (id, snapshot) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET snapshot = excluded.snapshot');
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

  save(id, { game, revision, log, seats }) {
    this.upsert.run(id, JSON.stringify({ version: 1, state: game.state, history: game.history, revision, log, seats }));
  }

  close() { this.db.close(); }
}

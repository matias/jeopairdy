import { DatabaseSync } from 'node:sqlite';
export class Store {
  db: DatabaseSync;
  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec(
      'PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS saves (id TEXT PRIMARY KEY, data TEXT NOT NULL)',
    );
  }
  put(id: string, value: unknown) {
    this.db
      .prepare('INSERT OR REPLACE INTO saves VALUES (?,?)')
      .run(id, JSON.stringify(value));
  }
  get<T>(id: string, fallback: T): T {
    const row = this.db.prepare('SELECT data FROM saves WHERE id=?').get(id);
    return row ? JSON.parse(String(row.data)) : fallback;
  }
}

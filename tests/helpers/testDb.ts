import Database from 'better-sqlite3';
import { initSchema } from '../../server/db/database.ts';

/** Creates an isolated in-memory SQLite database with the full schema applied. */
export function createTestDb(): Database.Database {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  initSchema(db);
  return db;
}

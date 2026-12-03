import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createSchema } from './schema.js';
import { seedDatabase } from './seed.js';

let _db: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (_db) return _db;
  const dbPath = process.env.DATABASE_PATH
    ? path.resolve(process.cwd(), process.env.DATABASE_PATH)
    : path.resolve(process.cwd(), 'database', 'wateen.db');

  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  _db = new DatabaseSync(dbPath);
  createSchema(_db);
  seedDatabase(_db);
  return _db;
}

export function resetDemoDatabase(actorUserId: number): void {
  const db = getDb();
  const dbPath = process.env.DATABASE_PATH
    ? path.resolve(process.cwd(), process.env.DATABASE_PATH)
    : path.resolve(process.cwd(), 'database', 'wateen.db');
  db.close();
  _db = null;
  for (const suffix of ['', '-wal', '-shm']) {
    const f = dbPath + suffix;
    if (fs.existsSync(f)) {
      fs.unlinkSync(f);
    }
  }
  const fresh = getDb();
  fresh
    .prepare(
      `INSERT INTO AuditLogs (user_id, role_code, action, resource, outcome, details_json) VALUES (?, 'tech_supervisor', 'DEMO_RESET', 'database', 'success', ?)`
    )
    .run(actorUserId, JSON.stringify({ reset_at: new Date().toISOString() }));
}

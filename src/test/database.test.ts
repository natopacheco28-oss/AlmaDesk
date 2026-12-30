import { afterEach, describe, expect, it } from 'vitest';

import { migrate, openDatabase, SCHEMA_VERSION, type Db } from '../electron/db/database.js';

const databases: Db[] = [];

function memoryDatabase() {
  const database = openDatabase(':memory:');
  databases.push(database);
  return database;
}

afterEach(() => {
  for (const database of databases.splice(0)) database.close();
});

describe('SQLite migrations', () => {
  it('creates the current schema, indexes and foreign keys', () => {
    const database = memoryDatabase();
    expect(database.pragma('user_version', { simple: true })).toBe(SCHEMA_VERSION);
    expect(database.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(database.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_appointments_starts_at'").get()).toBeTruthy();
    const columns = database.pragma('table_info(appointments)') as Array<{ name: string }>;
    expect(columns.some(column => column.name === 'fee')).toBe(true);
  });

  it('is idempotent and rejects orphaned clinical records', () => {
    const database = memoryDatabase();
    expect(() => migrate(database)).not.toThrow();
    expect(() => database.prepare(`
      INSERT INTO appointments (
        id, patient_id, starts_at, ends_at, modality, status, created_at, updated_at
      ) VALUES ('a1', 'missing', '2030-01-01T10:00:00.000Z', '2030-01-01T11:00:00.000Z', 'in_person', 'scheduled', '', '')
    `).run()).toThrow();
  });
});

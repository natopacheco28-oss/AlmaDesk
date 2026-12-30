import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type Db = Database.Database;

export const SCHEMA_VERSION = 3;

let db: Db | undefined;
let configuredPath: string | undefined;

/** Configure the on-disk location before the first getDb() call. */
export function configureDatabase(filePath: string) {
  if (db && configuredPath !== filePath) {
    throw new Error('La base de datos ya está abierta con otra ruta.');
  }

  configuredPath = filePath;
}

export function openDatabase(filePath: string): Db {
  if (filePath !== ':memory:') {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
  }

  const database = new Database(filePath);
  database.pragma('foreign_keys = ON');
  database.pragma('busy_timeout = 5000');
  database.pragma('journal_mode = WAL');
  migrate(database);
  return database;
}

export function getDb(): Db {
  if (!db) {
    const filePath = configuredPath ?? process.env.ALMADESK_DB_PATH ?? path.join(
      os.homedir(),
      '.almadesk',
      'almadesk.sqlite'
    );
    db = openDatabase(filePath);
  }

  return db;
}

export function closeDatabase() {
  db?.close();
  db = undefined;
  configuredPath = undefined;
}

/**
 * Versioned, idempotent migrations. Version 1 creates the original tables;
 * version 2 adds query indexes; version 3 adds optional appointment fees.
 */
export function migrate(database: Db) {
  const currentVersion = database.pragma('user_version', { simple: true }) as number;

  if (currentVersion > SCHEMA_VERSION) {
    throw new Error(`La base usa una versión (${currentVersion}) no compatible.`);
  }

  if (currentVersion < 1) {
    database.transaction(() => {
      database.exec(`
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          username TEXT UNIQUE NOT NULL,
          display_name TEXT NOT NULL,
          role TEXT NOT NULL CHECK(role IN ('admin', 'psychologist', 'assistant')),
          password_hash TEXT NOT NULL,
          recovery_hash TEXT,
          active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS patients (
          id TEXT PRIMARY KEY,
          full_name TEXT NOT NULL,
          phone TEXT NOT NULL,
          email TEXT,
          birth_date TEXT,
          emergency_contact TEXT,
          emergency_phone TEXT,
          background TEXT,
          consent INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          active INTEGER NOT NULL DEFAULT 1,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS appointments (
          id TEXT PRIMARY KEY,
          patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
          starts_at TEXT NOT NULL,
          ends_at TEXT NOT NULL,
          modality TEXT NOT NULL CHECK(modality IN ('in_person', 'online')),
          status TEXT NOT NULL CHECK(status IN ('scheduled', 'confirmed', 'completed', 'cancelled', 'no_show')),
          reason TEXT,
          notes TEXT,
          fee REAL CHECK(fee IS NULL OR fee >= 0),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS session_notes (
          id TEXT PRIMARY KEY,
          patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
          appointment_id TEXT REFERENCES appointments(id) ON DELETE RESTRICT,
          date TEXT NOT NULL,
          template TEXT NOT NULL CHECK(template IN ('SOAP', 'DAP')),
          subjective TEXT NOT NULL DEFAULT '',
          objective TEXT NOT NULL DEFAULT '',
          assessment TEXT NOT NULL DEFAULT '',
          plan TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS payments (
          id TEXT PRIMARY KEY,
          patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
          appointment_id TEXT REFERENCES appointments(id) ON DELETE RESTRICT,
          amount REAL NOT NULL CHECK(amount > 0),
          paid_at TEXT NOT NULL,
          method TEXT NOT NULL,
          note TEXT,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS audit_log (
          id TEXT PRIMARY KEY,
          event TEXT NOT NULL,
          actor_id TEXT,
          entity_type TEXT,
          entity_id TEXT,
          created_at TEXT NOT NULL
        );
      `);

      // Databases created by the first prototype may not have these columns.
      ensureColumn(database, 'users', 'recovery_hash', 'TEXT');
      ensureColumn(database, 'users', 'updated_at', "TEXT NOT NULL DEFAULT ''");
      ensureColumn(database, 'patients', 'updated_at', "TEXT NOT NULL DEFAULT ''");
      ensureColumn(database, 'appointments', 'created_at', "TEXT NOT NULL DEFAULT ''");
      ensureColumn(database, 'appointments', 'updated_at', "TEXT NOT NULL DEFAULT ''");
      ensureColumn(database, 'session_notes', 'created_at', "TEXT NOT NULL DEFAULT ''");
      ensureColumn(database, 'session_notes', 'updated_at', "TEXT NOT NULL DEFAULT ''");
      ensureColumn(database, 'payments', 'created_at', "TEXT NOT NULL DEFAULT ''");
      ensureColumn(database, 'audit_log', 'actor_id', 'TEXT');
      ensureColumn(database, 'audit_log', 'entity_type', 'TEXT');
      ensureColumn(database, 'audit_log', 'entity_id', 'TEXT');
      database.pragma('user_version = 1');
    })();
  }

  if (currentVersion < 2) {
    database.transaction(() => {
      database.exec(`
        CREATE INDEX IF NOT EXISTS idx_patients_active_name
          ON patients(active, full_name);
        CREATE INDEX IF NOT EXISTS idx_appointments_starts_at
          ON appointments(starts_at);
        CREATE INDEX IF NOT EXISTS idx_appointments_patient
          ON appointments(patient_id, starts_at);
        CREATE INDEX IF NOT EXISTS idx_appointments_status
          ON appointments(status, starts_at);
        CREATE INDEX IF NOT EXISTS idx_notes_patient_date
          ON session_notes(patient_id, date);
        CREATE INDEX IF NOT EXISTS idx_payments_patient_date
          ON payments(patient_id, paid_at);
        CREATE INDEX IF NOT EXISTS idx_payments_paid_at
          ON payments(paid_at);
        CREATE INDEX IF NOT EXISTS idx_audit_created_at
          ON audit_log(created_at);
      `);
      database.pragma('user_version = 2');
    })();
  }

  if (currentVersion < 3) {
    database.transaction(() => {
      ensureColumn(database, 'appointments', 'fee', 'REAL CHECK(fee IS NULL OR fee >= 0)');
      database.pragma('user_version = 3');
    })();
  }
}

function ensureColumn(
  database: Db,
  table: string,
  column: string,
  definition: string
) {
  const columns = database.pragma(`table_info(${table})`) as Array<{ name: string }>;
  if (!columns.some(item => item.name === column)) {
    database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

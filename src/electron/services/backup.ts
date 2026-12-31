import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync
} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { dialog } from 'electron';

import type { BackupResult } from '../../shared/types.js';
import { backupPassphraseSchema } from '../../shared/validation.js';
import { getDb, openDatabase, type Db } from '../db/database.js';
import { decryptField, encryptField } from '../security/field-crypto.js';

const MAGIC = Buffer.from('ALMADESK2', 'ascii');
const SALT_LENGTH = 16;
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const MAX_BACKUP_BYTES = 100 * 1024 * 1024;

const TABLE_COLUMNS = {
  users: [
    'id', 'username', 'display_name', 'role', 'password_hash', 'recovery_hash',
    'active', 'created_at', 'updated_at'
  ],
  patients: [
    'id', 'full_name', 'phone', 'email', 'birth_date', 'emergency_contact',
    'emergency_phone', 'background', 'consent', 'created_at', 'active', 'updated_at'
  ],
  appointments: [
    'id', 'patient_id', 'starts_at', 'ends_at', 'modality', 'status', 'reason',
    'notes', 'fee', 'created_at', 'updated_at'
  ],
  session_notes: [
    'id', 'patient_id', 'appointment_id', 'date', 'template', 'subjective',
    'objective', 'assessment', 'plan', 'created_at', 'updated_at'
  ],
  payments: [
    'id', 'patient_id', 'appointment_id', 'amount', 'paid_at', 'method', 'note', 'created_at'
  ],
  settings: ['key', 'value'],
  audit_log: ['id', 'event', 'actor_id', 'entity_type', 'entity_id', 'created_at']
} as const;

type TableName = keyof typeof TABLE_COLUMNS;
type Row = Record<string, unknown>;

export interface BackupPayload {
  format: 'AlmaDesk';
  version: 1;
  createdAt: string;
  schemaVersion: number;
  tables: Record<TableName, Row[]>;
}

const TABLE_ORDER: TableName[] = [
  'users',
  'patients',
  'appointments',
  'session_notes',
  'payments',
  'settings',
  'audit_log'
];

const DELETE_ORDER: TableName[] = [
  'session_notes',
  'payments',
  'appointments',
  'patients',
  'users',
  'settings',
  'audit_log'
];

const SENSITIVE_FIELDS: Record<string, string[]> = {
  patients: ['email', 'birth_date', 'emergency_contact', 'emergency_phone', 'background'],
  appointments: ['notes'],
  session_notes: ['subjective', 'objective', 'assessment', 'plan'],
  payments: ['note']
};

function isRecord(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function deriveKey(passphrase: string, salt: Buffer) {
  return scryptSync(passphrase, salt, 32, { N: 16384, r: 8, p: 1 });
}

function encodePayload(payload: BackupPayload, passphrase: string) {
  const salt = randomBytes(SALT_LENGTH);
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(passphrase, salt), iv, {
    authTagLength: TAG_LENGTH
  });
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(payload), 'utf8'),
    cipher.final()
  ]);

  return Buffer.concat([MAGIC, salt, iv, cipher.getAuthTag(), encrypted]);
}

function validatePayloadShape(value: unknown): asserts value is BackupPayload {
  if (!isRecord(value) || value.format !== 'AlmaDesk' || value.version !== 1) {
    throw new Error('Formato de respaldo no válido.');
  }
  if (typeof value.createdAt !== 'string' || typeof value.schemaVersion !== 'number') {
    throw new Error('Los metadatos del respaldo no son válidos.');
  }
  if (!isRecord(value.tables)) throw new Error('El contenido del respaldo está incompleto.');

  for (const table of TABLE_ORDER) {
    const rows = value.tables[table];
    if (!Array.isArray(rows) || rows.length > 100_000) {
      throw new Error(`La tabla ${table} del respaldo no es válida.`);
    }

    const columns = TABLE_COLUMNS[table] as readonly string[];
    for (const row of rows as unknown[]) {
      if (!isRecord(row)) throw new Error(`Fila no válida en ${table}.`);
      const keys = Object.keys(row);
      if (keys.length !== columns.length || columns.some(column => !Object.hasOwn(row, column))) {
        throw new Error(`Columnas incompletas en ${table}.`);
      }
      for (const [column, item] of Object.entries(row)) {
        if (item !== null && !['string', 'number'].includes(typeof item)) {
          throw new Error(`Valor no válido en ${table}.${column}.`);
        }
        if (typeof item === 'number' && !Number.isFinite(item)) {
          throw new Error(`Número no válido en ${table}.${column}.`);
        }
      }
      const primaryKey = table === 'settings' ? 'key' : 'id';
      if (typeof row[primaryKey] !== 'string' || !(row[primaryKey] as string).trim()) {
        throw new Error(`Identificador no válido en ${table}.`);
      }
    }
  }

  const users = value.tables.users as Row[];
  if (!users.some(row => row.role === 'admin' && row.active === 1)) {
    throw new Error('El respaldo debe incluir al menos un administrador activo.');
  }
}

export function validateBackupPayload(payload: BackupPayload) {
  validatePayloadShape(payload);
  validateWithTemporaryDatabase(payload);
}

function validateWithTemporaryDatabase(payload: BackupPayload) {
  const temporary = openDatabase(':memory:');
  try {
    for (const table of TABLE_ORDER) {
      insertRows(temporary, table, payload.tables[table], false);
    }
    const violations = temporary.pragma('foreign_key_check') as unknown[];
    if (violations.length) throw new Error('El respaldo contiene relaciones incompletas.');
  } finally {
    temporary.close();
  }
}

function insertRows(database: Db, table: TableName, rows: Row[], encryptSensitive: boolean) {
  const columns = TABLE_COLUMNS[table] as readonly string[];
  const sensitive = new Set(SENSITIVE_FIELDS[table] ?? []);
  const statement = database.prepare(
    `INSERT INTO ${table} (${columns.join(',')}) VALUES (${columns.map((_, index) => `@p${index}`).join(',')})`
  );

  for (const row of rows) {
    const params: Record<string, unknown> = {};
    columns.forEach((column, index) => {
      let value = row[column];
      if (encryptSensitive && sensitive.has(column) && typeof value === 'string') {
        value = encryptField(value);
      }
      params[`p${index}`] = value;
    });
    statement.run(params);
  }
}

function rowsForBackup(database: Db, table: TableName): Row[] {
  const rows = database.prepare(`SELECT * FROM ${table}`).all() as Row[];
  const sensitive = SENSITIVE_FIELDS[table] ?? [];
  return rows.map(row => {
    const copy = { ...row };
    for (const field of sensitive) {
      if (typeof copy[field] === 'string') copy[field] = decryptField(copy[field] as string);
    }
    return copy;
  });
}

function makePayload(database: Db): BackupPayload {
  const tables = {} as Record<TableName, Row[]>;
  for (const table of TABLE_ORDER) tables[table] = rowsForBackup(database, table);
  return {
    format: 'AlmaDesk',
    version: 1,
    createdAt: new Date().toISOString(),
    schemaVersion: database.pragma('user_version', { simple: true }) as number,
    tables
  };
}

/** Pure cryptographic helpers are exported to make integrity tests possible. */
export function encryptBackupPayload(payload: BackupPayload, passphrase: string) {
  backupPassphraseSchema.parse(passphrase);
  validatePayloadShape(payload);
  return encodePayload(payload, passphrase);
}

export function decryptBackupPayload(buffer: Buffer, passphrase: string): BackupPayload {
  backupPassphraseSchema.parse(passphrase);
  if (buffer.length > MAX_BACKUP_BYTES) throw new Error('El archivo de respaldo es demasiado grande.');
  const minimum = MAGIC.length + SALT_LENGTH + IV_LENGTH + TAG_LENGTH + 1;
  if (buffer.length < minimum || !buffer.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error('Formato de respaldo no válido.');
  }

  const saltStart = MAGIC.length;
  const ivStart = saltStart + SALT_LENGTH;
  const tagStart = ivStart + IV_LENGTH;
  const dataStart = tagStart + TAG_LENGTH;
  const salt = buffer.subarray(saltStart, ivStart);
  const iv = buffer.subarray(ivStart, tagStart);
  const tag = buffer.subarray(tagStart, dataStart);
  const encrypted = buffer.subarray(dataStart);

  try {
    const decipher = createDecipheriv('aes-256-gcm', deriveKey(passphrase, salt), iv, {
      authTagLength: TAG_LENGTH
    });
    decipher.setAuthTag(tag);
    const json = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    const payload: unknown = JSON.parse(json);
    validatePayloadShape(payload);
    return payload;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('El contenido')) throw error;
    throw new Error('La frase de respaldo es incorrecta o el archivo está dañado.');
  }
}

export async function exportBackup(passphraseValue: string): Promise<BackupResult> {
  const passphrase = backupPassphraseSchema.parse(passphraseValue);
  const database = getDb();
  const result = await dialog.showSaveDialog({
    defaultPath: `AlmaDesk-respaldo-${new Date().toISOString().slice(0, 10)}.alma`,
    filters: [{ name: 'Respaldo cifrado AlmaDesk', extensions: ['alma'] }]
  });
  if (result.canceled || !result.filePath) return { ok: false, message: 'Exportación cancelada.' };

  if (fs.existsSync(result.filePath)) {
    const confirmation = await dialog.showMessageBox({
      type: 'warning',
      buttons: ['Cancelar', 'Reemplazar'],
      defaultId: 0,
      message: 'El archivo ya existe. ¿Deseas reemplazarlo?'
    });
    if (confirmation.response !== 1) return { ok: false, message: 'Exportación cancelada.' };
  }

  const payload = makePayload(database);
  const encrypted = encodePayload(payload, passphrase);
  fs.writeFileSync(result.filePath, encrypted);
  return { ok: true, filePath: result.filePath };
}

export async function importBackup(passphraseValue: string): Promise<BackupResult> {
  const passphrase = backupPassphraseSchema.parse(passphraseValue);
  const result = await dialog.showOpenDialog({
    properties: ['openFile'],
    filters: [{ name: 'Respaldo cifrado AlmaDesk', extensions: ['alma'] }]
  });
  if (result.canceled || !result.filePaths[0]) return { ok: false, message: 'Importación cancelada.' };

  const filePath = result.filePaths[0];
  const buffer = fs.readFileSync(filePath);
  const payload = decryptBackupPayload(buffer, passphrase);
  validateWithTemporaryDatabase(payload);

  const confirmation = await dialog.showMessageBox({
    type: 'warning',
    buttons: ['Cancelar', ' Restaurar y reemplazar'],
    defaultId: 0,
    title: 'Restaurar respaldo',
    message: 'Esta acción reemplazará los datos actuales.',
    detail: 'Se creará una copia de seguridad previa. ¿Continuar con la restauración?'
  });
  if (confirmation.response !== 1) return { ok: false, message: 'Restauración cancelada.' };

  const database = getDb();
  const databasePath = database.name;
  const safetyBackupPath = path.join(
    path.dirname(databasePath),
    `almadesk-pre-restore-${Date.now()}.sqlite`
  );
  await database.backup(safetyBackupPath);

  try {
    database.transaction(() => {
      for (const table of DELETE_ORDER) database.prepare(`DELETE FROM ${table}`).run();
      for (const table of TABLE_ORDER) insertRows(database, table, payload.tables[table], true);
      const violations = database.pragma('foreign_key_check') as unknown[];
      if (violations.length) throw new Error('La restauración producirá relaciones incompletas.');
    })();
  } catch {
    throw new Error('No se pudo restaurar. Los datos anteriores no fueron modificados; conserva la copia previa.');
  }

  return { ok: true, safetyBackupPath };
}

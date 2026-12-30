import { safeStorage } from 'electron';

const PREFIX = 'ald1:';

function ensureAvailable() {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error(
      'El cifrado del sistema operativo no está disponible. Configura el llavero del equipo antes de guardar datos clínicos.'
    );
  }
}

/**
 * Application-level encryption for sensitive SQLite text fields. The key is
 * managed by the operating system through Electron safeStorage; no key is
 * written next to the database or committed to source control.
 */
export function encryptField(value: string | null | undefined) {
  if (value === null || value === undefined || value === '') return value;
  if (value.startsWith(PREFIX)) return value;

  ensureAvailable();
  try {
    return `${PREFIX}${safeStorage.encryptString(value).toString('base64')}`;
  } catch {
    throw new Error('No fue posible cifrar el campo con el llavero del sistema.');
  }
}

export function decryptField(value: string | null | undefined) {
  if (value === null || value === undefined || value === '') return value;
  if (!value.startsWith(PREFIX)) return value; // legacy plaintext, encrypted on next save

  ensureAvailable();
  try {
    return safeStorage.decryptString(Buffer.from(value.slice(PREFIX.length), 'base64'));
  } catch {
    throw new Error('No fue posible descifrar un campo con el llavero actual.');
  }
}

export function assertFieldEncryptionAvailable() {
  ensureAvailable();
}

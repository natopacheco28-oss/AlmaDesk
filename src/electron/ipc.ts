import { ipcMain, shell, type IpcMainInvokeEvent } from 'electron';
import { randomUUID } from 'node:crypto';
import { ZodError } from 'zod';

import type { Role, UserAccount } from '../shared/types.js';
import {
  activeUpdateSchema,
  appointmentSchema,
  appointmentStatusUpdateSchema,
  backupPassphraseSchema,
  changePasswordSchema,
  dateRangeSchema,
  loginSchema,
  noteSchema,
  patientFilterSchema,
  patientSchema,
  paymentSchema,
  recoverySchema,
  settingsSchema,
  setupSchema,
  userActiveSchema,
  userCreateSchema,
  userIdSchema,
  whatsappSchema
} from '../shared/validation.js';
import { closeDatabase, getDb } from './db/database.js';
import {
  findUserById,
  findUserByUsername,
  listUsers,
  countUsers,
  createUserRecord,
  updateUserPassword,
  updateUserRecoveryHash,
  setUserActive,
  repo,
  audit
} from './services/repository.js';
import type { UserRow } from './services/repository.js';
import { exportBackup, importBackup } from './services/backup.js';
import {
  generateRecoveryCode,
  hashPassword,
  hashRecoveryCode,
  verifyHash,
  verifyRecoveryCode,
  verifyUnknownUser
} from './security/auth.js';

const SESSION_ABSOLUTE_MS = 8 * 60 * 60 * 1000;
const SESSION_IDLE_MS = 30 * 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 5;

interface Session {
  webContentsId: number;
  userId: string;
  createdAt: number;
  lastSeen: number;
  expiresAt: number;
}

interface Attempt {
  count: number;
  resetAt: number;
}

const sessions = new Map<number, Session>();
const attempts = new Map<number, Attempt>();
let registered = false;

function toAccount(user: UserRow): UserAccount {
  return {
    id: user.id,
    username: user.username,
    displayName: user.display_name,
    role: user.role,
    active: Boolean(user.active),
    createdAt: user.created_at
  };
}

function createSession(event: IpcMainInvokeEvent, user: UserRow) {
  const now = Date.now();
  sessions.set(event.sender.id, {
    webContentsId: event.sender.id,
    userId: user.id,
    createdAt: now,
    lastSeen: now,
    expiresAt: now + SESSION_ABSOLUTE_MS
  });
}

function optionalSession(event: IpcMainInvokeEvent) {
  const session = sessions.get(event.sender.id);
  if (!session) return null;
  const now = Date.now();
  if (now >= session.expiresAt || now - session.lastSeen > SESSION_IDLE_MS) {
    sessions.delete(event.sender.id);
    return null;
  }
  const user = findUserById(session.userId);
  if (!user || !user.active) {
    sessions.delete(event.sender.id);
    return null;
  }
  session.lastSeen = now;
  return { session, user };
}

function requireSession(event: IpcMainInvokeEvent, roles?: Role[]) {
  const current = optionalSession(event);
  if (!current) throw new Error('Sesión expirada. Inicia sesión nuevamente.');
  if (roles && !roles.includes(current.user.role)) {
    throw new Error('No autorizado para esta operación.');
  }
  return current;
}

function invalidateUserSessions(userId: string, exceptWebContentsId?: number) {
  for (const [webContentsId, session] of sessions) {
    if (session.userId === userId && webContentsId !== exceptWebContentsId) {
      sessions.delete(webContentsId);
    }
  }
}

export function clearSessionsForWebContents(webContentsId: number) {
  sessions.delete(webContentsId);
  attempts.delete(webContentsId);
}

function isRateLimited(webContentsId: number) {
  const attempt = attempts.get(webContentsId);
  if (!attempt) return false;
  if (attempt.resetAt <= Date.now()) {
    attempts.delete(webContentsId);
    return false;
  }
  return attempt.count >= MAX_LOGIN_ATTEMPTS;
}

function recordFailedAttempt(webContentsId: number) {
  const current = attempts.get(webContentsId);
  if (!current || current.resetAt <= Date.now()) {
    attempts.set(webContentsId, { count: 1, resetAt: Date.now() + LOGIN_WINDOW_MS });
  } else {
    current.count += 1;
  }
}

function handle(
  channel: string,
  listener: (event: IpcMainInvokeEvent, ...args: any[]) => unknown
) {
  ipcMain.handle(channel, async (event, ...args) => {
    try {
      return await listener(event, ...args);
    } catch (error) {
      if (error instanceof ZodError) {
        throw new Error(error.issues[0]?.message ?? 'Los datos recibidos no son válidos.');
      }
      throw error;
    }
  });
}

export function registerIpcHandlers() {
  if (registered) return;
  registered = true;

  handle('auth:status', event => {
    const current = optionalSession(event);
    return current
      ? { needsSetup: false, user: toAccount(current.user) }
      : { needsSetup: countUsers() === 0 };
  });

  handle('auth:setup', async (event, payload) => {
    const input = setupSchema.parse(payload);
    if (isRateLimited(event.sender.id)) throw new Error('Demasiados intentos. Espera unos minutos.');
    if (countUsers() > 0) throw new Error('La configuración inicial ya fue realizada.');

    const recoveryCode = generateRecoveryCode();
    const [passwordHash, recoveryHash] = await Promise.all([
      hashPassword(input.password),
      hashRecoveryCode(recoveryCode)
    ]);
    const id = randomUUID();
    getDb().transaction(() => {
      if (countUsers() > 0) throw new Error('La configuración inicial ya fue realizada.');
      createUserRecord({
        id,
        username: input.username,
        displayName: input.displayName,
        role: 'admin',
        passwordHash,
        recoveryHash
      });
    })();

    const user = findUserById(id);
    if (!user) throw new Error('No fue posible crear la cuenta administrativa.');
    createSession(event, user);
    audit('auth.setup', id, 'user', id);
    return { ok: true, user: toAccount(user), recoveryCode };
  });

  handle('auth:login', async (event, payload) => {
    const input = loginSchema.parse(payload);
    if (isRateLimited(event.sender.id)) {
      return { ok: false, error: 'Demasiados intentos. Espera 15 minutos.' };
    }

    const username = input.username.trim().toLowerCase();
    const user = findUserByUsername(username);
    const valid = user?.active
      ? await verifyHash(input.password, user.password_hash)
      : await verifyUnknownUser(input.password);

    if (!valid || !user?.active) {
      recordFailedAttempt(event.sender.id);
      return { ok: false, error: 'Usuario o contraseña incorrectos.' };
    }

    attempts.delete(event.sender.id);
    createSession(event, user);
    audit('auth.login', user.id, 'user', user.id);
    return { ok: true, user: toAccount(user) };
  });

  handle('auth:logout', event => {
    const current = optionalSession(event);
    sessions.delete(event.sender.id);
    if (current) audit('auth.logout', current.user.id, 'user', current.user.id);
    return { ok: true };
  });

  handle('auth:recovery', async (event, payload) => {
    const input = recoverySchema.parse(payload);
    if (isRateLimited(event.sender.id)) {
      return { ok: false, error: 'Demasiados intentos. Espera 15 minutos.' };
    }
    const username = input.username.trim().toLowerCase();
    const user = findUserByUsername(username);
    const valid = user?.active
      ? await verifyRecoveryCode(input.recoveryCode, user.recovery_hash)
      : await verifyUnknownUser(input.recoveryCode);
    if (!valid || !user?.active) {
      recordFailedAttempt(event.sender.id);
      return { ok: false, error: 'No fue posible recuperar el acceso con esos datos.' };
    }

    const passwordHash = await hashPassword(input.newPassword);
    getDb().transaction(() => updateUserPassword(user.id, passwordHash, null))();
    invalidateUserSessions(user.id);
    attempts.delete(event.sender.id);
    audit('auth.recovery', user.id, 'user', user.id);
    return { ok: true };
  });

  handle('auth:change-password', async (event, payload) => {
    const input = changePasswordSchema.parse(payload);
    const { user } = requireSession(event);
    if (!await verifyHash(input.currentPassword, user.password_hash)) {
      throw new Error('La contraseña actual no es correcta.');
    }
    const passwordHash = await hashPassword(input.newPassword);
    updateUserPassword(user.id, passwordHash, user.recovery_hash);
    invalidateUserSessions(user.id, event.sender.id);
    audit('auth.password_changed', user.id, 'user', user.id);
    return { ok: true };
  });

  handle('dashboard:get', event => {
    const { user } = requireSession(event);
    return repo.dashboard(user.role);
  });

  handle('patients:list', event => {
    const { user } = requireSession(event);
    return repo.listPatients(user.role);
  });

  handle('patients:get', (event, payload) => {
    const { id } = userIdSchema.parse(payload);
    const { user } = requireSession(event, ['admin', 'psychologist']);
    const patient = repo.getPatient(id, user.role);
    if (!patient) throw new Error('Paciente no encontrado.');
    return patient;
  });

  handle('patients:save', (event, payload) => {
    const input = patientSchema.parse(payload);
    const { user } = requireSession(event, ['admin', 'psychologist']);
    const id = repo.savePatient(input);
    audit('patient.saved', user.id, 'patient', id);
    return id;
  });

  handle('patients:set-active', (event, payload) => {
    const input = activeUpdateSchema.parse(payload);
    const { user } = requireSession(event, ['admin', 'psychologist']);
    repo.setPatientActive(input.id, input.active);
    audit(input.active ? 'patient.activated' : 'patient.deactivated', user.id, 'patient', input.id);
    return { ok: true };
  });

  handle('patients:history', (event, payload) => {
    const { id } = userIdSchema.parse(payload);
    const { user } = requireSession(event, ['admin', 'psychologist']);
    const history = repo.patientHistory(id);
    audit('patient.history_viewed', user.id, 'patient', id);
    return history;
  });

  handle('appointments:list', (event, payload) => {
    const range = dateRangeSchema.parse(payload);
    const { user } = requireSession(event);
    return repo.listAppointments(range.from, range.to, user.role);
  });

  handle('appointments:save', (event, payload) => {
    const input = appointmentSchema.parse(payload);
    const { user } = requireSession(event);
    if (user.role === 'assistant' && input.notes !== undefined) {
      throw new Error('No autorizado para agregar notas a la cita.');
    }
    if (user.role === 'assistant' && input.fee !== undefined) {
      throw new Error('No autorizado para modificar honorarios.');
    }
    const id = repo.saveAppointment(input);
    audit('appointment.saved', user.id, 'appointment', id);
    return id;
  });

  handle('appointments:set-status', (event, payload) => {
    const input = appointmentStatusUpdateSchema.parse(payload);
    const { user } = requireSession(event);
    repo.setAppointmentStatus(input.id, input.status);
    audit('appointment.status_changed', user.id, 'appointment', input.id);
    return { ok: true };
  });

  handle('notes:list', (event, payload) => {
    const { patientId } = patientFilterSchema.parse(payload ?? {});
    requireSession(event, ['admin', 'psychologist']);
    return repo.listNotes(patientId);
  });

  handle('notes:save', (event, payload) => {
    const input = noteSchema.parse(payload);
    const { user } = requireSession(event, ['admin', 'psychologist']);
    const id = repo.saveNote(input);
    audit('note.saved', user.id, 'note', id);
    return id;
  });

  handle('payments:list', (event, payload) => {
    const { patientId } = patientFilterSchema.parse(payload ?? {});
    requireSession(event, ['admin', 'psychologist']);
    return repo.listPayments(patientId);
  });

  handle('payments:save', (event, payload) => {
    const input = paymentSchema.parse(payload);
    const { user } = requireSession(event, ['admin', 'psychologist']);
    const id = repo.savePayment(input);
    audit('payment.saved', user.id, 'payment', id);
    return id;
  });

  handle('settings:get', event => {
    requireSession(event, ['admin', 'psychologist']);
    return repo.getSettings();
  });

  handle('settings:save', (event, payload) => {
    const input = settingsSchema.parse(payload);
    const { user } = requireSession(event, ['admin']);
    repo.saveSettings(input);
    audit('settings.saved', user.id, 'settings', 'clinic');
    return { ok: true };
  });

  handle('users:list', event => {
    requireSession(event, ['admin']);
    return listUsers();
  });

  handle('users:create', async (event, payload) => {
    const input = userCreateSchema.parse(payload);
    const { user } = requireSession(event, ['admin']);
    if (findUserByUsername(input.username)) throw new Error('El usuario ya existe.');
    const recoveryCode = generateRecoveryCode();
    const [passwordHash, recoveryHash] = await Promise.all([
      hashPassword(input.password),
      hashRecoveryCode(recoveryCode)
    ]);
    const id = randomUUID();
    createUserRecord({
      id,
      username: input.username,
      displayName: input.displayName,
      role: input.role,
      passwordHash,
      recoveryHash
    });
    audit('user.created', user.id, 'user', id);
    return { ok: true, id, recoveryCode };
  });

  handle('users:set-active', (event, payload) => {
    const input = userActiveSchema.parse(payload);
    const { user } = requireSession(event, ['admin']);
    const target = findUserById(input.id);
    if (!target) throw new Error('Usuario no encontrado.');
    if (!input.active && target.id === user.id) {
      throw new Error('No puedes desactivar tu propia cuenta.');
    }
    if (!input.active && target.role === 'admin' && target.active
      && listUsers().filter(item => item.role === 'admin' && item.active).length <= 1) {
      throw new Error('Debe quedar al menos un administrador activo.');
    }
    setUserActive(input.id, input.active);
    if (!input.active) invalidateUserSessions(target.id);
    audit(input.active ? 'user.activated' : 'user.deactivated', user.id, 'user', target.id);
    return { ok: true };
  });

  handle('users:recovery-code', async (event, payload) => {
    const { id } = userIdSchema.parse(payload);
    const { user } = requireSession(event, ['admin']);
    const target = findUserById(id);
    if (!target) throw new Error('Usuario no encontrado.');
    const recoveryCode = generateRecoveryCode();
    updateUserRecoveryHash(id, await hashRecoveryCode(recoveryCode));
    audit('user.recovery_code_rotated', user.id, 'user', id);
    return { ok: true, recoveryCode };
  });

  handle('audit:list', event => {
    requireSession(event, ['admin']);
    return repo.listAudit();
  });

  handle('backup:export', async (event, payload) => {
    const passphrase = backupPassphraseSchema.parse(payload);
    const { user } = requireSession(event, ['admin']);
    const result = await exportBackup(passphrase);
    if (result.ok) audit('backup.exported', user.id, 'backup', result.filePath);
    return result;
  });

  handle('backup:import', async (event, payload) => {
    const passphrase = backupPassphraseSchema.parse(payload);
    const { user } = requireSession(event, ['admin']);
    const result = await importBackup(passphrase);
    if (result.ok) {
      invalidateUserSessions(user.id);
      audit('backup.restored', user.id, 'backup', result.safetyBackupPath);
    }
    return result;
  });

  handle('whatsapp:open', async (event, payload) => {
    const input = whatsappSchema.parse(payload);
    requireSession(event);
    const digits = input.phone.replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 15) throw new Error('Número no válido.');
    const url = `https://wa.me/${digits}?text=${encodeURIComponent(input.message)}`;
    await shell.openExternal(url);
    return { ok: true, method: 'web' };
  });
}

// Close the singleton only during application shutdown, never between IPC calls.
export function shutdownDatabase() {
  closeDatabase();
}

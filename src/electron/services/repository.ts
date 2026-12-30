import { randomUUID } from 'node:crypto';

import type {
  Appointment,
  AppointmentStatus,
  ClinicSettings,
  DashboardData,
  Patient,
  Payment,
  Role,
  SessionNote,
  UserAccount
} from '../../shared/types.js';
import { getDb } from '../db/database.js';
import { decryptField, encryptField } from '../security/field-crypto.js';

export type PatientInput = Omit<Patient, 'id' | 'createdAt' | 'active'> & {
  id?: string;
  createdAt?: string;
  active?: boolean;
};
export type AppointmentInput = Omit<Appointment, 'id' | 'patientName' | 'patientPhone'> & {
  id?: string;
};
export type NoteInput = Omit<SessionNote, 'id' | 'createdAt' | 'updatedAt' | 'appointmentId'> & {
  id?: string;
  appointmentId?: string | null;
};
export type PaymentInput = Omit<Payment, 'id' | 'patientName' | 'createdAt' | 'appointmentId'> & {
  id?: string;
  appointmentId?: string | null;
};

interface PatientRow {
  id: string;
  full_name: string;
  phone: string;
  email: string | null;
  birth_date: string | null;
  emergency_contact: string | null;
  emergency_phone: string | null;
  background: string | null;
  consent: number;
  created_at: string;
  active: number;
  updated_at?: string;
}

interface AppointmentRow {
  id: string;
  patient_id: string;
  patient_name?: string;
  patient_phone?: string;
  starts_at: string;
  ends_at: string;
  modality: Appointment['modality'];
  status: AppointmentStatus;
  reason: string | null;
  notes: string | null;
  fee?: number | null;
  created_at?: string;
  updated_at?: string;
}

interface NoteRow {
  id: string;
  patient_id: string;
  appointment_id: string | null;
  date: string;
  template: SessionNote['template'];
  subjective: string;
  objective: string;
  assessment: string;
  plan: string;
  created_at?: string;
  updated_at?: string;
}

interface PaymentRow {
  id: string;
  patient_id: string;
  patient_name?: string;
  appointment_id: string | null;
  amount: number;
  paid_at: string;
  method: string;
  note: string | null;
  created_at?: string;
}

export interface UserRow {
  id: string;
  username: string;
  display_name: string;
  role: Role;
  password_hash: string;
  recovery_hash: string | null;
  active: number;
  created_at: string;
  updated_at?: string;
}

const DEFAULT_SETTINGS: ClinicSettings = {
  clinicName: 'Mi consultorio',
  professionalName: '',
  licenseNumber: '',
  address: '',
  phone: '',
  openingHours: '',
  theme: 'light'
};

function optionalDecrypted(value: string | null | undefined) {
  const decrypted = decryptField(value);
  return decrypted ? decrypted : undefined;
}

function mapPatient(row: PatientRow, sensitive = true): Patient {
  const patient: Patient = {
    id: row.id,
    fullName: row.full_name,
    phone: row.phone,
    consent: Boolean(row.consent),
    createdAt: row.created_at,
    active: Boolean(row.active)
  };

  if (sensitive) {
    patient.email = optionalDecrypted(row.email);
    patient.birthDate = optionalDecrypted(row.birth_date);
    patient.emergencyContact = optionalDecrypted(row.emergency_contact);
    patient.emergencyPhone = optionalDecrypted(row.emergency_phone);
    patient.background = optionalDecrypted(row.background);
  }

  return patient;
}

function mapAppointment(row: AppointmentRow, sensitive = true): Appointment {
  const appointment: Appointment = {
    id: row.id,
    patientId: row.patient_id,
    patientName: row.patient_name,
    patientPhone: row.patient_phone,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    modality: row.modality,
    status: row.status,
    reason: row.reason ?? undefined
  };

  if (sensitive) {
    appointment.notes = optionalDecrypted(row.notes);
    appointment.fee = row.fee ?? undefined;
  }
  return appointment;
}

function mapNote(row: NoteRow): SessionNote {
  return {
    id: row.id,
    patientId: row.patient_id,
    appointmentId: row.appointment_id ?? undefined,
    date: row.date,
    template: row.template,
    subjective: decryptField(row.subjective) ?? '',
    objective: decryptField(row.objective) ?? '',
    assessment: decryptField(row.assessment) ?? '',
    plan: decryptField(row.plan) ?? '',
    createdAt: row.created_at || row.date,
    updatedAt: row.updated_at || row.created_at || row.date
  };
}

function mapPayment(row: PaymentRow): Payment {
  return {
    id: row.id,
    patientId: row.patient_id,
    patientName: row.patient_name,
    appointmentId: row.appointment_id ?? undefined,
    amount: row.amount,
    paidAt: row.paid_at,
    method: row.method,
    note: optionalDecrypted(row.note),
    createdAt: row.created_at || row.paid_at
  };
}

function mapUser(row: UserRow): UserAccount {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    active: Boolean(row.active),
    createdAt: row.created_at
  };
}

function requirePatient(patientId: string) {
  const patient = getDb().prepare('SELECT id FROM patients WHERE id=? AND active=1').get(patientId);
  if (!patient) throw new Error('El paciente no existe o está inactivo.');
}

function requireAppointment(appointmentId: string, patientId: string) {
  const appointment = getDb()
    .prepare('SELECT id FROM appointments WHERE id=? AND patient_id=?')
    .get(appointmentId, patientId);
  if (!appointment) throw new Error('La cita no pertenece al paciente indicado.');
}

export function listPatients(role: Role): Patient[] {
  const sensitive = role !== 'assistant';
  const rows = getDb().prepare(`
    SELECT * FROM patients
    ${sensitive ? '' : 'WHERE active=1'}
    ORDER BY active DESC, full_name COLLATE NOCASE
  `).all() as PatientRow[];
  return rows.map(row => mapPatient(row, sensitive));
}

export function getPatient(id: string, role: Role): Patient | null {
  if (role === 'assistant') throw new Error('No autorizado para consultar el expediente.');
  const row = getDb().prepare('SELECT * FROM patients WHERE id=?').get(id) as PatientRow | undefined;
  return row ? mapPatient(row) : null;
}

export function savePatient(input: PatientInput): string {
  const db = getDb();
  const id = input.id ?? randomUUID();
  const existing = db.prepare('SELECT * FROM patients WHERE id=?').get(id) as PatientRow | undefined;
  const now = new Date().toISOString();
  const value = (next: string | undefined, previous: string | null | undefined) =>
    next === undefined ? previous ?? null : encryptField(next || null) ?? null;

  db.prepare(`
    INSERT INTO patients (
      id, full_name, phone, email, birth_date, emergency_contact,
      emergency_phone, background, consent, created_at, active, updated_at
    ) VALUES (
      @id, @fullName, @phone, @email, @birthDate, @emergencyContact,
      @emergencyPhone, @background, @consent, @createdAt, @active, @updatedAt
    )
    ON CONFLICT(id) DO UPDATE SET
      full_name=excluded.full_name,
      phone=excluded.phone,
      email=excluded.email,
      birth_date=excluded.birth_date,
      emergency_contact=excluded.emergency_contact,
      emergency_phone=excluded.emergency_phone,
      background=excluded.background,
      consent=excluded.consent,
      active=excluded.active,
      updated_at=excluded.updated_at
  `).run({
    id,
    fullName: input.fullName,
    phone: input.phone,
    email: value(input.email, existing?.email),
    birthDate: value(input.birthDate, existing?.birth_date),
    emergencyContact: value(input.emergencyContact, existing?.emergency_contact),
    emergencyPhone: value(input.emergencyPhone, existing?.emergency_phone),
    background: value(input.background, existing?.background),
    consent: input.consent ? 1 : 0,
    createdAt: existing?.created_at ?? input.createdAt ?? now,
    active: (input.active ?? (existing ? Boolean(existing.active) : true)) ? 1 : 0,
    updatedAt: now
  });

  return id;
}

export function setPatientActive(id: string, active: boolean) {
  const result = getDb()
    .prepare('UPDATE patients SET active=?, updated_at=? WHERE id=?')
    .run(active ? 1 : 0, new Date().toISOString(), id);
  if (!result.changes) throw new Error('Paciente no encontrado.');
}

export function listAppointments(from: string, to: string, role: Role): Appointment[] {
  const rows = getDb().prepare(`
    SELECT a.*, p.full_name patient_name, p.phone patient_phone
    FROM appointments a
    JOIN patients p ON p.id=a.patient_id
    WHERE a.starts_at>=? AND a.starts_at<=?
    ORDER BY a.starts_at
  `).all(from, to) as AppointmentRow[];
  return rows.map(row => mapAppointment(row, role !== 'assistant'));
}

export function saveAppointment(input: AppointmentInput): string {
  const db = getDb();
  requirePatient(input.patientId);
  const id = input.id ?? randomUUID();
  const existing = db.prepare('SELECT * FROM appointments WHERE id=?').get(id) as AppointmentRow | undefined;
  if (input.status !== 'cancelled') {
    const conflict = db.prepare(`
      SELECT id FROM appointments
      WHERE id<>? AND status<>'cancelled'
        AND starts_at<? AND ends_at>?
      LIMIT 1
    `).get(id, input.endsAt, input.startsAt);
    if (conflict) throw new Error('Ya existe una cita que se cruza con este horario.');
  }

  const now = new Date().toISOString();
  const notes = input.notes === undefined
    ? existing?.notes ?? null
    : encryptField(input.notes || null) ?? null;
  const reason = input.reason === undefined ? existing?.reason ?? null : input.reason || null;

  db.prepare(`
    INSERT INTO appointments (
      id, patient_id, starts_at, ends_at, modality, status, reason, notes, fee, created_at, updated_at
    ) VALUES (
      @id, @patientId, @startsAt, @endsAt, @modality, @status, @reason, @notes, @fee, @createdAt, @updatedAt
    )
    ON CONFLICT(id) DO UPDATE SET
      patient_id=excluded.patient_id,
      starts_at=excluded.starts_at,
      ends_at=excluded.ends_at,
      modality=excluded.modality,
      status=excluded.status,
      reason=excluded.reason,
      notes=excluded.notes,
      fee=excluded.fee,
      updated_at=excluded.updated_at
  `).run({
    id,
    patientId: input.patientId,
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    modality: input.modality,
    status: input.status,
    reason,
    notes,
    fee: input.fee !== undefined ? input.fee : existing?.fee ?? null,
    createdAt: existing?.created_at || now,
    updatedAt: now
  });
  return id;
}

export function setAppointmentStatus(id: string, status: AppointmentStatus) {
  const result = getDb()
    .prepare('UPDATE appointments SET status=?, updated_at=? WHERE id=?')
    .run(status, new Date().toISOString(), id);
  if (!result.changes) throw new Error('Cita no encontrada.');
}

export function listNotes(patientId?: string): SessionNote[] {
  const rows = patientId
    ? getDb().prepare('SELECT * FROM session_notes WHERE patient_id=? ORDER BY date DESC').all(patientId)
    : getDb().prepare('SELECT * FROM session_notes ORDER BY date DESC').all();
  return (rows as NoteRow[]).map(mapNote);
}

export function saveNote(input: NoteInput): string {
  const db = getDb();
  requirePatient(input.patientId);
  if (input.appointmentId) requireAppointment(input.appointmentId, input.patientId);

  const id = input.id ?? randomUUID();
  const existing = db.prepare('SELECT * FROM session_notes WHERE id=?').get(id) as NoteRow | undefined;
  if (existing && existing.patient_id !== input.patientId) {
    throw new Error('No se puede cambiar la nota de un paciente a otro.');
  }

  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO session_notes (
      id, patient_id, appointment_id, date, template,
      subjective, objective, assessment, plan, created_at, updated_at
    ) VALUES (
      @id, @patientId, @appointmentId, @date, @template,
      @subjective, @objective, @assessment, @plan, @createdAt, @updatedAt
    )
    ON CONFLICT(id) DO UPDATE SET
      appointment_id=excluded.appointment_id,
      date=excluded.date,
      template=excluded.template,
      subjective=excluded.subjective,
      objective=excluded.objective,
      assessment=excluded.assessment,
      plan=excluded.plan,
      updated_at=excluded.updated_at
  `).run({
    id,
    patientId: input.patientId,
    appointmentId: input.appointmentId || null,
    date: input.date,
    template: input.template,
    subjective: encryptField(input.subjective) ?? '',
    objective: encryptField(input.objective) ?? '',
    assessment: encryptField(input.assessment) ?? '',
    plan: encryptField(input.plan) ?? '',
    createdAt: existing?.created_at || now,
    updatedAt: now
  });
  return id;
}

export function listPayments(patientId?: string): Payment[] {
  const where = patientId ? 'WHERE p.id=?' : '';
  const rows = patientId
    ? getDb().prepare(`
        SELECT pay.*, p.full_name patient_name FROM payments pay
        JOIN patients p ON p.id=pay.patient_id ${where} ORDER BY pay.paid_at DESC
      `).all(patientId)
    : getDb().prepare(`
        SELECT pay.*, p.full_name patient_name FROM payments pay
        JOIN patients p ON p.id=pay.patient_id ORDER BY pay.paid_at DESC
      `).all();
  return (rows as PaymentRow[]).map(mapPayment);
}

export function savePayment(input: PaymentInput): string {
  const db = getDb();
  requirePatient(input.patientId);
  if (input.appointmentId) requireAppointment(input.appointmentId, input.patientId);

  const id = input.id ?? randomUUID();
  const existing = db.prepare('SELECT * FROM payments WHERE id=?').get(id) as PaymentRow | undefined;
  if (existing && existing.patient_id !== input.patientId) {
    throw new Error('No se puede cambiar el pago de un paciente a otro.');
  }

  const note = input.note === undefined
    ? existing?.note ?? null
    : encryptField(input.note || null) ?? null;
  db.prepare(`
    INSERT INTO payments (
      id, patient_id, appointment_id, amount, paid_at, method, note, created_at
    ) VALUES (
      @id, @patientId, @appointmentId, @amount, @paidAt, @method, @note, @createdAt
    )
    ON CONFLICT(id) DO UPDATE SET
      appointment_id=excluded.appointment_id,
      amount=excluded.amount,
      paid_at=excluded.paid_at,
      method=excluded.method,
      note=excluded.note
  `).run({
    id,
    patientId: input.patientId,
    appointmentId: input.appointmentId || null,
    amount: input.amount,
    paidAt: input.paidAt,
    method: input.method,
    note,
    createdAt: existing?.created_at || input.paidAt
  });
  return id;
}

export function dashboard(role: Role): DashboardData {
  const db = getDb();
  const today = (db.prepare(`
    SELECT count(*) n FROM appointments
    WHERE date(starts_at)=date('now','localtime') AND status<>'cancelled'
  `).get() as { n: number }).n;
  const activePatients = (db.prepare('SELECT count(*) n FROM patients WHERE active=1').get() as { n: number }).n;
  const monthIncome = role === 'assistant' ? null : (db.prepare(`
    SELECT coalesce(sum(amount),0) n FROM payments
    WHERE strftime('%Y-%m',paid_at)=strftime('%Y-%m','now','localtime')
  `).get() as { n: number }).n;
  const upcomingRows = db.prepare(`
    SELECT a.*, p.full_name patient_name, p.phone patient_phone
    FROM appointments a JOIN patients p ON p.id=a.patient_id
    WHERE a.starts_at>=? AND a.status NOT IN ('cancelled','completed','no_show')
    ORDER BY a.starts_at LIMIT 5
  `).all(new Date().toISOString()) as AppointmentRow[];

  return {
    todayAppointments: today,
    monthIncome,
    activePatients,
    upcoming: upcomingRows.map(row => mapAppointment(row, role !== 'assistant'))
  };
}

export function patientHistory(id: string): {
  patient: Patient;
  appointments: Appointment[];
  notes: SessionNote[];
  payments: Payment[];
} {
  const patient = getPatient(id, 'psychologist');
  if (!patient) throw new Error('Paciente no encontrado.');
  return {
    patient,
    appointments: listAppointments('0000-01-01T00:00:00.000Z', '9999-12-31T23:59:59.999Z', 'psychologist'),
    notes: listNotes(id),
    payments: listPayments(id)
  };
}

export function getSettings(): ClinicSettings {
  const row = getDb().prepare("SELECT value FROM settings WHERE key='clinic'").get() as { value: string } | undefined;
  if (!row) return { ...DEFAULT_SETTINGS };
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(row.value) as Partial<ClinicSettings> };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: ClinicSettings) {
  getDb().prepare(`
    INSERT INTO settings(key,value) VALUES('clinic',@value)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value
  `).run({ value: JSON.stringify(settings) });
}

export function findUserByUsername(username: string): UserRow | undefined {
  return getDb().prepare('SELECT * FROM users WHERE username=? COLLATE NOCASE').get(username) as UserRow | undefined;
}

export function findUserById(id: string): UserRow | undefined {
  return getDb().prepare('SELECT * FROM users WHERE id=?').get(id) as UserRow | undefined;
}

export function listUsers(): UserAccount[] {
  const rows = getDb().prepare('SELECT * FROM users ORDER BY display_name').all() as UserRow[];
  return rows.map(mapUser);
}

export function countUsers() {
  return (getDb().prepare('SELECT count(*) n FROM users').get() as { n: number }).n;
}

export function createUserRecord(input: {
  id: string;
  username: string;
  displayName: string;
  role: Role;
  passwordHash: string;
  recoveryHash: string;
}) {
  const now = new Date().toISOString();
  getDb().prepare(`
    INSERT INTO users (
      id, username, display_name, role, password_hash, recovery_hash,
      active, created_at, updated_at
    ) VALUES (
      @id, @username, @displayName, @role, @passwordHash, @recoveryHash,
      1, @createdAt, @updatedAt
    )
  `).run({ ...input, createdAt: now, updatedAt: now });
}

export function updateUserPassword(id: string, passwordHash: string, recoveryHash: string | null = null) {
  const result = getDb().prepare(`
    UPDATE users SET password_hash=?, recovery_hash=?, updated_at=? WHERE id=?
  `).run(passwordHash, recoveryHash, new Date().toISOString(), id);
  if (!result.changes) throw new Error('Usuario no encontrado.');
}

export function updateUserRecoveryHash(id: string, recoveryHash: string) {
  getDb().prepare('UPDATE users SET recovery_hash=?, updated_at=? WHERE id=?')
    .run(recoveryHash, new Date().toISOString(), id);
}

export function setUserActive(id: string, active: boolean) {
  const result = getDb().prepare('UPDATE users SET active=?, updated_at=? WHERE id=?')
    .run(active ? 1 : 0, new Date().toISOString(), id);
  if (!result.changes) throw new Error('Usuario no encontrado.');
}

export function audit(
  event: string,
  actorId?: string,
  entityType?: string,
  entityId?: string
) {
  getDb().prepare(`
    INSERT INTO audit_log(id,event,actor_id,entity_type,entity_id,created_at)
    VALUES(?,?,?,?,?,?)
  `).run(randomUUID(), event, actorId ?? null, entityType ?? null, entityId ?? null, new Date().toISOString());
}

export function listAudit(limit = 100) {
  const rows = getDb().prepare(`
    SELECT * FROM audit_log ORDER BY created_at DESC LIMIT ?
  `).all(Math.max(1, Math.min(limit, 500))) as Array<{
    id: string;
    event: string;
    actor_id: string | null;
    entity_type: string | null;
    entity_id: string | null;
    created_at: string;
  }>;
  return rows.map(row => ({
    id: row.id,
    event: row.event,
    actorId: row.actor_id ?? undefined,
    entityType: row.entity_type ?? undefined,
    entityId: row.entity_id ?? undefined,
    createdAt: row.created_at
  }));
}

/** Encrypt plaintext clinical fields left by the initial prototype. */
export function encryptLegacyClinicalFields() {
  const db = getDb();
  const tables: Record<string, string[]> = {
    patients: ['email', 'birth_date', 'emergency_contact', 'emergency_phone', 'background'],
    appointments: ['notes'],
    session_notes: ['subjective', 'objective', 'assessment', 'plan'],
    payments: ['note']
  };

  for (const [table, fields] of Object.entries(tables)) {
    const rows = db.prepare(`SELECT * FROM ${table}`).all() as Array<Record<string, unknown>>;
    for (const row of rows) {
      const changed: string[] = [];
      const params: Record<string, unknown> = { id: row.id };
      for (const field of fields) {
        if (typeof row[field] !== 'string' || !row[field]) continue;
        const encrypted = encryptField(row[field] as string);
        if (encrypted !== row[field]) {
          params[field] = encrypted;
          changed.push(field);
        }
      }
      if (changed.length) {
        db.prepare(`UPDATE ${table} SET ${changed.map(field => `${field}=@${field}`).join(',')} WHERE id=@id`).run(params);
      }
    }
  }
}

export const repo = {
  listPatients,
  getPatient,
  savePatient,
  setPatientActive,
  listAppointments,
  saveAppointment,
  setAppointmentStatus,
  listNotes,
  saveNote,
  listPayments,
  savePayment,
  dashboard,
  patientHistory,
  getSettings,
  saveSettings,
  listUsers,
  listAudit
};

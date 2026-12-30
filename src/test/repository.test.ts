import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { PatientInput } from '../shared/api.js';
import { closeDatabase, configureDatabase, getDb } from '../electron/db/database.js';
import {
  audit,
  listAudit,
  listAppointments,
  listPatients,
  patientHistory,
  saveAppointment,
  saveNote,
  savePatient,
  savePayment
} from '../electron/services/repository.js';
import { dashboard } from '../electron/services/repository.js';

beforeEach(() => {
  closeDatabase();
  configureDatabase(':memory:');
});

afterEach(() => closeDatabase());

function patientInput(fullName = 'Ana Ejemplo'): PatientInput {
  return {
    fullName,
    phone: '+52 999 123 4567',
    email: 'ana@example.test',
    birthDate: '1990-04-12',
    emergencyContact: 'Contacto Ejemplo',
    emergencyPhone: '+52 999 765 4321',
    background: 'Antecedentes privados de prueba',
    consent: true
  };
}

describe('clinical repository', () => {
  it('encrypts sensitive fields at rest and limits assistant projections', () => {
    const id = savePatient(patientInput());
    const raw = getDb().prepare('SELECT email, background, birth_date FROM patients WHERE id=?').get(id) as {
      email: string;
      background: string;
      birth_date: string;
    };
    expect(raw.email.startsWith('ald1:')).toBe(true);
    expect(raw.background.startsWith('ald1:')).toBe(true);
    expect(raw.background).not.toContain('Antecedentes privados');

    const privileged = listPatients('psychologist')[0];
    expect(privileged.background).toBe('Antecedentes privados de prueba');
    expect(privileged.birthDate).toBe('1990-04-12');
    const assistant = listPatients('assistant')[0] as PatientInput & { background?: string };
    expect(assistant.background).toBeUndefined();
    expect(assistant.email).toBeUndefined();
  });

  it('detects overlapping appointments and hides clinical/financial fields from assistants', () => {
    const patientId = savePatient(patientInput());
    const startsAt = '2030-01-01T15:00:00.000Z';
    const endsAt = '2030-01-01T16:00:00.000Z';
    const appointmentId = saveAppointment({
      patientId,
      startsAt,
      endsAt,
      modality: 'in_person',
      status: 'scheduled',
      reason: 'Consulta',
      notes: 'Nota privada de la cita',
      fee: 750
    });

    expect(() => saveAppointment({
      patientId,
      startsAt: '2030-01-01T15:30:00.000Z',
      endsAt: '2030-01-01T16:30:00.000Z',
      modality: 'online',
      status: 'scheduled'
    })).toThrow('cruza');

    const privileged = listAppointments(startsAt, endsAt, 'psychologist')[0];
    expect(privileged.notes).toBe('Nota privada de la cita');
    expect(privileged.fee).toBe(750);
    const assistant = listAppointments(startsAt, endsAt, 'assistant')[0];
    expect(assistant.notes).toBeUndefined();
    expect(assistant.fee).toBeUndefined();
    expect(appointmentId).toBe(privileged.id);
  });

  it('stores clinical notes and linked payments and calculates role-aware dashboards', () => {
    const patientId = savePatient(patientInput());
    const appointmentId = saveAppointment({
      patientId,
      startsAt: '2030-01-01T15:00:00.000Z',
      endsAt: '2030-01-01T16:00:00.000Z',
      modality: 'in_person',
      status: 'completed',
      fee: 500
    });
    saveNote({
      patientId,
      appointmentId,
      date: new Date().toISOString(),
      template: 'SOAP',
      subjective: 'Subjetivo de prueba',
      objective: 'Objetivo de prueba',
      assessment: 'Evaluación de prueba',
      plan: 'Plan de prueba'
    });
    savePayment({
      patientId,
      appointmentId,
      amount: 500,
      paidAt: new Date().toISOString(),
      method: 'Efectivo',
      note: 'Pago de prueba'
    });

    const history = patientHistory(patientId);
    expect(history.appointments).toHaveLength(1);
    expect(history.notes[0].subjective).toBe('Subjetivo de prueba');
    expect(history.payments[0].amount).toBe(500);
    expect(dashboard('assistant').monthIncome).toBeNull();
    expect(dashboard('psychologist').monthIncome).toBe(500);
  });

  it('writes audit events without clinical payloads', () => {
    const patientId = savePatient(patientInput());
    audit('patient.saved', 'actor-1', 'patient', patientId);
    const entry = listAudit()[0];
    expect(entry.event).toBe('patient.saved');
    expect(entry.entityId).toBe(patientId);
    expect(JSON.stringify(entry)).not.toContain('Antecedentes privados');
  });
});

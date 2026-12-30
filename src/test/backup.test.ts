import { describe, expect, it } from 'vitest';

import {
  decryptBackupPayload,
  encryptBackupPayload,
  validateBackupPayload,
  type BackupPayload
} from '../electron/services/backup.js';

const passphrase = 'FraseDePruebaSegura123';

function payload(): BackupPayload {
  const now = new Date().toISOString();
  return {
    format: 'AlmaDesk',
    version: 1,
    createdAt: now,
    schemaVersion: 3,
    tables: {
      users: [{
        id: 'user-1',
        username: 'admin',
        display_name: 'Administrador',
        role: 'admin',
        password_hash: 'hash-de-prueba',
        recovery_hash: null,
        active: 1,
        created_at: now,
        updated_at: now
      }],
      patients: [],
      appointments: [],
      session_notes: [],
      payments: [],
      settings: [],
      audit_log: []
    }
  };
}

describe('encrypted backups', () => {
  it('round-trips real rows with AES-GCM and rejects a wrong passphrase', () => {
    const original = payload();
    const now = new Date().toISOString();
    original.tables.patients.push({
      id: 'patient-1',
      full_name: 'Paciente de Prueba',
      phone: '+52 999 123 4567',
      email: 'paciente@example.test',
      birth_date: '1990-01-01',
      emergency_contact: null,
      emergency_phone: null,
      background: 'Texto clínico privado',
      consent: 1,
      created_at: now,
      active: 1,
      updated_at: now
    });

    const encrypted = encryptBackupPayload(original, passphrase);
    const decrypted = decryptBackupPayload(encrypted, passphrase);
    expect(decrypted.tables.patients[0].background).toBe('Texto clínico privado');
    expect(() => decryptBackupPayload(encrypted, 'OtraFraseIncorrecta123')).toThrow();
    expect(() => validateBackupPayload(decrypted)).not.toThrow();
  });

  it('detects tampering and invalid relationships before replacement', () => {
    const encrypted = encryptBackupPayload(payload(), passphrase);
    const tampered = Buffer.from(encrypted);
    tampered[tampered.length - 1] ^= 1;
    expect(() => decryptBackupPayload(tampered, passphrase)).toThrow();

    const invalid = payload();
    const now = new Date().toISOString();
    invalid.tables.appointments.push({
      id: 'appointment-1',
      patient_id: 'paciente-inexistente',
      starts_at: now,
      ends_at: now,
      modality: 'in_person',
      status: 'scheduled',
      reason: null,
      notes: null,
      fee: null,
      created_at: now,
      updated_at: now
    });
    expect(() => validateBackupPayload(invalid)).toThrow();
  });
});

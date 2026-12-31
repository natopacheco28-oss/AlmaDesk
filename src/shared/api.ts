import type {
  Appointment,
  AppointmentStatus,
  AuthResult,
  AuditEntry,
  BackupResult,
  ClinicSettings,
  DashboardData,
  Patient,
  PatientHistory,
  Payment,
  Role,
  SessionNote,
  SessionStatus,
  UserAccount
} from './types.js';

export type SetupInput = {
  username: string;
  displayName: string;
  password: string;
};

export type LoginInput = {
  username: string;
  password: string;
};

export type RecoveryInput = {
  username: string;
  recoveryCode: string;
  newPassword: string;
};

export type ChangePasswordInput = {
  currentPassword: string;
  newPassword: string;
};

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

export interface AlmaApi {
  status: () => Promise<SessionStatus>;
  setup: (input: SetupInput) => Promise<AuthResult>;
  login: (input: LoginInput) => Promise<AuthResult>;
  logout: () => Promise<{ ok: boolean }>;
  recovery: (input: RecoveryInput) => Promise<AuthResult>;
  changePassword: (input: ChangePasswordInput) => Promise<AuthResult>;
  dashboard: () => Promise<DashboardData>;
  patients: {
    list: () => Promise<Patient[]>;
    get: (id: string) => Promise<Patient>;
    save: (input: PatientInput) => Promise<string>;
    setActive: (input: { id: string; active: boolean }) => Promise<{ ok: boolean }>;
    history: (id: string) => Promise<PatientHistory>;
  };
  appointments: {
    list: (from: string, to: string) => Promise<Appointment[]>;
    save: (input: AppointmentInput) => Promise<string>;
    setStatus: (input: { id: string; status: AppointmentStatus }) => Promise<{ ok: boolean }>;
  };
  notes: {
    list: (patientId?: string) => Promise<SessionNote[]>;
    save: (input: NoteInput) => Promise<string>;
  };
  payments: {
    list: (patientId?: string) => Promise<Payment[]>;
    save: (input: PaymentInput) => Promise<string>;
  };
  settings: {
    get: () => Promise<ClinicSettings>;
    save: (input: ClinicSettings) => Promise<{ ok: boolean }>;
  };
  users: {
    list: () => Promise<UserAccount[]>;
    create: (input: SetupInput & { role: Role }) => Promise<{
      ok: boolean;
      id?: string;
      recoveryCode?: string;
      error?: string;
    }>;
    setActive: (input: { id: string; active: boolean }) => Promise<{ ok: boolean }>;
    recoveryCode: (id: string) => Promise<{ ok: boolean; recoveryCode?: string }>;
  };
  audit: {
    list: () => Promise<AuditEntry[]>;
  };
  backup: {
    export: (passphrase: string) => Promise<BackupResult>;
    import: (passphrase: string) => Promise<BackupResult>;
  };
  whatsapp: (phone: string, message: string) => Promise<{ ok: boolean; method: string }>;
}

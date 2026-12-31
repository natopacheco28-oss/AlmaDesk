export type Role = 'admin' | 'psychologist' | 'assistant';

export type AppointmentStatus =
  | 'scheduled'
  | 'confirmed'
  | 'completed'
  | 'cancelled'
  | 'no_show';

export type Modality = 'in_person' | 'online';
export type NoteTemplate = 'SOAP' | 'DAP';

export interface Patient {
  id: string;
  fullName: string;
  phone: string;
  email?: string;
  birthDate?: string;
  emergencyContact?: string;
  emergencyPhone?: string;
  background?: string;
  consent: boolean;
  createdAt: string;
  active: boolean;
}

export type PatientSummary = Pick<
  Patient,
  'id' | 'fullName' | 'phone' | 'active' | 'createdAt'
> &
  Partial<Pick<Patient, 'email' | 'birthDate'>>;

export interface Appointment {
  id: string;
  patientId: string;
  patientName?: string;
  patientPhone?: string;
  startsAt: string;
  endsAt: string;
  modality: Modality;
  status: AppointmentStatus;
  reason?: string;
  notes?: string;
  fee?: number;
}

export interface SessionNote {
  id: string;
  patientId: string;
  appointmentId?: string;
  date: string;
  template: NoteTemplate;
  subjective: string;
  objective: string;
  assessment: string;
  plan: string;
  createdAt: string;
  updatedAt: string;
}

export interface Payment {
  id: string;
  patientId: string;
  patientName?: string;
  appointmentId?: string;
  amount: number;
  paidAt: string;
  method: string;
  note?: string;
  createdAt: string;
}

export interface ClinicSettings {
  clinicName: string;
  professionalName: string;
  licenseNumber: string;
  address: string;
  phone: string;
  openingHours: string;
  logoPath?: string;
  theme: 'light' | 'dark';
}

export interface DashboardData {
  todayAppointments: number;
  monthIncome: number | null;
  activePatients: number;
  upcoming: Appointment[];
}

export interface UserAccount {
  id: string;
  username: string;
  displayName: string;
  role: Role;
  active: boolean;
  createdAt: string;
}

export interface AuditEntry {
  id: string;
  event: string;
  actorId?: string;
  entityType?: string;
  entityId?: string;
  createdAt: string;
}

export interface PatientHistory {
  patient: Patient;
  appointments: Appointment[];
  notes: SessionNote[];
  payments: Payment[];
}

export interface AuthResult {
  ok: boolean;
  user?: UserAccount;
  error?: string;
  recoveryCode?: string;
}

export interface SessionStatus {
  needsSetup: boolean;
  user?: UserAccount;
}

export interface BackupResult {
  ok: boolean;
  filePath?: string;
  safetyBackupPath?: string;
  message?: string;
}

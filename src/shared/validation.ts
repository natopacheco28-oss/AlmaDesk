import { z } from 'zod';

export const roleSchema = z.enum(['admin', 'psychologist', 'assistant']);
export const appointmentStatusSchema = z.enum([
  'scheduled',
  'confirmed',
  'completed',
  'cancelled',
  'no_show'
]);
export const modalitySchema = z.enum(['in_person', 'online']);
export const noteTemplateSchema = z.enum(['SOAP', 'DAP']);

export const idSchema = z.string().trim().min(1).max(100);
const optionalText = (max: number) => z.string().trim().max(max).optional();
const isoDateSchema = z.string().datetime({ offset: true });

export const passwordSchema = z
  .string()
  .min(12, 'La contraseña debe tener al menos 12 caracteres.')
  .max(128)
  .regex(/[A-Za-z]/, 'Debe incluir al menos una letra.')
  .regex(/[0-9]/, 'Debe incluir al menos un número.');

export const usernameSchema = z
  .string()
  .trim()
  .min(3)
  .max(32)
  .regex(/^[a-zA-Z0-9._-]+$/, 'Usa solo letras, números, punto, guion o guion bajo.')
  .transform(value => value.toLowerCase());

export const setupSchema = z.object({
  username: usernameSchema,
  displayName: z.string().trim().min(2).max(100),
  password: passwordSchema
}).strict();

export const loginSchema = z.object({
  username: z.string().trim().min(1).max(100),
  password: z.string().min(1).max(128)
}).strict();

export const recoverySchema = z.object({
  username: z.string().trim().min(1).max(100),
  recoveryCode: z.string().trim().min(12).max(200),
  newPassword: passwordSchema
}).strict();

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema
}).strict();

export const patientSchema = z.object({
  id: idSchema.optional(),
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(7).max(30).regex(/^[+0-9()\s-]+$/, 'Teléfono no válido.'),
  email: optionalText(200),
  birthDate: z.string().trim().max(10).optional(),
  emergencyContact: optionalText(120),
  emergencyPhone: optionalText(30),
  background: optionalText(20000),
  consent: z.boolean(),
  active: z.boolean().optional(),
  createdAt: z.string().max(40).optional()
}).strict();

export const appointmentSchema = z.object({
  id: idSchema.optional(),
  patientId: idSchema,
  startsAt: isoDateSchema,
  endsAt: isoDateSchema,
  modality: modalitySchema,
  status: appointmentStatusSchema,
  reason: optionalText(300),
  notes: optionalText(20000),
  fee: z.number().finite().nonnegative().max(1_000_000_000).optional()
}).strict().refine(value => new Date(value.endsAt) > new Date(value.startsAt), {
  message: 'La cita debe terminar después de que comience.',
  path: ['endsAt']
});

export const appointmentStatusUpdateSchema = z.object({
  id: idSchema,
  status: appointmentStatusSchema
}).strict();

export const dateRangeSchema = z.object({
  from: isoDateSchema,
  to: isoDateSchema
}).strict().refine(value => new Date(value.to) >= new Date(value.from), {
  message: 'El rango de fechas no es válido.'
});

export const noteSchema = z.object({
  id: idSchema.optional(),
  patientId: idSchema,
  appointmentId: idSchema.nullable().optional(),
  date: isoDateSchema,
  template: noteTemplateSchema,
  subjective: z.string().max(20000),
  objective: z.string().max(20000),
  assessment: z.string().max(20000),
  plan: z.string().max(20000)
}).strict().refine(value =>
  Boolean(value.subjective || value.objective || value.assessment || value.plan),
  { message: 'Escribe al menos un campo de la nota.' }
);

export const paymentSchema = z.object({
  id: idSchema.optional(),
  patientId: idSchema,
  appointmentId: idSchema.nullable().optional(),
  amount: z.number().finite().positive().max(1_000_000_000),
  paidAt: isoDateSchema,
  method: z.string().trim().min(2).max(60),
  note: optionalText(2000)
}).strict();

export const settingsSchema = z.object({
  clinicName: z.string().trim().min(2).max(120),
  professionalName: z.string().trim().max(120),
  licenseNumber: z.string().trim().max(80),
  address: z.string().trim().max(300),
  phone: z.string().trim().max(30),
  openingHours: z.string().trim().max(300),
  logoPath: optionalText(500),
  theme: z.enum(['light', 'dark'])
}).strict();

export const userCreateSchema = z.object({
  username: usernameSchema,
  displayName: z.string().trim().min(2).max(100),
  role: roleSchema,
  password: passwordSchema
}).strict();

export const userIdSchema = z.object({ id: idSchema }).strict();
export const patientFilterSchema = z.object({ patientId: idSchema.optional() }).strict();
export const activeUpdateSchema = z.object({ id: idSchema, active: z.boolean() }).strict();
export const userActiveSchema = z.object({ id: idSchema, active: z.boolean() }).strict();

export const backupPassphraseSchema = z.string()
  .min(12, 'La frase de respaldo debe tener al menos 12 caracteres.')
  .max(256);

export const whatsappSchema = z.object({
  phone: z.string().trim().min(7).max(30),
  message: z.string().max(2000)
}).strict();

import { useMemo, useState, type FormEvent } from 'react';
import { Edit3, Plus, Search, UserRound } from 'lucide-react';

import type { PatientInput } from '../../shared/api.js';
import type { Patient, PatientHistory } from '../../shared/types.js';
import { EmptyState, Loading, Modal, StatusBadge } from './Primitives';
import { errorMessage, formatDateTime, formatMoney } from './utils';

type Notify = (message: string, kind?: 'success' | 'error') => void;

type PatientForm = {
  fullName: string;
  phone: string;
  email: string;
  birthDate: string;
  emergencyContact: string;
  emergencyPhone: string;
  background: string;
  consent: boolean;
};

const emptyForm: PatientForm = {
  fullName: '',
  phone: '',
  email: '',
  birthDate: '',
  emergencyContact: '',
  emergencyPhone: '',
  background: '',
  consent: false
};

function formFromPatient(patient: Patient): PatientForm {
  return {
    fullName: patient.fullName,
    phone: patient.phone,
    email: patient.email ?? '',
    birthDate: patient.birthDate ?? '',
    emergencyContact: patient.emergencyContact ?? '',
    emergencyPhone: patient.emergencyPhone ?? '',
    background: patient.background ?? '',
    consent: patient.consent
  };
}

export function PatientsView({
  patients,
  canManage,
  onChanged,
  notify
}: {
  patients: Patient[];
  canManage: boolean;
  onChanged: () => void;
  notify: Notify;
}) {
  const [query, setQuery] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Patient | null>(null);
  const [form, setForm] = useState<PatientForm>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<PatientHistory | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);

  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase('es');
    if (!term) return patients;
    return patients.filter(patient =>
      [patient.fullName, patient.phone, patient.email ?? '']
        .some(value => value.toLocaleLowerCase('es').includes(term))
    );
  }, [patients, query]);

  function openNew() {
    setEditing(null);
    setForm(emptyForm);
    setFormOpen(true);
  }

  function openEdit(patient: Patient) {
    setEditing(patient);
    setForm(formFromPatient(patient));
    setFormOpen(true);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const input: PatientInput = {
        id: editing?.id,
        createdAt: editing?.createdAt,
        active: editing?.active ?? true,
        fullName: form.fullName.trim(),
        phone: form.phone.trim(),
        email: form.email.trim() || undefined,
        birthDate: form.birthDate || undefined,
        emergencyContact: form.emergencyContact.trim() || undefined,
        emergencyPhone: form.emergencyPhone.trim() || undefined,
        background: form.background.trim() || undefined,
        consent: form.consent
      };
      await window.alma.patients.save(input);
      setFormOpen(false);
      onChanged();
      notify(editing ? 'Paciente actualizado.' : 'Paciente agregado.', 'success');
    } catch (cause) {
      notify(errorMessage(cause), 'error');
    } finally {
      setSaving(false);
    }
  }

  async function openHistory(patient: Patient) {
    setHistoryOpen(true);
    setHistory(null);
    setHistoryLoading(true);
    try {
      setHistory(await window.alma.patients.history(patient.id));
    } catch (cause) {
      notify(errorMessage(cause), 'error');
      setHistoryOpen(false);
    } finally {
      setHistoryLoading(false);
    }
  }

  async function toggleActive(patient: Patient) {
    try {
      await window.alma.patients.setActive({ id: patient.id, active: !patient.active });
      onChanged();
      notify(patient.active ? 'Paciente desactivado.' : 'Paciente activado.', 'success');
    } catch (cause) {
      notify(errorMessage(cause), 'error');
    }
  }

  return (
    <>
      <section className="panel directory-panel">
        <div className="panel-head">
          <div>
            <span className="eyebrow">DIRECTORIO</span>
            <h3>Pacientes</h3>
            <p>Información general y contacto</p>
          </div>
          {canManage && (
            <button className="primary" type="button" onClick={openNew}>
              <Plus size={17} /> Nuevo paciente
            </button>
          )}
        </div>

        <div className="toolbar">
          <div className="search">
            <Search size={17} />
            <input
              placeholder="Buscar por nombre, teléfono o correo…"
              value={query}
              onChange={event => setQuery(event.target.value)}
              aria-label="Buscar pacientes"
            />
          </div>
          <span className="muted">{filtered.length} de {patients.length} pacientes</span>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            title={patients.length ? 'Sin coincidencias' : 'Aún no hay pacientes'}
            description={patients.length ? 'Prueba con otro nombre o teléfono.' : 'Agrega el primer paciente para comenzar.'}
            action={canManage && !patients.length ? <button className="secondary" onClick={openNew}>Agregar paciente</button> : undefined}
          />
        ) : (
          <div className="table patient-table">
            <div className="tr th">
              <span>Paciente</span>
              <span>Contacto</span>
              <span>Estado</span>
              {canManage && <span className="actions-column">Acciones</span>}
            </div>
            {filtered.map(patient => (
              <div className="tr patient-row" key={patient.id}>
                <div className="person-cell">
                  <span className="avatar small">{patient.fullName.charAt(0).toUpperCase()}</span>
                  <div><b>{patient.fullName}</b><small>Desde {new Date(patient.createdAt).toLocaleDateString('es-MX')}</small></div>
                </div>
                <div className="contact-cell"><b>{patient.phone}</b><small>{patient.email || 'Sin correo registrado'}</small></div>
                <span className={patient.active ? 'status active' : 'status inactive'}>{patient.active ? 'Activo' : 'Inactivo'}</span>
                {canManage && (
                  <div className="row-actions">
                    <button className="ghost small-button" type="button" onClick={() => void openHistory(patient)}>Expediente</button>
                    <button className="icon-btn small" type="button" onClick={() => openEdit(patient)} aria-label={`Editar a ${patient.fullName}`}><Edit3 size={16} /></button>
                    <button className="link-button" type="button" onClick={() => void toggleActive(patient)}>{patient.active ? 'Desactivar' : 'Activar'}</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {formOpen && (
        <Modal title={editing ? 'Editar paciente' : 'Nuevo paciente'} onClose={() => setFormOpen(false)} wide>
          <form onSubmit={save} className="modal-form">
            <div className="form-grid">
              <label>Nombre completo<input value={form.fullName} onChange={event => setForm({ ...form, fullName: event.target.value })} required /></label>
              <label>Teléfono<input value={form.phone} onChange={event => setForm({ ...form, phone: event.target.value })} required /></label>
              <label>Correo<input type="email" value={form.email} onChange={event => setForm({ ...form, email: event.target.value })} /></label>
              <label>Fecha de nacimiento<input type="date" value={form.birthDate} onChange={event => setForm({ ...form, birthDate: event.target.value })} /></label>
              <label>Contacto de emergencia<input value={form.emergencyContact} onChange={event => setForm({ ...form, emergencyContact: event.target.value })} /></label>
              <label>Teléfono de emergencia<input value={form.emergencyPhone} onChange={event => setForm({ ...form, emergencyPhone: event.target.value })} /></label>
            </div>
            <label>Antecedentes y notas de admisión<textarea value={form.background} onChange={event => setForm({ ...form, background: event.target.value })} placeholder="Escribe únicamente la información proporcionada por el paciente." /></label>
            <label className="checkbox-label">
              <input type="checkbox" checked={form.consent} onChange={event => setForm({ ...form, consent: event.target.checked })} />
              <span>Consentimiento informado documentado</span>
            </label>
            <p className="muted">El consentimiento no debe marcarse sin verificación. El expediente quedará restringido a roles autorizados.</p>
            <div className="modal-actions">
              <button type="button" className="secondary" onClick={() => setFormOpen(false)}>Cancelar</button>
              <button className="primary" disabled={saving}>{saving ? 'Guardando…' : 'Guardar paciente'}</button>
            </div>
          </form>
        </Modal>
      )}

      {historyOpen && (
        <Modal title="Expediente del paciente" onClose={() => setHistoryOpen(false)} wide>
          {historyLoading ? <Loading /> : history ? (
            <div className="history-content">
              <div className="patient-summary">
                <span className="avatar"><UserRound size={19} /></span>
                <div><h3>{history.patient.fullName}</h3><p>{history.patient.phone} · {history.patient.email || 'Sin correo'}</p></div>
                <span className={history.patient.active ? 'status active' : 'status inactive'}>{history.patient.active ? 'Activo' : 'Inactivo'}</span>
              </div>
              <div className="detail-grid">
                <div><small>Fecha de nacimiento</small><b>{history.patient.birthDate || 'No registrada'}</b></div>
                <div><small>Contacto de emergencia</small><b>{history.patient.emergencyContact || 'No registrado'}</b></div>
                <div><small>Teléfono de emergencia</small><b>{history.patient.emergencyPhone || 'No registrado'}</b></div>
                <div><small>Consentimiento</small><b>{history.patient.consent ? 'Documentado' : 'Pendiente'}</b></div>
              </div>
              {history.patient.background && <div className="clinical-block"><h4>Antecedentes</h4><p>{history.patient.background}</p></div>}

              <section className="history-section">
                <h4>Citas <span>{history.appointments.length}</span></h4>
                {history.appointments.length === 0 ? <p className="muted">Sin citas registradas.</p> : history.appointments.map(item => (
                  <div className="history-row" key={item.id}><div><b>{formatDateTime(item.startsAt)}</b><small>{item.reason || 'Consulta'}</small></div><StatusBadge status={item.status} /></div>
                ))}
              </section>
              <section className="history-section">
                <h4>Notas clínicas <span>{history.notes.length}</span></h4>
                {history.notes.length === 0 ? <p className="muted">Sin notas registradas.</p> : history.notes.map(note => (
                  <article className="note-preview" key={note.id}><div><b>{note.template}</b><small>{formatDateTime(note.date)}</small></div><p><strong>Subjetivo:</strong> {note.subjective || '—'}</p><p><strong>Objetivo:</strong> {note.objective || '—'}</p><p><strong>Evaluación:</strong> {note.assessment || '—'}</p><p><strong>Plan:</strong> {note.plan || '—'}</p></article>
                ))}
              </section>
              <section className="history-section">
                <h4>Pagos <span>{history.payments.length}</span></h4>
                {history.payments.length === 0 ? <p className="muted">Sin pagos registrados.</p> : history.payments.map(payment => (
                  <div className="history-row" key={payment.id}><div><b>{formatMoney(payment.amount)}</b><small>{formatDateTime(payment.paidAt)} · {payment.method}</small></div><b>{payment.note || ''}</b></div>
                ))}
              </section>
            </div>
          ) : null}
        </Modal>
      )}
    </>
  );
}

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Edit3, Plus } from 'lucide-react';

import type { NoteInput } from '../../shared/api.js';
import type { NoteTemplate, Patient, SessionNote } from '../../shared/types.js';
import { EmptyState, Loading, Modal } from './Primitives';
import { errorMessage, formatDateTime, toLocalDateTimeInput } from './utils';

type Notify = (message: string, kind?: 'success' | 'error') => void;

type NoteDraft = {
  id?: string;
  patientId: string;
  appointmentId?: string;
  date: string;
  template: NoteTemplate;
  subjective: string;
  objective: string;
  assessment: string;
  plan: string;
};

function newDraft(patientId: string): NoteDraft {
  return {
    patientId,
    date: toLocalDateTimeInput(new Date().toISOString()),
    template: 'SOAP',
    subjective: '',
    objective: '',
    assessment: '',
    plan: ''
  };
}

export function ClinicalView({ patients, notify }: { patients: Patient[]; notify: Notify }) {
  const [patientId, setPatientId] = useState('');
  const [notes, setNotes] = useState<SessionNote[]>([]);
  const [loading, setLoading] = useState(false);
  const [draft, setDraft] = useState<NoteDraft | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!patientId && patients[0]) setPatientId(patients[0].id);
    if (patientId && !patients.some(patient => patient.id === patientId)) setPatientId(patients[0]?.id ?? '');
  }, [patientId, patients]);

  const loadNotes = useCallback(async () => {
    if (!patientId) {
      setNotes([]);
      return;
    }
    setLoading(true);
    try {
      setNotes(await window.alma.notes.list(patientId));
    } catch (cause) {
      notify(errorMessage(cause), 'error');
    } finally {
      setLoading(false);
    }
  }, [notify, patientId]);

  useEffect(() => {
    void loadNotes();
  }, [loadNotes]);

  function openNew() {
    if (!patientId) return;
    setDraft(newDraft(patientId));
  }

  function openEdit(note: SessionNote) {
    setDraft({
      id: note.id,
      patientId: note.patientId,
      appointmentId: note.appointmentId,
      date: toLocalDateTimeInput(note.date),
      template: note.template,
      subjective: note.subjective,
      objective: note.objective,
      assessment: note.assessment,
      plan: note.plan
    });
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft) return;
    const date = new Date(draft.date);
    if (Number.isNaN(date.getTime())) {
      notify('Revisa la fecha de la consulta.', 'error');
      return;
    }
    setSaving(true);
    try {
      const input: NoteInput = {
        id: draft.id,
        patientId: draft.patientId,
        appointmentId: draft.appointmentId,
        date: date.toISOString(),
        template: draft.template,
        subjective: draft.subjective,
        objective: draft.objective,
        assessment: draft.assessment,
        plan: draft.plan
      };
      await window.alma.notes.save(input);
      setDraft(null);
      await loadNotes();
      notify(draft.id ? 'Nota actualizada y auditada.' : 'Nota clínica guardada.', 'success');
    } catch (cause) {
      notify(errorMessage(cause), 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="panel clinical-panel">
      <div className="panel-head">
        <div><span className="eyebrow">HISTORIAL CLÍNICO</span><h3>Notas SOAP / DAP</h3><p> Registro histórico protegido y con auditoría de modificaciones.</p></div>
        <button className="primary" type="button" onClick={openNew} disabled={!patientId}><Plus size={17} /> Nueva nota</button>
      </div>

      <div className="toolbar clinical-toolbar">
        <label>Paciente
          <select value={patientId} onChange={event => setPatientId(event.target.value)}>
            <option value="">Seleccionar paciente</option>
            {patients.map(patient => <option value={patient.id} key={patient.id}>{patient.fullName}</option>)}
          </select>
        </label>
        <span className="muted">{notes.length} notas en el historial</span>
      </div>

      {!patientId ? <EmptyState title="Selecciona un paciente" description="El historial clínico se mostrará por paciente." /> : loading ? <Loading label="Cargando notas…" /> : notes.length === 0 ? (
        <EmptyState title="Sin notas todavía" description="Registra la primera evolución con la plantilla que corresponda." action={<button className="secondary" onClick={openNew}>Escribir nota</button>} />
      ) : (
        <div className="notes-list">
          {notes.map(note => (
            <article className="note-card" key={note.id}>
              <div className="note-card-head"><div><span className="template-badge">{note.template}</span><b>{formatDateTime(note.date)}</b></div><button className="ghost small-button" type="button" onClick={() => openEdit(note)}><Edit3 size={15} /> Editar</button></div>
              <div className="note-fields">
                <div><small>Subjetivo</small><p>{note.subjective || '—'}</p></div>
                <div><small>Objetivo</small><p>{note.objective || '—'}</p></div>
                <div><small>Evaluación</small><p>{note.assessment || '—'}</p></div>
                <div><small>Plan</small><p>{note.plan || '—'}</p></div>
              </div>
              <small className="muted">Última modificación: {formatDateTime(note.updatedAt)}</small>
            </article>
          ))}
        </div>
      )}

      {draft && (
        <Modal title={draft.id ? 'Editar nota clínica' : 'Nueva nota clínica'} onClose={() => setDraft(null)} wide>
          <form className="modal-form" onSubmit={save}>
            <div className="form-grid">
              <label>Paciente<select value={draft.patientId} disabled={Boolean(draft.id)} onChange={event => setDraft({ ...draft, patientId: event.target.value })}>{patients.map(patient => <option value={patient.id} key={patient.id}>{patient.fullName}</option>)}</select></label>
              <label>Fecha de consulta<input type="datetime-local" value={draft.date} onChange={event => setDraft({ ...draft, date: event.target.value })} required /></label>
              <label>Plantilla<select value={draft.template} onChange={event => setDraft({ ...draft, template: event.target.value as NoteTemplate })}><option value="SOAP">SOAP</option><option value="DAP">DAP</option></select></label>
            </div>
            <div className="form-grid clinical-fields">
              {([['subjective', 'Subjetivo'], ['objective', 'Objetivo'], ['assessment', 'Evaluación'], ['plan', 'Plan']] as const).map(([field, label]) => (
                <label key={field}>{label}<textarea value={draft[field]} onChange={event => setDraft({ ...draft, [field]: event.target.value })} placeholder={`Escribe el campo ${label.toLowerCase()}…`} /></label>
              ))}
            </div>
            <p className="muted">No se genera contenido clínico automáticamente. La edición queda registrada en la auditoría.</p>
            <div className="modal-actions"><button type="button" className="secondary" onClick={() => setDraft(null)}>Cancelar</button><button className="primary" disabled={saving}>{saving ? 'Guardando…' : 'Guardar nota'}</button></div>
          </form>
        </Modal>
      )}
    </section>
  );
}

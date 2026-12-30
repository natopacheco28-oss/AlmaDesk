import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  addMonths,
  addWeeks,
  eachDayOfInterval,
  endOfDay,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  parseISO,
  startOfDay,
  startOfMonth,
  startOfWeek
} from 'date-fns';
import { es } from 'date-fns/locale';
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, MessageCircle, Plus } from 'lucide-react';

import type { AppointmentInput } from '../../shared/api.js';
import type { Appointment, AppointmentStatus, Modality, Patient } from '../../shared/types.js';
import { EmptyState, Loading, Modal, StatusBadge } from './Primitives';
import { errorMessage, formatMoney } from './utils';

type Notify = (message: string, kind?: 'success' | 'error') => void;
type View = 'day' | 'week' | 'month';

type Draft = {
  id?: string;
  patientId: string;
  date: string;
  startTime: string;
  endTime: string;
  modality: Modality;
  status: AppointmentStatus;
  reason: string;
  notes: string;
  fee: string;
};

function draftFromAppointment(appointment: Appointment | undefined, patients: Patient[], cursor: Date): Draft {
  if (!appointment) {
    return {
      patientId: patients[0]?.id ?? '',
      date: format(cursor, 'yyyy-MM-dd'),
      startTime: '10:00',
      endTime: '11:00',
      modality: 'in_person',
      status: 'scheduled',
      reason: 'Consulta',
      notes: '',
      fee: ''
    };
  }
  const starts = parseISO(appointment.startsAt);
  const ends = parseISO(appointment.endsAt);
  return {
    id: appointment.id,
    patientId: appointment.patientId,
    date: format(starts, 'yyyy-MM-dd'),
    startTime: format(starts, 'HH:mm'),
    endTime: format(ends, 'HH:mm'),
    modality: appointment.modality,
    status: appointment.status,
    reason: appointment.reason ?? '',
    notes: appointment.notes ?? '',
    fee: appointment.fee === undefined ? '' : String(appointment.fee)
  };
}

export function AgendaView({
  patients,
  canSeeClinical,
  onChanged,
  notify
}: {
  patients: Patient[];
  canSeeClinical: boolean;
  onChanged: () => void;
  notify: Notify;
}) {
  const [view, setView] = useState<View>('week');
  const [cursor, setCursor] = useState(() => new Date());
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);

  const range = useMemo(() => {
    if (view === 'day') return { from: startOfDay(cursor), to: endOfDay(cursor) };
    if (view === 'week') {
      return {
        from: startOfWeek(cursor, { weekStartsOn: 1 }),
        to: endOfWeek(cursor, { weekStartsOn: 1 })
      };
    }
    return { from: startOfMonth(cursor), to: endOfMonth(cursor) };
  }, [cursor, view]);

  const loadAppointments = useCallback(async () => {
    setLoading(true);
    try {
      setAppointments(await window.alma.appointments.list(range.from.toISOString(), range.to.toISOString()));
    } catch (cause) {
      notify(errorMessage(cause), 'error');
    } finally {
      setLoading(false);
    }
  }, [notify, range.from, range.to]);

  useEffect(() => {
    void loadAppointments();
  }, [loadAppointments]);

  const days = useMemo(() => {
    if (view === 'day') return [cursor];
    if (view === 'week') {
      return eachDayOfInterval({
        start: startOfWeek(cursor, { weekStartsOn: 1 }),
        end: endOfWeek(cursor, { weekStartsOn: 1 })
      });
    }
    return eachDayOfInterval({
      start: startOfWeek(startOfMonth(cursor), { weekStartsOn: 1 }),
      end: endOfWeek(endOfMonth(cursor), { weekStartsOn: 1 })
    });
  }, [cursor, view]);

  function appointmentsOn(day: Date) {
    return appointments.filter(appointment => isSameDay(parseISO(appointment.startsAt), day));
  }

  function move(direction: number) {
    if (view === 'day') setCursor(current => new Date(current.getFullYear(), current.getMonth(), current.getDate() + direction));
    else if (view === 'week') setCursor(current => addWeeks(current, direction));
    else setCursor(current => addMonths(current, direction));
  }

  function openNew() {
    if (!patients.length) {
      notify('Primero agrega un paciente para poder agendar.', 'error');
      return;
    }
    setDraft(draftFromAppointment(undefined, patients, cursor));
  }

  function openEdit(appointment: Appointment) {
    setDraft(draftFromAppointment(appointment, patients, cursor));
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft) return;
    const starts = new Date(`${draft.date}T${draft.startTime}:00`);
    const ends = new Date(`${draft.date}T${draft.endTime}:00`);
    if (Number.isNaN(starts.getTime()) || Number.isNaN(ends.getTime()) || ends <= starts) {
      notify('Revisa la fecha y el horario de la cita.', 'error');
      return;
    }

    setSaving(true);
    try {
      const input: AppointmentInput = {
        id: draft.id,
        patientId: draft.patientId,
        startsAt: starts.toISOString(),
        endsAt: ends.toISOString(),
        modality: draft.modality,
        status: draft.status,
        reason: draft.reason,
        notes: canSeeClinical ? draft.notes : undefined,
        fee: draft.fee ? Number(draft.fee) : draft.id && canSeeClinical ? 0 : undefined
      };
      await window.alma.appointments.save(input);
      setDraft(null);
      await loadAppointments();
      onChanged();
      notify(draft.id ? 'Cita actualizada.' : 'Cita guardada.', 'success');
    } catch (cause) {
      notify(errorMessage(cause), 'error');
    } finally {
      setSaving(false);
    }
  }

  async function changeStatus(appointment: Appointment, status: AppointmentStatus) {
    try {
      await window.alma.appointments.setStatus({ id: appointment.id, status });
      await loadAppointments();
      onChanged();
      notify('Estado de la cita actualizado.', 'success');
    } catch (cause) {
      notify(errorMessage(cause), 'error');
    }
  }

  async function openWhatsapp(appointment: Appointment) {
    const patient = patients.find(item => item.id === appointment.patientId);
    if (!patient) return;
    try {
      await window.alma.whatsapp(
        patient.phone,
        `Hola ${patient.fullName}, te recordamos tu cita del ${format(parseISO(appointment.startsAt), "d 'de' MMMM 'a las' HH:mm", { locale: es })}.`
      );
      notify('WhatsApp se abrió. Revisa y envía el mensaje desde allí; AlmaDesk no lo envía automáticamente.', 'success');
    } catch (cause) {
      notify(errorMessage(cause), 'error');
    }
  }

  function appointmentButton(appointment: Appointment, compact = false) {
    return (
      <button type="button" className={`appointment-chip ${compact ? 'compact' : ''}`} onClick={() => openEdit(appointment)}>
        <span><Clock3 size={13} />{format(parseISO(appointment.startsAt), 'HH:mm')}</span>
        <b>{appointment.patientName ?? 'Paciente'}</b>
        {!compact && <StatusBadge status={appointment.status} />}
      </button>
    );
  }

  const title = view === 'month'
    ? format(cursor, 'MMMM yyyy', { locale: es })
    : view === 'week'
      ? `${format(range.from, 'd MMM', { locale: es })} – ${format(range.to, 'd MMM yyyy', { locale: es })}`
      : format(cursor, "EEEE, d 'de' MMMM 'de' yyyy", { locale: es });

  return (
    <section className="panel agenda-panel">
      <div className="panel-head agenda-head">
        <div>
          <span className="eyebrow">AGENDA</span>
          <h3>Citas y recordatorios</h3>
          <p>Consulta el calendario y evita cruces de horario.</p>
        </div>
        <button className="primary" type="button" onClick={openNew}><Plus size={17} /> Nueva cita</button>
      </div>

      <div className="calendar-toolbar">
        <div className="calendar-nav">
          <button className="icon-btn" type="button" onClick={() => move(-1)} aria-label="Periodo anterior"><ChevronLeft size={18} /></button>
          <button className="secondary" type="button" onClick={() => setCursor(new Date())}>Hoy</button>
          <button className="icon-btn" type="button" onClick={() => move(1)} aria-label="Periodo siguiente"><ChevronRight size={18} /></button>
          <h3>{title}</h3>
        </div>
        <div className="segmented">
          {([['day', 'Diaria'], ['week', 'Semanal'], ['month', 'Mensual']] as const).map(([value, label]) => (
            <button type="button" key={value} className={view === value ? 'active' : ''} onClick={() => setView(value)}>{label}</button>
          ))}
        </div>
      </div>

      {loading ? <Loading label="Cargando agenda…" /> : view === 'month' ? (
        <div className="month-grid">
          {['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map(day => <div className="weekday" key={day}>{day}</div>)}
          {days.map(day => {
            const items = appointmentsOn(day);
            return (
              <div className={`month-day ${isSameMonth(day, cursor) ? '' : 'outside'}`} key={day.toISOString()}>
                <button type="button" className="day-number" onClick={() => { setCursor(day); setView('day'); }}>{format(day, 'd')}</button>
                <div className="month-appointments">{items.slice(0, 3).map(item => <span key={item.id} onClick={() => openEdit(item)}>{format(parseISO(item.startsAt), 'HH:mm')} {item.patientName}</span>)}{items.length > 3 && <small>+{items.length - 3} más</small>}</div>
              </div>
            );
          })}
        </div>
      ) : view === 'week' ? (
        <div className="week-grid">
          {days.map(day => {
            const items = appointmentsOn(day);
            return (
              <div className={`week-day ${isSameDay(day, new Date()) ? 'today' : ''}`} key={day.toISOString()}>
                <div className="week-day-head"><span>{format(day, 'EEE', { locale: es })}</span><b>{format(day, 'd')}</b></div>
                <div className="week-appointments">{items.length ? items.map(item => <span key={item.id}>{appointmentButton(item, true)}</span>) : <small>Sin citas</small>}</div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="agenda-list">
          {appointmentsOn(cursor).length === 0 ? <EmptyState title="No hay citas este día" description="Cambia de fecha o crea una nueva cita." action={<button className="secondary" onClick={openNew}>Crear cita</button>} /> : appointmentsOn(cursor).map(appointment => (
            <article className="agenda-item" key={appointment.id}>
              <div className="agenda-time"><b>{format(parseISO(appointment.startsAt), 'HH:mm')}</b><small>{format(parseISO(appointment.endsAt), 'HH:mm')}</small></div>
              <button type="button" className="agenda-person" onClick={() => openEdit(appointment)}><b>{appointment.patientName}</b><small>{appointment.reason || 'Consulta'} · {appointment.modality === 'online' ? 'En línea' : 'Presencial'}</small></button>
              <StatusBadge status={appointment.status} />
              <div className="row-actions">
                {appointment.status !== 'confirmed' && appointment.status !== 'cancelled' && <button className="link-button" onClick={() => void changeStatus(appointment, 'confirmed')}>Confirmar</button>}
                {appointment.status !== 'completed' && appointment.status !== 'cancelled' && <button className="link-button" onClick={() => void changeStatus(appointment, 'completed')}>Completar</button>}
                <button className="icon-btn small" type="button" onClick={() => void openWhatsapp(appointment)} aria-label="Abrir recordatorio de WhatsApp"><MessageCircle size={16} /></button>
              </div>
            </article>
          ))}
        </div>
      )}

      {!loading && view !== 'day' && appointments.length === 0 && <EmptyState title="Agenda vacía" description="Las citas de este periodo aparecerán aquí." action={<button className="secondary" onClick={openNew}><CalendarDays size={16} /> Agregar cita</button>} />}

      {draft && (
        <Modal title={draft.id ? 'Editar cita' : 'Nueva cita'} onClose={() => setDraft(null)} wide>
          <form className="modal-form" onSubmit={save}>
            <div className="form-grid">
              <label>Paciente
                <select value={draft.patientId} onChange={event => setDraft({ ...draft, patientId: event.target.value })} required>
                  <option value="">Seleccionar paciente</option>
                  {patients.map(patient => <option value={patient.id} key={patient.id}>{patient.fullName}</option>)}
                </select>
              </label>
              <label>Fecha<input type="date" value={draft.date} onChange={event => setDraft({ ...draft, date: event.target.value })} required /></label>
              <label>Hora de inicio<input type="time" value={draft.startTime} onChange={event => setDraft({ ...draft, startTime: event.target.value })} required /></label>
              <label>Hora de fin<input type="time" value={draft.endTime} onChange={event => setDraft({ ...draft, endTime: event.target.value })} required /></label>
              <label>Modalidad<select value={draft.modality} onChange={event => setDraft({ ...draft, modality: event.target.value as Modality })}><option value="in_person">Presencial</option><option value="online">En línea</option></select></label>
              <label>Estado<select value={draft.status} onChange={event => setDraft({ ...draft, status: event.target.value as AppointmentStatus })}>{Object.entries({ scheduled: 'Programada', confirmed: 'Confirmada', completed: 'Completada', cancelled: 'Cancelada', no_show: 'No asistió' }).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
              {canSeeClinical && <label className="full-field">Honorarios de la cita (MXN, opcional)<input type="number" min="0" step="0.01" value={draft.fee} onChange={event => setDraft({ ...draft, fee: event.target.value })} placeholder="Se usará para calcular adeudos" /></label>}
              <label className="full-field">Motivo<input value={draft.reason} onChange={event => setDraft({ ...draft, reason: event.target.value })} placeholder="Consulta, seguimiento…" /></label>
              {canSeeClinical && <label className="full-field">Notas de la cita<textarea value={draft.notes} onChange={event => setDraft({ ...draft, notes: event.target.value })} /></label>}
            </div>
            <div className="modal-actions split-actions">
              <button type="button" className="secondary" onClick={() => setDraft(null)}>Cancelar</button>
              <div>{draft.id && <button type="button" className="ghost" onClick={() => { const patient = patients.find(item => item.id === draft.patientId); if (patient) { const appointment = appointments.find(item => item.id === draft.id); if (appointment) void openWhatsapp(appointment); } }}>WhatsApp</button>}<button className="primary" disabled={saving}>{saving ? 'Guardando…' : 'Guardar cita'}</button></div>
            </div>
            {canSeeClinical && draft.fee && <p className="muted">Honorarios: {formatMoney(Number(draft.fee))}. Los pagos vinculados descontarán este importe.</p>}
          </form>
        </Modal>
      )}
    </section>
  );
}

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { isSameMonth, isToday, parseISO } from 'date-fns';
import { FileText, Plus, Wallet } from 'lucide-react';

import type { PaymentInput } from '../../shared/api.js';
import type { Appointment, Patient, Payment } from '../../shared/types.js';
import logoUrl from '../../../assets/almadesk-logo.svg';
import { EmptyState, Loading, Modal } from './Primitives';
import { errorMessage, formatDateTime, formatMoney, toLocalDateTimeInput } from './utils';

type Notify = (message: string, kind?: 'success' | 'error') => void;

type PaymentDraft = {
  id?: string;
  patientId: string;
  appointmentId?: string;
  amount: string;
  paidAt: string;
  method: string;
  note: string;
};

function emptyDraft(patients: Patient[]): PaymentDraft {
  return {
    patientId: patients[0]?.id ?? '',
    amount: '',
    paidAt: toLocalDateTimeInput(new Date().toISOString()),
    method: 'Efectivo',
    note: ''
  };
}

export function FinanceView({
  patients,
  onChanged,
  notify
}: {
  patients: Patient[];
  onChanged: () => void;
  notify: Notify;
}) {
  const [payments, setPayments] = useState<Payment[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [patientFilter, setPatientFilter] = useState('');
  const [draft, setDraft] = useState<PaymentDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [receipt, setReceipt] = useState<Payment | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [paymentList, appointmentList] = await Promise.all([
        window.alma.payments.list(),
        window.alma.appointments.list('2000-01-01T00:00:00.000Z', '2100-01-01T00:00:00.000Z')
      ]);
      setPayments(paymentList);
      setAppointments(appointmentList);
    } catch (cause) {
      notify(errorMessage(cause), 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredPayments = useMemo(() => patientFilter
    ? payments.filter(payment => payment.patientId === patientFilter)
    : payments, [patientFilter, payments]);

  const incomeToday = payments.filter(payment => isToday(parseISO(payment.paidAt))).reduce((sum, payment) => sum + payment.amount, 0);
  const incomeMonth = payments.filter(payment => isSameMonth(parseISO(payment.paidAt), new Date())).reduce((sum, payment) => sum + payment.amount, 0);

  const debts = useMemo(() => appointments
    .filter(appointment => appointment.status !== 'cancelled' && (appointment.fee ?? 0) > 0)
    .map(appointment => {
      const paid = payments
        .filter(payment => payment.appointmentId === appointment.id)
        .reduce((sum, payment) => sum + payment.amount, 0);
      return {
        appointment,
        paid,
        balance: Math.max(0, (appointment.fee ?? 0) - paid)
      };
    })
    .filter(item => item.balance > 0), [appointments, payments]);

  const outstanding = debts.reduce((sum, item) => sum + item.balance, 0);

  function openNew() {
    if (!patients.length) {
      notify('Primero agrega un paciente.', 'error');
      return;
    }
    setDraft(emptyDraft(patients));
  }

  function openDebtPayment(patientId: string, appointmentId: string, amount: number) {
    setDraft({
      ...emptyDraft(patients),
      patientId,
      appointmentId,
      amount: amount.toFixed(2)
    });
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft) return;
    const paidAt = new Date(draft.paidAt);
    if (Number.isNaN(paidAt.getTime()) || Number(draft.amount) <= 0) {
      notify('Revisa la fecha y el importe del pago.', 'error');
      return;
    }
    setSaving(true);
    try {
      const input: PaymentInput = {
        id: draft.id,
        patientId: draft.patientId,
        appointmentId: draft.appointmentId || null,
        amount: Number(draft.amount),
        paidAt: paidAt.toISOString(),
        method: draft.method,
        note: draft.note
      };
      await window.alma.payments.save(input);
      setDraft(null);
      await load();
      onChanged();
      notify('Pago registrado.', 'success');
    } catch (cause) {
      notify(errorMessage(cause), 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <section className="panel finance-panel">
        <div className="panel-head">
          <div><span className="eyebrow">FINANZAS</span><h3>Pagos y adeudos</h3><p>Resumen local de cobros del consultorio.</p></div>
          <button className="primary" type="button" onClick={openNew}><Plus size={17} /> Registrar pago</button>
        </div>

        <div className="finance-metrics">
          <article><span>Ingresos de hoy</span><strong>{formatMoney(incomeToday)}</strong><small><Wallet size={15} /> Pagos de la fecha actual</small></article>
          <article><span>Ingresos del mes</span><strong>{formatMoney(incomeMonth)}</strong><small>Base para el resumen mensual</small></article>
          <article className="debt-metric"><span>Adeudos por cita</span><strong>{formatMoney(outstanding)}</strong><small>{debts.length} citas con saldo pendiente</small></article>
        </div>

        <section className="debt-section">
          <div className="section-title"><div><h3>Saldos pendientes</h3><p>Se calculan con los honorarios de citas menos pagos vinculados.</p></div></div>
          {debts.length === 0 ? <p className="muted empty-inline">No hay adeudos registrados.</p> : <div className="table"><div className="tr th"><span>Paciente / cita</span><span>Honorarios</span><span>Pagado</span><span>Saldo</span><span /></div>{debts.map(item => (
            <div className="tr finance-row" key={item.appointment.id}>
              <div><b>{item.appointment.patientName}</b><small>{formatDateTime(item.appointment.startsAt)}</small></div>
              <span>{formatMoney(item.appointment.fee ?? 0)}</span><span>{formatMoney(item.paid)}</span><b className="debt-amount">{formatMoney(item.balance)}</b>
              <button className="secondary small-button" type="button" onClick={() => openDebtPayment(item.appointment.patientId, item.appointment.id, item.balance)}>Cobrar</button>
            </div>
          ))}</div>}
        </section>

        <div className="toolbar finance-toolbar">
          <div><h3>Historial de pagos</h3><p>{filteredPayments.length} movimientos</p></div>
          <select value={patientFilter} onChange={event => setPatientFilter(event.target.value)} aria-label="Filtrar pagos por paciente"><option value="">Todos los pacientes</option>{patients.map(patient => <option value={patient.id} key={patient.id}>{patient.fullName}</option>)}</select>
        </div>

        {loading ? <Loading label="Cargando finanzas…" /> : filteredPayments.length === 0 ? <EmptyState title="Sin pagos" description="Registra un cobro para comenzar el historial." action={<button className="secondary" onClick={openNew}>Registrar pago</button>} /> : (
          <div className="table payment-table"><div className="tr th"><span>Fecha</span><span>Paciente</span><span>Método</span><span>Importe</span><span>Recibo</span></div>{filteredPayments.map(payment => (
            <div className="tr finance-row" key={payment.id}>
              <span>{formatDateTime(payment.paidAt)}</span><div><b>{payment.patientName ?? patients.find(patient => patient.id === payment.patientId)?.fullName ?? 'Paciente'}</b>{payment.note && <small>{payment.note}</small>}</div><span>{payment.method}</span><b>{formatMoney(payment.amount)}</b><button className="icon-btn small" type="button" onClick={() => setReceipt(payment)} aria-label="Abrir recibo"><FileText size={17} /></button>
            </div>
          ))}</div>
        )}
      </section>

      {draft && (
        <Modal title="Registrar pago" onClose={() => setDraft(null)} wide>
          <form className="modal-form" onSubmit={save}>
            <div className="form-grid">
              <label>Paciente<select value={draft.patientId} onChange={event => setDraft({ ...draft, patientId: event.target.value, appointmentId: undefined })} required><option value="">Seleccionar</option>{patients.map(patient => <option value={patient.id} key={patient.id}>{patient.fullName}</option>)}</select></label>
              <label>Cita vinculada (opcional)<select value={draft.appointmentId ?? ''} onChange={event => setDraft({ ...draft, appointmentId: event.target.value || undefined })}><option value="">Sin vincular</option>{appointments.filter(appointment => appointment.patientId === draft.patientId).map(appointment => <option value={appointment.id} key={appointment.id}>{formatDateTime(appointment.startsAt)} · {formatMoney(appointment.fee ?? 0)}</option>)}</select></label>
              <label>Importe (MXN)<input type="number" min="0.01" step="0.01" value={draft.amount} onChange={event => setDraft({ ...draft, amount: event.target.value })} required /></label>
              <label>Método<select value={draft.method} onChange={event => setDraft({ ...draft, method: event.target.value })}><option>Efectivo</option><option>Transferencia</option><option>Tarjeta</option><option>Otro</option></select></label>
              <label>Fecha de pago<input type="datetime-local" value={draft.paidAt} onChange={event => setDraft({ ...draft, paidAt: event.target.value })} required /></label>
              <label>Nota<input value={draft.note} onChange={event => setDraft({ ...draft, note: event.target.value })} /></label>
            </div>
            <p className="muted">Vincula la cita para descontar el pago del adeudo correspondiente. No se genera un recibo fiscal.</p>
            <div className="modal-actions"><button type="button" className="secondary" onClick={() => setDraft(null)}>Cancelar</button><button className="primary" disabled={saving}>{saving ? 'Guardando…' : 'Guardar pago'}</button></div>
          </form>
        </Modal>
      )}

      {receipt && (
        <Modal title="Recibo de pago" onClose={() => setReceipt(null)}>
          <div className="receipt" id="payment-receipt">
            <div className="receipt-brand"><img src={logoUrl} alt="" /><div><h3>AlmaDesk</h3><p>Recibo de pago local</p></div></div>
            <hr />
            <p><strong>Folio:</strong> {receipt.id}</p><p><strong>Fecha:</strong> {formatDateTime(receipt.paidAt)}</p><p><strong>Paciente:</strong> {receipt.patientName ?? patients.find(patient => patient.id === receipt.patientId)?.fullName ?? '—'}</p><p><strong>Método:</strong> {receipt.method}</p>
            <div className="receipt-total"><span>Importe</span><strong>{formatMoney(receipt.amount)}</strong></div>
            {receipt.note && <p><strong>Nota:</strong> {receipt.note}</p>}
            <p className="muted">Documento informativo; no es un recibo fiscal.</p>
          </div>
          <div className="modal-actions"><button className="secondary" type="button" onClick={() => setReceipt(null)}>Cerrar</button><button className="primary" type="button" onClick={() => window.print()}>Imprimir / guardar PDF</button></div>
        </Modal>
      )}
    </>
  );
}

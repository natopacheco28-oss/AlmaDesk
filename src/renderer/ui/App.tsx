import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  CalendarDays,
  HeartPulse,
  LayoutDashboard,
  LogOut,
  Moon,
  Plus,
  Settings,
  Sun,
  Users,
  Wallet
} from 'lucide-react';

import type { DashboardData, Patient, Role, UserAccount } from '../../shared/types.js';
import logoUrl from '../../../assets/almadesk-logo.svg';
import { AgendaView } from './AgendaView';
import { AuthScreen, type AuthMode } from './AuthScreen';
import { ClinicalView } from './ClinicalView';
import { FinanceView } from './FinanceView';
import { EmptyState, Loading, Modal } from './Primitives';
import { PatientsView } from './PatientsView';
import { SettingsView } from './SettingsView';
import { errorMessage, roleLabel } from './utils';

type Tab = 'Inicio' | 'Agenda' | 'Pacientes' | 'Historial clínico' | 'Finanzas' | 'Configuración';
type Toast = { message: string; kind: 'success' | 'error' } | null;

const allRoles: Role[] = ['admin', 'psychologist', 'assistant'];
const clinicalRoles: Role[] = ['admin', 'psychologist'];

export default function App() {
  const [booting, setBooting] = useState(true);
  const [authMode, setAuthMode] = useState<AuthMode>('login');
  const [user, setUser] = useState<UserAccount | null>(null);
  const [tab, setTab] = useState<Tab>('Inicio');
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [dark, setDark] = useState(false);
  const [toast, setToast] = useState<Toast>(null);
  const [recoveryCode, setRecoveryCode] = useState<{ code: string; title: string } | null>(null);

  const notify = useCallback((message: string, kind: 'success' | 'error' = 'success') => {
    setToast({ message, kind });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 7000);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  const handleSessionExpired = useCallback((message: string) => {
    setUser(null);
    setDashboard(null);
    setPatients([]);
    setAuthMode('login');
    setTab('Inicio');
    notify(message, 'error');
  }, [notify]);

  const loadWorkspace = useCallback(async () => {
    if (!user) return;
    try {
      const [summary, patientList] = await Promise.all([
        window.alma.dashboard(),
        window.alma.patients.list()
      ]);
      setDashboard(summary);
      setPatients(patientList);
    } catch (cause) {
      const message = errorMessage(cause);
      if (message.includes('Sesión expirada')) handleSessionExpired('Tu sesión expiró. Inicia sesión nuevamente.');
      else notify(message, 'error');
    }
  }, [handleSessionExpired, notify, user]);

  useEffect(() => {
    let active = true;
    if (!window.alma) {
      setBooting(false);
      notify('Abre AlmaDesk como aplicación de escritorio para usar el acceso seguro.', 'error');
      return () => { active = false; };
    }
    window.alma.status().then(status => {
      if (!active) return;
      if (status.user) setUser(status.user);
      else setAuthMode(status.needsSetup ? 'setup' : 'login');
    }).catch(cause => {
      if (active) notify(errorMessage(cause), 'error');
    }).finally(() => {
      if (active) setBooting(false);
    });
    return () => { active = false; };
  }, [notify]);

  useEffect(() => {
    if (!user) return;
    setWorkspaceLoading(true);
    void loadWorkspace().finally(() => setWorkspaceLoading(false));
  }, [loadWorkspace, user]);

  function authenticated(account: UserAccount, code?: string) {
    setUser(account);
    setAuthMode('login');
    setTab('Inicio');
    if (code) setRecoveryCode({ code, title: 'Guarda tu código de recuperación' });
  }

  async function copyRecoveryCode() {
    if (!recoveryCode) return;
    try {
      if (!navigator.clipboard) throw new Error('Clipboard no disponible');
      await navigator.clipboard.writeText(recoveryCode.code);
      notify('Código copiado.', 'success');
    } catch {
      notify('Selecciona y copia el código manualmente.', 'error');
    }
  }

  async function logout() {
    try {
      await window.alma.logout();
    } catch (cause) {
      notify(errorMessage(cause), 'error');
    } finally {
      setUser(null);
      setDashboard(null);
      setPatients([]);
      setAuthMode('login');
      setTab('Inicio');
    }
  }

  if (!user) {
    if (booting) return <main className="login-shell"><Loading label="Preparando AlmaDesk…" /></main>;
    return <AuthScreen mode={authMode} onModeChange={setAuthMode} onAuthenticated={authenticated} onRecoveryDone={message => notify(message, 'success')} />;
  }

  const canSeeClinical = clinicalRoles.includes(user.role);
  const navigation: Array<{ name: Tab; icon: typeof LayoutDashboard; roles: Role[] }> = [
    { name: 'Inicio', icon: LayoutDashboard, roles: allRoles },
    { name: 'Agenda', icon: CalendarDays, roles: allRoles },
    { name: 'Pacientes', icon: Users, roles: allRoles },
    { name: 'Historial clínico', icon: HeartPulse, roles: clinicalRoles },
    { name: 'Finanzas', icon: Wallet, roles: clinicalRoles },
    { name: 'Configuración', icon: Settings, roles: clinicalRoles }
  ];

  function content(currentUser: UserAccount) {
    if (tab === 'Pacientes') return <PatientsView patients={patients} canManage={currentUser.role !== 'assistant'} onChanged={() => void loadWorkspace()} notify={notify} />;
    if (tab === 'Agenda') return <AgendaView patients={patients} canSeeClinical={canSeeClinical} onChanged={() => void loadWorkspace()} notify={notify} />;
    if (tab === 'Historial clínico') return canSeeClinical ? <ClinicalView patients={patients} notify={notify} /> : <NoAccess />;
    if (tab === 'Finanzas') return canSeeClinical ? <FinanceView patients={patients} onChanged={() => void loadWorkspace()} notify={notify} /> : <NoAccess />;
    if (tab === 'Configuración') return canSeeClinical ? <SettingsView user={currentUser} dark={dark} onDarkChange={setDark} onRecoveryCode={(code, title) => setRecoveryCode({ code, title })} onSessionExpired={handleSessionExpired} notify={notify} /> : <NoAccess />;
    return <Dashboard data={dashboard} user={currentUser} onNewAppointment={() => setTab('Agenda')} onOpenAgenda={() => setTab('Agenda')} />;
  }

  return (
    <div className={dark ? 'app dark' : 'app'}>
      <aside className="sidebar">
        <div className="brand"><img src={logoUrl} alt="AlmaDesk" /><div><b>AlmaDesk</b><small>Gestión clínica</small></div></div>
        <div className="nav-label">MENÚ PRINCIPAL</div>
        <nav>{navigation.filter(item => item.roles.includes(user.role)).map(item => {
          const Icon = item.icon;
          return <button key={item.name} onClick={() => setTab(item.name)} className={tab === item.name ? 'nav active' : 'nav'}><Icon size={18} />{item.name}</button>;
        })}</nav>
        <div className="sidebar-bottom">
          <div className="user-chip"><div className="avatar">{user.displayName.charAt(0).toUpperCase()}</div><div><b>{user.displayName}</b><small>{roleLabel(user.role)}</small></div></div>
          <button className="nav" onClick={() => void logout()}><LogOut size={18} />Cerrar sesión</button>
        </div>
      </aside>

      <main className="main">
        <header><div><span className="eyebrow">CONSULTORIO</span><h2>{tab}</h2></div><div className="header-actions"><button className="icon-btn" type="button" onClick={() => setDark(!dark)} aria-label="Cambiar tema">{dark ? <Sun size={19} /> : <Moon size={19} />}</button><div className="avatar">{user.displayName.charAt(0).toUpperCase()}</div></div></header>
        {workspaceLoading ? <Loading label="Actualizando tu espacio…" /> : content(user)}
      </main>

      {toast && <div className={`toast ${toast.kind}`} role="status">{toast.message}<button type="button" onClick={() => setToast(null)} aria-label="Cerrar notificación">×</button></div>}

      {recoveryCode && <Modal title={recoveryCode.title} onClose={() => setRecoveryCode(null)}><div className="recovery-code-content"><div className="recovery-code-box"><code>{recoveryCode.code}</code></div><p>Guárdalo ahora en un lugar seguro. Se mostrará una sola vez y servirá para recuperar el acceso si lo necesitas.</p><p className="muted">Después de usarlo para recuperar la contraseña, el código se invalida. No es una contraseña predeterminada.</p><div className="modal-actions"><button className="secondary" type="button" onClick={() => void copyRecoveryCode()}>Copiar código</button><button className="primary" type="button" onClick={() => setRecoveryCode(null)}>Ya lo guardé</button></div></div></Modal>}
    </div>
  );
}

function NoAccess() {
  return <section className="panel"><EmptyState title="Acceso restringido" description="Tu rol no permite consultar este módulo." /></section>;
}

function Dashboard({
  data,
  user,
  onNewAppointment,
  onOpenAgenda
}: {
  data: DashboardData | null;
  user: UserAccount;
  onNewAppointment: () => void;
  onOpenAgenda: () => void;
}) {
  return <>
    <section className="welcome"><div><span className="eyebrow">PANEL GENERAL</span><h1>Hola, {user.displayName.split(' ')[0]} 👋</h1><p>Este es el resumen de actividad de tu consultorio.</p></div><button className="primary" onClick={onNewAppointment}><Plus size={17} />Nueva cita</button></section>
    <section className="metrics"><Metric title="Citas de hoy" value={String(data?.todayAppointments ?? 0)} icon={<CalendarDays />} hint="Agenda del día" /><Metric title="Ingresos del mes" value={data?.monthIncome === null ? 'Restringido' : `$${Number(data?.monthIncome ?? 0).toLocaleString('es-MX')}`} icon={<Wallet />} hint="Pagos registrados" /><Metric title="Pacientes activos" value={String(data?.activePatients ?? 0)} icon={<Users />} hint="En seguimiento" /></section>
    <section className="panel"><div className="panel-head"><div><h3>Próximas actividades</h3><p>Vista general de tu agenda</p></div><button className="ghost" onClick={onOpenAgenda}>Ver agenda</button></div>{data?.upcoming.length ? <div className="upcoming-list">{data.upcoming.map(appointment => <button className="upcoming-row" key={appointment.id} onClick={onOpenAgenda}><div><b>{appointment.patientName}</b><small>{new Date(appointment.startsAt).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}</small></div><span>{appointment.reason || 'Consulta'}</span></button>)}</div> : <EmptyState title="Tu espacio está listo" description="Las citas registradas aparecerán aquí." action={<button className="secondary" onClick={onNewAppointment}>Agendar una cita</button>} />}</section>
  </>;
}

function Metric({ title, value, icon, hint }: { title: string; value: string; icon: ReactNode; hint: string }) {
  return <article className="metric"><div className="metric-top"><span>{title}</span><i>{icon}</i></div><strong>{value}</strong><small>{hint}</small></article>;
}

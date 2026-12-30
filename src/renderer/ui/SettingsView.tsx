import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Database,
  Download,
  History,
  KeyRound,
  Moon,
  Save,
  ShieldCheck,
  Sun,
  Upload,
  Users
} from 'lucide-react';

import type { ClinicSettings, Role, UserAccount } from '../../shared/types.js';
import type { AuditEntry } from '../../shared/types.js';
import { Loading, Modal } from './Primitives';
import { errorMessage, formatDateTime, roleLabel } from './utils';

type Notify = (message: string, kind?: 'success' | 'error') => void;
type BackupAction = 'export' | 'import';

export function SettingsView({
  user,
  dark,
  onDarkChange,
  onRecoveryCode,
  onSessionExpired,
  notify
}: {
  user: UserAccount;
  dark: boolean;
  onDarkChange: (dark: boolean) => void;
  onRecoveryCode: (code: string, title: string) => void;
  onSessionExpired: (message: string) => void;
  notify: Notify;
}) {
  const isAdmin = user.role === 'admin';
  const [settings, setSettings] = useState<ClinicSettings | null>(null);
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [userFormOpen, setUserFormOpen] = useState(false);
  const [userDraft, setUserDraft] = useState({ username: '', displayName: '', role: 'psychologist' as Role, password: '', confirmation: '' });
  const [creatingUser, setCreatingUser] = useState(false);
  const [backupAction, setBackupAction] = useState<BackupAction | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [passphraseConfirmation, setPassphraseConfirmation] = useState('');
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupMessage, setBackupMessage] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const clinic = await window.alma.settings.get();
      setSettings(clinic);
      if (isAdmin) {
        const [userList, entries] = await Promise.all([window.alma.users.list(), window.alma.audit.list()]);
        setUsers(userList);
        setAuditEntries(entries);
      }
    } catch (cause) {
      notify(errorMessage(cause), 'error');
    } finally {
      setLoading(false);
    }
  }, [isAdmin, notify]);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveSettings(event: FormEvent) {
    event.preventDefault();
    if (!settings) return;
    setSavingSettings(true);
    try {
      await window.alma.settings.save(settings);
      onDarkChange(settings.theme === 'dark');
      notify('Configuración guardada.', 'success');
    } catch (cause) {
      notify(errorMessage(cause), 'error');
    } finally {
      setSavingSettings(false);
    }
  }

  async function changePassword(event: FormEvent) {
    event.preventDefault();
    if (newPassword !== passwordConfirmation) {
      notify('Las nuevas contraseñas no coinciden.', 'error');
      return;
    }
    setChangingPassword(true);
    try {
      await window.alma.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setPasswordConfirmation('');
      notify('Contraseña actualizada. Las demás sesiones fueron cerradas.', 'success');
    } catch (cause) {
      notify(errorMessage(cause), 'error');
    } finally {
      setChangingPassword(false);
    }
  }

  async function createUser(event: FormEvent) {
    event.preventDefault();
    if (userDraft.password !== userDraft.confirmation) {
      notify('Las contraseñas no coinciden.', 'error');
      return;
    }
    setCreatingUser(true);
    try {
      const result = await window.alma.users.create({
        username: userDraft.username,
        displayName: userDraft.displayName,
        role: userDraft.role,
        password: userDraft.password
      });
      if (!result.ok) throw new Error(result.error ?? 'No fue posible crear el usuario.');
      setUserFormOpen(false);
      setUserDraft({ username: '', displayName: '', role: 'psychologist', password: '', confirmation: '' });
      await load();
      if (result.recoveryCode) onRecoveryCode(result.recoveryCode, 'Código de recuperación del nuevo usuario');
      notify('Usuario creado.', 'success');
    } catch (cause) {
      notify(errorMessage(cause), 'error');
    } finally {
      setCreatingUser(false);
    }
  }

  async function rotateRecoveryCode(id: string) {
    try {
      const result = await window.alma.users.recoveryCode(id);
      if (result.recoveryCode) onRecoveryCode(result.recoveryCode, 'Nuevo código de recuperación de un solo uso');
    } catch (cause) {
      notify(errorMessage(cause), 'error');
    }
  }

  async function toggleUser(account: UserAccount) {
    try {
      await window.alma.users.setActive({ id: account.id, active: !account.active });
      await load();
      notify(account.active ? 'Usuario desactivado.' : 'Usuario activado.', 'success');
    } catch (cause) {
      notify(errorMessage(cause), 'error');
    }
  }

  async function runBackup(event: FormEvent) {
    event.preventDefault();
    if (!backupAction) return;
    if (backupAction === 'export' && passphrase !== passphraseConfirmation) {
      notify('Las frases de cifrado no coinciden.', 'error');
      return;
    }
    setBackupBusy(true);
    setBackupMessage('');
    try {
      const result = backupAction === 'export'
        ? await window.alma.backup.export(passphrase)
        : await window.alma.backup.import(passphrase);
      if (!result.ok) throw new Error(result.message ?? 'No se pudo completar el respaldo.');
      const message = backupAction === 'export'
        ? `Respaldo cifrado creado: ${result.filePath}`
        : `Restauración completada. Copia previa: ${result.safetyBackupPath}`;
      setBackupMessage(message);
      notify(message, 'success');
      setPassphrase('');
      setPassphraseConfirmation('');
      if (backupAction === 'import') onSessionExpired('Los datos fueron restaurados. Inicia sesión nuevamente con la cuenta restaurada.');
    } catch (cause) {
      notify(errorMessage(cause), 'error');
    } finally {
      setBackupBusy(false);
      setPassphrase('');
      setPassphraseConfirmation('');
    }
  }

  if (loading) return <section className="panel"><Loading label="Cargando configuración…" /></section>;

  return (
    <div className="settings-stack">
      <section className="panel">
        <div className="panel-head"><div><span className="eyebrow">CONSULTORIO</span><h3>Datos generales</h3><p>Preferencias visibles y datos de contacto.</p></div><button className="icon-btn" type="button" onClick={() => { onDarkChange(!dark); if (settings) setSettings({ ...settings, theme: dark ? 'light' : 'dark' }); }} aria-label="Cambiar tema">{dark ? <Sun size={18} /> : <Moon size={18} />}</button></div>
        {settings && <form className="modal-form" onSubmit={saveSettings}>
          <div className="form-grid">
            <label>Nombre del consultorio<input value={settings.clinicName} onChange={event => setSettings({ ...settings, clinicName: event.target.value })} required disabled={!isAdmin} /></label>
            <label>Nombre del profesional<input value={settings.professionalName} onChange={event => setSettings({ ...settings, professionalName: event.target.value })} disabled={!isAdmin} /></label>
            <label>Cédula / licencia<input value={settings.licenseNumber} onChange={event => setSettings({ ...settings, licenseNumber: event.target.value })} disabled={!isAdmin} /></label>
            <label>Teléfono<input value={settings.phone} onChange={event => setSettings({ ...settings, phone: event.target.value })} disabled={!isAdmin} /></label>
            <label className="full-field">Dirección<input value={settings.address} onChange={event => setSettings({ ...settings, address: event.target.value })} disabled={!isAdmin} /></label>
            <label className="full-field">Horarios de atención<input value={settings.openingHours} onChange={event => setSettings({ ...settings, openingHours: event.target.value })} disabled={!isAdmin} /></label>
            <label>Tema<select value={settings.theme} onChange={event => setSettings({ ...settings, theme: event.target.value as 'light' | 'dark' })} disabled={!isAdmin}><option value="light">Claro</option><option value="dark">Oscuro</option></select></label>
          </div>
          {isAdmin && <div className="modal-actions"><button className="primary" disabled={savingSettings}><Save size={16} />{savingSettings ? 'Guardando…' : 'Guardar configuración'}</button></div>}
          {!isAdmin && <p className="muted">Solo un administrador puede modificar los datos generales.</p>}
        </form>}
      </section>

      <section className="panel">
        <div className="section-title"><div><span className="eyebrow">ACCESO</span><h3>Cambiar contraseña</h3><p>La contraseña actual es obligatoria.</p></div><ShieldCheck size={22} /></div>
        <form className="modal-form password-form" onSubmit={changePassword}>
          <div className="form-grid">
            <label>Contraseña actual<input type="password" autoComplete="current-password" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} required /></label>
            <label>Nueva contraseña<input type="password" autoComplete="new-password" value={newPassword} onChange={event => setNewPassword(event.target.value)} required /></label>
            <label>Confirmar nueva contraseña<input type="password" autoComplete="new-password" value={passwordConfirmation} onChange={event => setPasswordConfirmation(event.target.value)} required /></label>
          </div>
          <div className="modal-actions"><button className="primary" disabled={changingPassword}><KeyRound size={16} />{changingPassword ? 'Actualizando…' : 'Actualizar contraseña'}</button></div>
        </form>
      </section>

      {isAdmin && <>
        <section className="panel">
          <div className="panel-head"><div><span className="eyebrow">EQUIPO</span><h3>Usuarios y permisos</h3><p>Administrador, psicólogo/a y asistente con accesos distintos.</p></div><button className="primary" type="button" onClick={() => setUserFormOpen(true)}><Users size={17} /> Nuevo usuario</button></div>
          <div className="table user-table"><div className="tr th"><span>Usuario</span><span>Rol</span><span>Estado</span><span>Acciones</span></div>{users.map(account => <div className="tr user-row" key={account.id}><div><b>{account.displayName}</b><small>@{account.username}</small></div><span>{roleLabel(account.role)}</span><span className={account.active ? 'status active' : 'status inactive'}>{account.active ? 'Activo' : 'Inactivo'}</span><div className="row-actions"><button className="link-button" type="button" onClick={() => void rotateRecoveryCode(account.id)}>Nuevo código</button><button className="link-button" type="button" disabled={account.id === user.id} onClick={() => void toggleUser(account)}>{account.active ? 'Desactivar' : 'Activar'}</button></div></div>)}</div>
        </section>

        <section className="panel backup-panel">
          <div className="section-title"><div><span className="eyebrow">PROTECCIÓN DE DATOS</span><h3>Respaldo cifrado</h3><p>AES-256-GCM · frase introduida por ti · copia previa antes de restaurar.</p></div><Database size={23} /></div>
          <div className="backup-actions"><button className="secondary" type="button" onClick={() => { setBackupAction('export'); setBackupMessage(''); }}><Download size={17} /> Exportar respaldo</button><button className="secondary" type="button" onClick={() => { setBackupAction('import'); setBackupMessage(''); }}><Upload size={17} /> Restaurar respaldo</button></div>
          <p className="muted">El archivo incluye datos clínicos y hashes de cuentas, cifrados con la frase. Guárdala en un lugar seguro; AlmaDesk no la recupera ni la almacena.</p>
          {backupMessage && <p className="success-message">{backupMessage}</p>}
        </section>

        <section className="panel">
          <div className="section-title"><div><span className="eyebrow">TRAZABILIDAD</span><h3>Auditoría</h3><p>Operaciones sensibles de los últimos registros.</p></div><History size={22} /></div>
          {auditEntries.length === 0 ? <p className="muted">Todavía no hay eventos de auditoría.</p> : <div className="audit-list">{auditEntries.map(entry => <div className="audit-row" key={entry.id}><div><b>{entry.event}</b><small>{entry.actorId ? `Actor: ${entry.actorId}` : 'Evento del sistema'}{entry.entityType ? ` · ${entry.entityType}` : ''}</small></div><time>{formatDateTime(entry.createdAt)}</time></div>)}</div>}
        </section>
      </>}

      {userFormOpen && <Modal title="Nuevo usuario" onClose={() => setUserFormOpen(false)}><form className="modal-form" onSubmit={createUser}><div className="form-grid"><label>Usuario<input value={userDraft.username} onChange={event => setUserDraft({ ...userDraft, username: event.target.value })} required /></label><label>Nombre para mostrar<input value={userDraft.displayName} onChange={event => setUserDraft({ ...userDraft, displayName: event.target.value })} required /></label><label>Rol<select value={userDraft.role} onChange={event => setUserDraft({ ...userDraft, role: event.target.value as Role })}><option value="psychologist">Psicólogo/a</option><option value="assistant">Asistente</option><option value="admin">Administrador</option></select></label><label>Contraseña<input type="password" value={userDraft.password} onChange={event => setUserDraft({ ...userDraft, password: event.target.value })} required /></label><label>Confirmar contraseña<input type="password" value={userDraft.confirmation} onChange={event => setUserDraft({ ...userDraft, confirmation: event.target.value })} required /></label></div><p className="muted">El código de recuperación se mostrará una sola vez después de crear la cuenta.</p><div className="modal-actions"><button type="button" className="secondary" onClick={() => setUserFormOpen(false)}>Cancelar</button><button className="primary" disabled={creatingUser}>{creatingUser ? 'Creando…' : 'Crear usuario'}</button></div></form></Modal>}

      {backupAction && <Modal title={backupAction === 'export' ? 'Exportar respaldo cifrado' : 'Restaurar respaldo'} onClose={() => setBackupAction(null)}><form className="modal-form" onSubmit={runBackup}><div className="backup-warning"><ShieldCheck size={21} /><p>{backupAction === 'export' ? 'Escribe una frase larga y única. Necesitarás exactamente la misma frase para restaurar.' : 'La restauración reemplazará los datos actuales. Se creará una copia previa y se validará la integridad antes de hacerlo.'}</p></div><label>Frase de cifrado<input type="password" autoComplete="new-password" value={passphrase} onChange={event => setPassphrase(event.target.value)} minLength={12} required /></label>{backupAction === 'export' && <label>Confirmar frase<input type="password" autoComplete="new-password" value={passphraseConfirmation} onChange={event => setPassphraseConfirmation(event.target.value)} minLength={12} required /></label>}<div className="modal-actions"><button type="button" className="secondary" onClick={() => setBackupAction(null)}>Cancelar</button><button className="primary" disabled={backupBusy}>{backupBusy ? 'Procesando…' : backupAction === 'export' ? 'Crear respaldo' : 'Validar y restaurar'}</button></div></form></Modal>}
    </div>
  );
}

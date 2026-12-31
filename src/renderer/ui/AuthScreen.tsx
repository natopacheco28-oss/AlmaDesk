import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, KeyRound, LockKeyhole, UserRound } from 'lucide-react';

import type { UserAccount } from '../../shared/types.js';
import logoUrl from '../../../assets/almadesk-logo.svg';
import { errorMessage } from './utils';

export type AuthMode = 'login' | 'setup' | 'recovery';

export function AuthScreen({
  mode,
  onModeChange,
  onAuthenticated,
  onRecoveryDone
}: {
  mode: AuthMode;
  onModeChange: (mode: AuthMode) => void;
  onAuthenticated: (user: UserAccount, recoveryCode?: string) => void;
  onRecoveryDone: (message: string) => void;
}) {
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setError('');
    setPassword('');
    setConfirmation('');
    setNewPassword('');
  }, [mode]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');

    const secret = mode === 'recovery' ? newPassword : password;
    if (mode !== 'login' && secret !== confirmation) {
      setError('Las contraseñas no coinciden.');
      return;
    }

    setBusy(true);
    try {
      if (mode === 'setup') {
        const result = await window.alma.setup({ username, displayName, password });
        if (!result.ok || !result.user) throw new Error(result.error ?? 'No fue posible configurar la cuenta.');
        onAuthenticated(result.user, result.recoveryCode);
      } else if (mode === 'login') {
        const result = await window.alma.login({ username, password });
        if (!result.ok || !result.user) throw new Error(result.error ?? 'Usuario o contraseña incorrectos.');
        onAuthenticated(result.user);
        setPassword('');
      } else {
        const result = await window.alma.recovery({ username, recoveryCode, newPassword });
        if (!result.ok) throw new Error(result.error ?? 'No fue posible recuperar el acceso.');
        onRecoveryDone('Acceso recuperado. Inicia sesión con tu nueva contraseña.');
        onModeChange('login');
      }
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-shell">
      <section className="login-card">
        <img src={logoUrl} className="login-logo" alt="AlmaDesk" />
        <p className="eyebrow">ESPACIO PROFESIONAL</p>
        <h1>{mode === 'setup' ? 'Configura tu espacio' : mode === 'recovery' ? 'Recupera tu acceso' : 'Bienvenido a AlmaDesk'}</h1>
        <p className="muted">
          {mode === 'setup'
            ? 'Crea la primera cuenta administrativa. No existirán accesos predeterminados.'
            : mode === 'recovery'
              ? 'Usa el código de recuperación individual que guardaste anteriormente.'
              : 'Tu consultorio, organizado con calma.'}
        </p>

        <form onSubmit={submit} className="login-form">
          {mode === 'setup' && (
            <label>
              Nombre para mostrar
              <div className="input-with-icon">
                <UserRound size={17} />
                <input
                  autoComplete="name"
                  value={displayName}
                  onChange={event => setDisplayName(event.target.value)}
                  placeholder="Nombre del profesional"
                  required
                />
              </div>
            </label>
          )}

          <label>
            Usuario
            <div className="input-with-icon">
              <UserRound size={17} />
              <input
                autoComplete="username"
                value={username}
                onChange={event => setUsername(event.target.value)}
                placeholder="Escribe tu usuario"
                required
              />
            </div>
          </label>

          {mode === 'recovery' && (
            <label>
              Código de recuperación
              <div className="input-with-icon">
                <KeyRound size={17} />
                <input
                  value={recoveryCode}
                  onChange={event => setRecoveryCode(event.target.value)}
                  placeholder="ALMA-…"
                  autoComplete="off"
                  required
                />
              </div>
            </label>
          )}

          <label>
            {mode === 'recovery' ? 'Nueva contraseña' : 'Contraseña'}
            <div className="input-with-icon">
              <LockKeyhole size={17} />
              <input
                type="password"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={mode === 'recovery' ? newPassword : password}
                onChange={event => mode === 'recovery' ? setNewPassword(event.target.value) : setPassword(event.target.value)}
                placeholder="Mínimo 12 caracteres, una letra y un número"
                required
              />
            </div>
          </label>

          {mode !== 'login' && (
            <label>
              Confirmar contraseña
              <input
                type="password"
                autoComplete="new-password"
                value={confirmation}
                onChange={event => setConfirmation(event.target.value)}
                required
              />
            </label>
          )}

          {error && <p className="error" role="alert">{error}</p>}

          <button className="primary" disabled={busy}>
            {busy ? 'Procesando…' : mode === 'setup' ? 'Crear cuenta administrativa' : mode === 'recovery' ? 'Restablecer contraseña' : 'Iniciar sesión'}
          </button>
        </form>

        <div className="auth-links">
          {mode === 'login' && (
            <button type="button" className="link-button" onClick={() => onModeChange('recovery')}>
              ¿No puedes acceder? Recupera tu cuenta
            </button>
          )}
          {mode !== 'login' && mode !== 'setup' && (
            <button type="button" className="link-button" onClick={() => onModeChange('login')}>
              <ArrowLeft size={14} /> Volver a iniciar sesión
            </button>
          )}
        </div>
        <small>Acceso protegido · Los datos se almacenan localmente en este equipo</small>
      </section>
    </main>
  );
}

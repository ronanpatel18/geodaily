import { useState } from 'react';
import { account } from '../../lib/account';
import { useAccount } from '../../context/AccountContext';
import AppHeader from '../common/AppHeader';

const labels = { login: 'Log in', register: 'Create account', recover: 'Reset password' };

export default function AccountScreen({ onNavigate }) {
  const { user, changeUser } = useAccount();
  const [mode, setMode] = useState('login');
  const [issued, setIssued] = useState(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  function switchMode(next) {
    setMessage('');
    setMode(next);
  }
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setMessage('');
    try {
      const data = await account(user ? 'logout' : mode, values);
      if (user) changeUser(null);
      else if (mode === 'register') setIssued(data);
      else if (mode === 'login') changeUser(data.user);
      else {
        changeUser(null);
        setMode('login');
        setMessage('Password reset. Sign in with your new password.');
      }
    } catch (e) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="screen">
      {!issued && <AppHeader onNavigate={busy ? () => {} : onNavigate} />}
      <main className="container account-panel card">
        {issued ? (
          <>
            <h1>Save your recovery code</h1>
            <p>
              This code appears only once. Store it with your username in a safe place. You can use
              it once to reset your password.
            </p>
            <code className="recovery-code">{issued.recoveryCode}</code>
            <button className="btn btn--primary" onClick={() => changeUser(issued.user)}>
              I’ve saved my code
            </button>
          </>
        ) : (
          <>
            <h1>{user ? user.username : labels[mode]}</h1>
            <form key={mode} onSubmit={submit}>
              {!user && (
                <>
                  <label>
                    Username
                    <input
                      name="username"
                      required
                      autoComplete="username"
                      pattern="[A-Za-z0-9_]{3,24}"
                      maxLength="24"
                    />
                  </label>
                  {mode === 'register' && <small>3–24 letters, numbers, or underscores.</small>}
                  {mode === 'recover' && (
                    <label>
                      Recovery code
                      <input name="recoveryCode" autoComplete="off" required maxLength="64" />
                    </label>
                  )}
                  <label>
                    {mode === 'recover' ? 'New password' : 'Password'}
                    <input
                      name="password"
                      type="password"
                      required
                      minLength={mode === 'login' ? 1 : 15}
                      maxLength="128"
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    />
                  </label>
                  {mode !== 'login' && <small>Use at least 15 characters.</small>}
                  {mode === 'register' && (
                    <p>
                      You’ll see your one-time recovery code only once, after registration. Save it
                      to recover your account if you forget your password.
                    </p>
                  )}
                  {mode === 'recover' && (
                    <p>
                      Resetting your password uses up the recovery code and signs out all devices.
                    </p>
                  )}
                </>
              )}
              <button className="btn btn--primary" disabled={busy}>
                {busy ? 'Please wait…' : user ? 'Log out' : labels[mode]}
              </button>
            </form>
            {message && <p role="status">{message}</p>}
            {!user &&
              Object.keys(labels)
                .filter((key) => key !== mode)
                .map((key) => (
                  <button
                    key={key}
                    disabled={busy}
                    className="link-btn"
                    onClick={() => switchMode(key)}
                  >
                    {labels[key]}
                  </button>
                ))}
            {user && (
              <button className="link-btn" onClick={() => onNavigate('history')}>
                Daily history
              </button>
            )}
          </>
        )}
      </main>
    </div>
  );
}

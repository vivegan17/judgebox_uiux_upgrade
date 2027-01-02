import { FormEvent, useState } from 'react';
import { Shield, User as UserIcon, LogIn, UserPlus, KeyRound } from 'lucide-react';
import { api, setToken } from '../api';
import { User } from '../types';
import { Button3D } from './Button3D';

interface AuthViewProps {
  onAuthenticated: (user: User) => void;
}

export function AuthView({ onAuthenticated }: AuthViewProps) {
  const [roleTab, setRoleTab] = useState<'user' | 'admin'>('user');
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);

  const resetMessages = () => {
    setError('');
    setSuccess('');
  };

  const handleTab = (tab: 'user' | 'admin') => {
    setRoleTab(tab);
    setMode('login');
    resetMessages();
    setUsername('');
    setPassword('');
    setCurrentPassword('');
    setConfirmPassword('');
  };

  const switchMode = (next: 'login' | 'register' | 'reset') => {
    setMode(next);
    resetMessages();
    setPassword('');
    setCurrentPassword('');
    setConfirmPassword('');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();

    if (mode === 'reset') {
      const minLen = roleTab === 'admin' ? 6 : 8;
      if (password.length < minLen) {
        setError(`New password must be at least ${minLen} characters.`);
        return;
      }
      if (password !== confirmPassword) {
        setError('New passwords do not match.');
        return;
      }
      setBusy(true);
      try {
        const res = await api<{ ok: boolean; message: string }>('/api/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({
            username: username.trim(),
            current_password: currentPassword,
            new_password: password,
            expected_role: roleTab,
          }),
        });
        setSuccess(res.message || 'Password updated. Sign in with your new password.');
        setMode('login');
        setPassword('');
        setCurrentPassword('');
        setConfirmPassword('');
      } catch (err: any) {
        setError(err.message || 'Password reset failed.');
      } finally {
        setBusy(false);
      }
      return;
    }

    setBusy(true);
    try {
      const endpoint = roleTab === 'user' && mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const payload = roleTab === 'user' && mode === 'register'
        ? { username: username.trim(), password }
        : { username: username.trim(), password, expected_role: roleTab };

      const res = await api<{ access_token: string; user: User }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setToken(res.access_token);
      onAuthenticated(res.user);
    } catch (err: any) {
      setError(err.message || 'Sign in failed.');
    } finally {
      setBusy(false);
    }
  };

  const passwordPlaceholder =
    mode === 'login'
      ? 'Enter password'
      : mode === 'reset'
        ? roleTab === 'admin'
          ? 'Min 6 characters'
          : 'Min 8 characters'
        : 'Min 8 characters';

  return (
    <div className="auth-stage">
      <div className="panel surface-card auth-card">
        <div className="auth-brand">
          <span className="logo" aria-label="JudgeBox">
            <svg className="waveform-logo" viewBox="0 0 42 20" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M2 10C6 10 7 4 11 4C15 4 16 16 21 16C26 16 27 4 31 4C35 4 36 10 40 10" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
            <span>Judge</span>Box
          </span>
        </div>

        <div className="role-tabs" role="tablist" aria-label="Account role">
          <Button3D
            variant="tab"
            active={roleTab === 'user'}
            role="tab"
            aria-selected={roleTab === 'user'}
            onClick={() => handleTab('user')}
          >
            <UserIcon size={14} />
            <span>User</span>
          </Button3D>
          <Button3D
            variant="tab"
            active={roleTab === 'admin'}
            role="tab"
            aria-selected={roleTab === 'admin'}
            onClick={() => handleTab('admin')}
          >
            <Shield size={14} />
            <span>Admin</span>
          </Button3D>
        </div>

        <form onSubmit={handleSubmit} className="auth-form">
          <label>
            Username
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={roleTab === 'admin' ? 'Username' : 'student'}
              autoComplete="username"
              required
            />
          </label>

          {mode === 'reset' && (
            <label>
              Current password
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter current password"
                autoComplete="current-password"
                required
              />
            </label>
          )}

          <label>
            {mode === 'reset' ? 'New password' : 'Password'}
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={passwordPlaceholder}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              required
            />
          </label>

          {mode === 'reset' && (
            <label>
              Confirm new password
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter new password"
                autoComplete="new-password"
                required
              />
            </label>
          )}

          {error && <div className="error auth-error">{error}</div>}
          {success && <div className="auth-success">{success}</div>}

          <Button3D type="submit" variant="primary" className="auth-submit" disabled={busy}>
            {mode === 'reset' ? (
              <KeyRound size={14} />
            ) : roleTab === 'user' && mode === 'register' ? (
              <UserPlus size={14} />
            ) : (
              <LogIn size={14} />
            )}
            <span>
              {busy
                ? mode === 'reset'
                  ? 'Updating…'
                  : 'Signing in…'
                : mode === 'reset'
                  ? 'Reset password'
                  : roleTab === 'admin'
                    ? 'Admin sign in'
                    : mode === 'register'
                      ? 'Create account'
                      : 'Sign in'}
            </span>
          </Button3D>
        </form>

        <div className="auth-links">
          {mode === 'login' && (
            <div className="auth-switch">
              <Button3D
                variant="link"
                className="text-link-btn"
                onClick={() => switchMode('reset')}
              >
                Reset password
              </Button3D>
            </div>
          )}

          {mode === 'reset' && (
            <div className="auth-switch">
              <Button3D
                variant="link"
                className="text-link-btn"
                onClick={() => switchMode('login')}
              >
                Back to sign in
              </Button3D>
            </div>
          )}

          {roleTab === 'user' && mode !== 'reset' && (
            <div className="auth-switch">
              <span>{mode === 'login' ? 'No account?' : 'Have an account?'}</span>
              <Button3D
                variant="link"
                className="text-link-btn"
                onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}
              >
                {mode === 'login' ? 'Sign up' : 'Sign in'}
              </Button3D>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

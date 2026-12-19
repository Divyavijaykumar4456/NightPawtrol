import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { setMockSession, signInReal } from '../auth';
import Puppy from '../components/Puppy';
import { usesDemoSignIn } from '../mode';

export default function LoginPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = params.get('next');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mock = usesDemoSignIn();

  const demoLogin = (role: 'patrol' | 'coordinator') => {
    const name = role === 'coordinator' ? 'coordinator' : 'patrol-1';
    setMockSession(name, role);
    navigate(next || (role === 'coordinator' ? '/coordinator' : '/patrol'));
  };

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const session = await signInReal(username.trim(), password);
      navigate(next || (session.role === 'coordinator' ? '/coordinator' : '/patrol'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed. Check your username and password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-page">
      <section className="card snow-cap narrow">
        <Puppy scarf className="login-puppy" />
        <h1>Welcome to the patrol</h1>
        <p className="hint">Sign in is only for volunteers and the coordinator. You can report an animal without an account.</p>

        {mock ? (
          <>
            <div className="info-note">
              Local simulated demo mode. No AWS account is connected. Pick a demo role below.
            </div>
            <div className="actions column">
              <button type="button" className="btn primary big" onClick={() => demoLogin('patrol')}>
                Continue as Patrol Team 1 (local demo)
              </button>
              <button type="button" className="btn secondary big" onClick={() => demoLogin('coordinator')}>
                Continue as Coordinator (local demo)
              </button>
            </div>
          </>
        ) : (
          <form className="form" onSubmit={onSubmit}>
            <label htmlFor="login-user">Username</label>
            <input
              id="login-user"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              required
            />
            <label htmlFor="login-pass">Password</label>
            <input
              id="login-pass"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
            {error && <div className="alert" role="alert">{error}</div>}
            <button type="submit" className="btn primary big" disabled={busy}>
              {busy ? 'Signing in...' : 'Sign in'}
            </button>
            <p className="hint">
              Accounts are created by the coordinator with the script in the repository. Patrol usernames
              match patrol IDs, for example patrol-1.
            </p>
          </form>
        )}
      </section>
    </div>
  );
}

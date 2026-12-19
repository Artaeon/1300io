import { useState } from 'react';
import { useAuth, LoginError } from '../context/AuthContext';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff } from 'lucide-react';
import { Header } from './Shell';
import LegalFooter from './LegalFooter';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const { login, token } = useAuth();
  const navigate = useNavigate();
  const from = useLocation().state?.from;
  const target = /^\/(?:properties|inspection|berichte|admin)(?:\/|$)/.test(from) ? from : '/';
  if (token) return <Navigate to={target} replace />;
  async function submit(event) {
    event.preventDefault();
    if (loading) return;
    setError(null);
    setLoading(true);
    try {
      await login(email.trim(), password);
      navigate(target, { replace: true });
    } catch (err) {
      setError(err instanceof LoginError ? err : new Error('Anmeldung fehlgeschlagen.'));
    } finally {
      setLoading(false);
    }
  }
  return (
    <div className="frame login">
      <Header publicPage />
      <div className="page login-grid">
        <section>
          <h1 className="display">
            Haus für Haus.
            <br />
            <em>Gut geprüft.</em>
          </h1>
          <p className="lead">Begehungen dokumentieren, Mängel verfolgen und Prüfberichte erstellen.</p>
          <img src="/haus.webp" width="1100" height="733" className="model" alt="" />
        </section>
        <form className="signin formfields" onSubmit={submit} noValidate>
          <h2>Anmelden</h2>
          {error && (
            <p role="alert" className={error.kind === 'rate-limit' ? 'orange' : 'warn'}>
              {error.message}
            </p>
          )}
          <label htmlFor="login-email">E-Mail</label>
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            placeholder="name@example.org"
            required
            disabled={loading}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <label htmlFor="login-password">Passwort</label>
          <div className="password-field">
            <input
              id="login-password"
              type={visible ? 'text' : 'password'}
              autoComplete="current-password"
              required
              disabled={loading}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button
              type="button"
              className="round"
              aria-label={visible ? 'Passwort ausblenden' : 'Passwort anzeigen'}
              onClick={() => setVisible(!visible)}
            >
              {visible ? <EyeOff /> : <Eye />}
            </button>
          </div>
          <button className="action" disabled={loading}>
            {loading ? 'Anmeldung läuft…' : 'Einloggen'}
            <ArrowRight size={19} />
          </button>
          <div className="form-links">
            <Link to="/forgot-password">Passwort vergessen?</Link>
            <Link to="/request-verification">E-Mail bestätigen</Link>
          </div>
          <p className="notice">
            Dieser Browser speichert Ihre Sitzung, die Darstellung und noch nicht übertragene Prüfdaten.{' '}
            <Link to="/datenschutz">Datenschutz</Link>
          </p>
        </form>
      </div>
      <LegalFooter />
    </div>
  );
}

import { useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  LogOut,
  Menu,
  Moon,
  Plus,
  Sun,
  X,
  Download,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../hooks/useToast';
import { useTheme } from '../context/ThemeContext';
import Logo from './Logo';
import LegalFooter from './LegalFooter';

export function Header({ publicPage = false }) {
  const { user, logout } = useAuth();
  const { dark, toggleTheme } = useTheme();
  const [menu, setMenu] = useState(false);
  const items = !publicPage && user && (
    <>
      <NavLink to="/" end>
        Objekte
      </NavLink>
      <NavLink to="/berichte">Berichte</NavLink>
      {user.role === 'ADMIN' && <NavLink to="/admin/users">Verwaltung</NavLink>}
    </>
  );
  return (
    <header className="topline">
      <div className="page bar">
        <Link to={publicPage ? '/login' : '/'} className="wordmark">
          <Logo size={32} />
        </Link>
        <nav aria-label="Hauptmenü" className="nav-wide">
          {items}
        </nav>
        <div className="tools">
          <button
            type="button"
            className="round"
            onClick={toggleTheme}
            title={dark ? 'Hellmodus' : 'Dunkelmodus'}
            aria-label={dark ? 'Hellmodus' : 'Dunkelmodus'}
          >
            {dark ? <Sun /> : <Moon />}
          </button>
          {items && (
            <>
              <button
                type="button"
                className="round"
                title="Abmelden"
                aria-label="Abmelden"
                onClick={() => logout()}
              >
                <LogOut />
              </button>
              <button
                type="button"
                className="round burger"
                aria-expanded={menu}
                aria-controls="mobile-nav"
                aria-label="Menü"
                onClick={() => setMenu(!menu)}
              >
                {menu ? <X /> : <Menu />}
              </button>
            </>
          )}
        </div>
      </div>
      {items && (
        <nav aria-label="Mobiles Hauptmenü" id="mobile-nav" className="page" hidden={!menu}>
          {items}
        </nav>
      )}
    </header>
  );
}

export default function Shell({ children, back, title = 'Alle Objekte' }) {
  return (
    <div className="frame">
      <Header />
      <div className="page body-page">
        {back && (
          <Link className="back" to={back}>
            <ArrowLeft size={17} />
            {title}
          </Link>
        )}
        {children}
      </div>
      <LegalFooter />
    </div>
  );
}

export function AddButton() {
  return (
    <Link className="action" to="/properties/new">
      <Plus size={19} strokeWidth={2.2} />
      Neues Objekt
    </Link>
  );
}

export function Pager({ page, totalPages, onChange }) {
  if (!(totalPages > 1)) return null;
  return (
    <nav className="pager" aria-label="Seite">
      <button
        className="round"
        aria-label="Vorige Seite"
        onClick={() => onChange(page - 1)}
        disabled={page <= 1}
      >
        <ChevronLeft />
      </button>
      <span>
        Seite {page} von {totalPages}
      </span>
      <button
        className="round"
        aria-label="Nächste Seite"
        onClick={() => onChange(page + 1)}
        disabled={page >= totalPages}
      >
        <ChevronRight />
      </button>
    </nav>
  );
}

export function LoadState({ error, retry }) {
  return (
    <div className="empty" role="status">
      {error ? (
        <>
          <p>{error}</p>
          <button className="action secondary" onClick={retry}>
            Erneut versuchen
          </button>
        </>
      ) : (
        'Wird geladen …'
      )}
    </div>
  );
}

export function ExportButton({ id, format = 'pdf' }) {
  const [busy, setBusy] = useState(false);
  const { authFetch } = useAuth();
  const { toast } = useToast();
  async function download() {
    setBusy(true);
    try {
      const res = await authFetch('/api/inspections/' + id + '/' + (format === 'csv' ? 'export/csv' : 'pdf'));
      if (!res.ok) throw new Error();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(await res.blob());
      a.download = 'Pruefbericht-' + id + '.' + format;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch {
      toast.error('Datei konnte nicht geladen werden. Bitte erneut versuchen.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <button disabled={busy} className="mini" onClick={download}>
      <Download size={15} />
      {busy ? '…' : format.toUpperCase()}
    </button>
  );
}

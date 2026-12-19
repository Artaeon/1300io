import { useAuth } from '../../context/AuthContext';
import { NavLink } from 'react-router-dom';
import { Users, ListChecks, Building2, ScrollText } from 'lucide-react';
import Shell from '../Shell';

const tabs = [
  { path: '/admin/users', label: 'Benutzer', icon: Users },
  { path: '/admin/checklist', label: 'Checkliste', icon: ListChecks },
  { path: '/admin/organizations', label: 'Organisationen', icon: Building2 },
  { path: '/admin/audit-logs', label: 'Prüfprotokoll', icon: ScrollText },
];

export default function AdminLayout({ children }) {
  const { user } = useAuth();
  const visible = tabs.filter((tab) => !user.organizationId || !tab.path.endsWith('audit-logs'));
  return (
    <Shell>
      <div className="page-title">
        <h1>Verwaltung</h1>
      </div>
      <nav className="admin-tabs" aria-label="Verwaltung">
        {visible.map((tab) => (
          <NavLink key={tab.path} to={tab.path}>
            <tab.icon size={17} />
            {tab.label}
          </NavLink>
        ))}
      </nav>
      <div className="admin-wrap">{children}</div>
    </Shell>
  );
}

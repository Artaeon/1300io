import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownUp, ArrowRight, Building2, ChevronRight, Search, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatDay, useResource } from '../hooks/useResource';
import Shell, { AddButton, LoadState, Pager } from './Shell';

const filters = [
  ['', 'Alle'],
  ['draft', 'In Arbeit'],
  ['defects', 'Mit Mängeln'],
  ['due', 'Ungeprüft'],
  ['expired', 'Überfällig'],
  ['valid', 'Geprüft'],
];

function PropertyRow({ item, canInspect }) {
  const done = item.lastInspection?.ended_at;
  const anniversary = new Date();
  anniversary.setUTCFullYear(anniversary.getUTCFullYear() - 1);
  const late = done && new Date(done) <= anniversary;
  const status = item.draftId
    ? ['blue', 'In Arbeit']
    : !done
      ? ['grey', 'Ungeprüft']
      : late
        ? ['orange', 'Überfällig']
        : ['green', 'Geprüft'];
  const hasIssues = item.openDefectCount > 0;
  const address = item.address.split(',');
  return (
    <li className="building-row">
      <Link className="building-name" to={'/properties/' + item.id}>
        <span className="house-icon">
          <Building2 strokeWidth={1.7} />
        </span>
        <span>
          <strong>{address[0]}</strong>
          <small>
            {[
              address.slice(1).join(',').trim(),
              item.units_count + ' ' + (item.units_count === 1 ? 'Einheit' : 'Einheiten'),
            ]
              .filter(Boolean)
              .join(' · ')}
          </small>
        </span>
      </Link>
      <div className="last-inspected">{done ? formatDay(done) : '–'}</div>
      <Link className={'issues ' + (hasIssues ? 'flagged' : '')} to={'/properties/' + item.id}>
        {hasIssues ? item.openDefectCount + ' offen' : 'Keine'}
      </Link>
      <span className={'status ' + status[0]}>{status[1]}</span>
      <div className="row-end">
        {canInspect && (
          <Link
            className="mini start-link"
            aria-label={(item.draftId ? 'Prüfung fortsetzen' : 'Neue Prüfung starten') + ' · ' + item.address}
            to={'/inspection/new/' + item.id}
          >
            {item.draftId ? 'Fortsetzen' : 'Prüfen'}
            <ArrowRight size={16} />
          </Link>
        )}
        <Link aria-label={'Details zu ' + item.address} className="round" to={'/properties/' + item.id}>
          <ChevronRight />
        </Link>
      </div>
    </li>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const canEdit = ['ADMIN', 'MANAGER'].includes(user.role);
  const [input, setInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [order, setOrder] = useState('createdAt:desc');
  const [page, setPage] = useState(1);
  const [sort, dir] = order.split(':');
  useEffect(() => {
    const timer = setTimeout(() => {
      if (input.trim() !== search) {
        setSearch(input.trim());
        setPage(1);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [input, search]);
  const resource = useResource(
    '/api/properties?' + new URLSearchParams({ search, status, sort, dir, page, limit: 12 }),
  );
  const { data } = resource;
  const empty = data?.unfilteredTotal === 0 && !search;
  const reset = () => {
    setStatus('');
    setSearch('');
    setInput('');
    setPage(1);
  };
  function submit(e) {
    e.preventDefault();
    setSearch(input.trim());
    setPage(1);
    document.querySelector('#bestand')?.scrollIntoView({ block: 'start' });
  }
  return (
    <Shell>
      <section className="hero">
        <div>
          <h1 className="display">
            Ihre Objekte
            <br />
            <em>im Blick.</em>
          </h1>
          <form className="searchbox" role="search" onSubmit={submit}>
            <Search size={22} strokeWidth={1.8} />
            <input
              type="text"
              aria-label="Adresse oder Verwaltung"
              placeholder="Adresse oder Verwaltung"
              value={input}
              onChange={(e) => setInput(e.target.value)}
            />
            {input && (
              <button
                className="round"
                type="button"
                aria-label="Suche löschen"
                onClick={() => {
                  setInput('');
                  setSearch('');
                  setPage(1);
                }}
              >
                <X />
              </button>
            )}
            <button type="submit" className="action black">
              Suchen
            </button>
          </form>
        </div>
        <img src="/haus.webp" className="model" width="1100" height="733" alt="" fetchPriority="high" />
      </section>
      <section id="bestand" aria-label="Objektliste">
        <div className="section-title">
          <h2>Objekte {data && <span className="total">{data.total}</span>}</h2>
          {canEdit && <AddButton />}
        </div>
        {!empty && (
          <div className="filter-line">
            <div className="filters" role="group" aria-label="Objekte filtern">
              {filters.map(([key, label]) => (
                <button
                  type="button"
                  key={key}
                  aria-pressed={status === key}
                  onClick={() => {
                    setPage(1);
                    setStatus(key);
                  }}
                >
                  {label}
                  {key && data?.counts?.[key] > 0 && <span>{data.counts[key]}</span>}
                </button>
              ))}
            </div>
            <label className="filters-mobile">
              <span>Filter</span>
              <select
                aria-label="Objekte filtern"
                value={status}
                onChange={(e) => {
                  setPage(1);
                  setStatus(e.target.value);
                }}
              >
                {filters.map(([key, label]) => (
                  <option key={key} value={key}>
                    {key ? label : 'Alle Objekte'}{' '}
                    {key && data?.counts?.[key] > 0 ? '(' + data.counts[key] + ')' : ''}
                  </option>
                ))}
              </select>
            </label>
            <label className="sort">
              <ArrowDownUp size={16} />
              <select
                aria-label="Sortieren"
                value={order}
                onChange={(e) => {
                  setOrder(e.target.value);
                  setPage(1);
                }}
              >
                <option value="createdAt:desc">Neueste zuerst</option>
                <option value="createdAt:asc">Älteste zuerst</option>
                <option value="address:asc">Adresse A–Z</option>
                <option value="address:desc">Adresse Z–A</option>
                <option value="owner_name:asc">Verwaltung A–Z</option>
                <option value="units_count:desc">Meiste Einheiten</option>
              </select>
            </label>
          </div>
        )}
        {!data ? (
          <LoadState {...resource} />
        ) : !data.data.length ? (
          <div className="empty" role="status">
            <h3>{empty ? 'Noch keine Objekte' : 'Keine Treffer'}</h3>
            {empty ? (
              <p>
                {canEdit
                  ? 'Legen Sie das erste Gebäude an und passen Sie die Prüfpunkte an.'
                  : 'Ihre Verwaltung kann Objekte hinzufügen.'}
              </p>
            ) : (
              <button className="textlink" onClick={reset}>
                Alle Objekte anzeigen
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="building-row table-head" aria-hidden="true">
              <span>Adresse</span>
              <span>Letzte Prüfung</span>
              <span>Mängel</span>
              <span>Prüfstatus</span>
              <span />
            </div>
            <ul>
              {data.data.map((item) => (
                <PropertyRow key={item.id} item={item} canInspect={user.role !== 'READONLY'} />
              ))}
            </ul>
            <Pager
              page={page}
              totalPages={data.totalPages}
              onChange={(p) => {
                setPage(p);
                document.getElementById('bestand').scrollIntoView();
              }}
            />
            <p className="notice">
              Der Prüfstatus verwendet ein Jahresintervall als Orientierung. Offene Mängel werden separat
              ausgewiesen.
            </p>
          </>
        )}
      </section>
    </Shell>
  );
}

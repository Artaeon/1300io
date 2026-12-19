import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../hooks/useToast';
import { useResource } from '../hooks/useResource';
import { useBeforeUnload } from '../hooks/useBeforeUnload';
import Shell, { LoadState } from './Shell';

function Fields({ property, categories, back }) {
  const { authFetch } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [problem, setProblem] = useState('');
  const ids = categories.flatMap((c) => c.items.map((i) => i.id));
  const [excluded, setExcluded] = useState(
    () => new Set((property?.excludedItemIds || []).filter((id) => ids.includes(id))),
  );
  useBeforeUnload(dirty && !busy);
  const count = ids.length - excluded.size;
  function change(items, enable) {
    const next = new Set(excluded);
    for (const i of items) {
      if (enable) next.delete(i.id);
      else next.add(i.id);
    }
    setExcluded(next);
    setDirty(true);
  }
  async function save(e) {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    const address = form.get('address').trim();
    const owner_name = form.get('owner_name').trim();
    if (!address || !owner_name) return setProblem('Bitte Adresse und Verwaltung angeben.');
    if (ids.length && !count) return setProblem('Wählen Sie mindestens einen Prüfpunkt.');
    setBusy(true);
    setProblem('');
    try {
      const res = await authFetch('/api/properties' + (property ? '/' + property.id : ''), {
        method: property ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          address,
          owner_name,
          units_count: Number(form.get('units_count')),
          excludedItemIds: [...excluded],
        }),
      });
      if (!res.ok) {
        setProblem(
          res.status === 403
            ? 'Die Berechtigung fehlt.'
            : 'Speichern fehlgeschlagen. Prüfen Sie die Felder und die Auswahl der Prüfpunkte.',
        );
        return;
      }
      toast.success(property ? 'Änderungen gespeichert' : 'Objekt angelegt');
      navigate(back, { replace: true });
    } catch {
      setProblem('Verbindung fehlgeschlagen. Bitte erneut versuchen.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="edit-grid formfields" onSubmit={save} onChange={() => setDirty(true)}>
      <section>
        <h2>Stammdaten</h2>
        <label htmlFor="address">Adresse</label>
        <input
          id="address"
          name="address"
          autoComplete="off"
          placeholder="Musterhof 1, Beispielstadt"
          required
          maxLength={500}
          defaultValue={property?.address}
        />
        <label htmlFor="owner">Eigentümer / Verwaltung</label>
        <input id="owner" name="owner_name" required maxLength={200} defaultValue={property?.owner_name} />
        <label htmlFor="units">Anzahl der Einheiten</label>
        <input
          id="units"
          name="units_count"
          required
          type="number"
          step={1}
          min={1}
          max={10000}
          inputMode="numeric"
          defaultValue={property?.units_count}
        />
      </section>
      <section>
        <h2>
          Prüfumfang{' '}
          <span className="total">
            {count} / {ids.length}
          </span>
        </h2>
        <p className="notice">
          {ids.length
            ? 'Wählen Sie die Punkte für neue Begehungen. Bestehende Entwürfe behalten ihre Auswahl.'
            : 'Noch keine Prüfpunkte angelegt. Die Verwaltung kann den Katalog einrichten.'}
        </p>
        {categories
          .filter((c) => c.items.length)
          .map((c) => {
            const active = c.items.filter((i) => !excluded.has(i.id)).length;
            return (
              <details key={c.id}>
                <summary>
                  <ChevronDown size={17} />
                  <span>{c.name}</span>
                  <small>
                    {active}/{c.items.length}
                  </small>
                </summary>
                <button
                  type="button"
                  className="textlink"
                  onClick={() => change(c.items, active !== c.items.length)}
                >
                  {active === c.items.length ? 'Alle abwählen' : 'Alle auswählen'}
                </button>
                {c.items.map((i) => (
                  <label key={i.id}>
                    <input
                      type="checkbox"
                      checked={!excluded.has(i.id)}
                      onChange={(e) => change([i], e.target.checked)}
                    />
                    {i.text}
                  </label>
                ))}
              </details>
            );
          })}
      </section>
      <div className="buttons">
        {problem && (
          <div role="alert" className="warn">
            {problem}
          </div>
        )}
        <Link className="action secondary" to={back}>
          Abbrechen
        </Link>
        <button className="action" disabled={busy}>
          {busy ? 'Speichern …' : property ? 'Speichern' : 'Objekt anlegen'}
        </button>
      </div>
    </form>
  );
}

export default function PropertyForm() {
  const { id } = useParams();
  const { user } = useAuth();
  const property = useResource(id ? '/api/properties/' + id : null);
  const categories = useResource('/api/checklist/categories');
  const back = id ? '/properties/' + id : '/';
  const loading = id && !property.data ? property : !categories.data ? categories : null;
  return (
    <Shell back={back} title={id ? 'Zum Objekt' : 'Alle Objekte'}>
      <div className="page-title">
        <h1>{id ? 'Objekt bearbeiten' : 'Neues Objekt'}</h1>
      </div>
      {!['ADMIN', 'MANAGER'].includes(user.role) ? (
        <p>Nur die Verwaltung kann Objekte ändern.</p>
      ) : loading ? (
        <LoadState {...loading} />
      ) : (
        <Fields key={id || 'new'} property={property.data} categories={categories.data} back={back} />
      )}
    </Shell>
  );
}

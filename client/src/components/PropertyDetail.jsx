import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowRight,
  CalendarDays,
  Check,
  CircleAlert,
  Image,
  Pencil,
  QrCode,
  Trash2,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../hooks/useToast';
import { useResource, formatDay } from '../hooks/useResource';
import Shell, { LoadState } from './Shell';
import { ReportList } from './Reports';
import Modal from './ui/Modal';
import ConfirmDialog from './ui/ConfirmDialog';
import PhotoLightbox from './ui/PhotoLightbox';

function Photo({ url }) {
  const [src, setSrc] = useState('');
  const [open, setOpen] = useState(false);
  const { authFetch } = useAuth();
  const { toast } = useToast();
  useEffect(
    () => () => {
      if (src) URL.revokeObjectURL(src);
    },
    [src],
  );
  const show = async () => {
    try {
      if (!src) {
        const path = new URL(url, window.location.origin);
        if (path.origin !== window.location.origin || !path.pathname.startsWith('/uploads/'))
          throw new Error();
        const response = await authFetch(path.pathname);
        if (!response.ok) throw new Error();
        setSrc(URL.createObjectURL(await response.blob()));
      }
      setOpen(true);
    } catch {
      toast.error('Das Foto konnte nicht geladen werden.');
    }
  };
  return (
    <>
      <button className="mini" onClick={show}>
        <Image size={16} />
        Foto
      </button>
      <PhotoLightbox open={open} onClose={() => setOpen(false)} src={src} alt="Foto des Mangels" />
    </>
  );
}

function Findings({ resource }) {
  const [closed, setClosed] = useState(false);
  if (!resource.data) return <LoadState {...resource} />;
  const all = resource.data;
  const count = all.filter((d) => d.status === 'OPEN').length;
  const defects = all
    .filter((d) => d.status === (closed ? 'RESOLVED' : 'OPEN'))
    .sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999'));
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Vienna' }).format(new Date());
  return (
    <section className="findings">
      <div className="section-title">
        <h2>Mängel</h2>
        <div className="filters" role="group" aria-label="Mängelstatus">
          <button aria-pressed={!closed} onClick={() => setClosed(false)}>
            Offen {count}
          </button>
          <button aria-pressed={closed} onClick={() => setClosed(true)}>
            Behoben {all.length - count}
          </button>
        </div>
      </div>
      {!defects.length && (
        <p className="empty">{closed ? 'Noch keine Behebungen dokumentiert.' : 'Keine offenen Mängel.'}</p>
      )}
      <ul className="findings-list">
        {defects.map((d) => {
          const first = d.first_found_result;
          const photo = d.photoUrl || (!first?.findings && first?.photo_url);
          return (
            <li key={d.id} className="finding">
              <div className="finding-head">
                {closed ? (
                  <Check className="green" size={20} />
                ) : (
                  <CircleAlert className="orange" size={20} />
                )}
                <span>
                  {d.checklist_item?.category?.name} · #{d.id}
                </span>
              </div>
              <h3>{d.comment || (!first?.findings && first?.comment) || d.checklist_item?.text}</h3>
              <p>{d.location || 'Ort nicht erfasst'}</p>
              <div className="facts">
                <span>
                  <Wrench size={17} />
                  {d.assignee || 'Noch nicht zugewiesen'}
                </span>
                {closed ? (
                  <span className="green">
                    <Check size={17} />
                    Behoben{' '}
                    {d.resolved_result?.inspection?.date && formatDay(d.resolved_result.inspection.date)}
                  </span>
                ) : (
                  <span className={d.dueDate && d.dueDate < today ? 'warn' : ''}>
                    <CalendarDays size={17} />
                    {d.dueDate ? 'Frist ' + formatDay(d.dueDate) : 'Keine Frist'}
                  </span>
                )}
              </div>
              <div className="finding-foot">
                Erfasst am {formatDay(first?.inspection?.date || d.createdAt)}
                {photo && <Photo url={photo} />}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default function PropertyDetail() {
  const { id } = useParams();
  const { user, authFetch } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [code, setCode] = useState(false);
  const [remove, setRemove] = useState(false);
  const base = '/api/properties/' + id;
  const prop = useResource(base);
  const defects = useResource(base + '/defects');
  const draft = useResource(base + '/draft-inspection');
  const qr = useResource(code ? base + '/qr' : null);
  const item = prop.data;
  const canEdit = ['ADMIN', 'MANAGER'].includes(user.role);
  const address = item?.address.split(',') || [];
  async function deleteItem() {
    const response = await authFetch(base, { method: 'DELETE' }).catch(() => null);
    if (!response?.ok) {
      toast.error(
        response?.status === 409
          ? 'Objekte mit Entwürfen oder Prüfberichten bleiben erhalten.'
          : 'Objekt konnte nicht gelöscht werden.',
      );
      setRemove(false);
      return;
    }
    toast.success('Objekt gelöscht');
    navigate('/', { replace: true });
  }
  return (
    <Shell back="/">
      {!item ? (
        <LoadState {...prop} />
      ) : (
        <>
          <div className="page-title property">
            <div>
              <h1>{address[0]}</h1>
              <div className="summary-meta">
                {[
                  address.slice(1).join(',').trim(),
                  item.owner_name,
                  item.units_count + (item.units_count === 1 ? ' Einheit' : ' Einheiten'),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            </div>
            <div className="detail-ops">
              {user.role !== 'READONLY' && (
                <Link className="action" to={'/inspection/new/' + id}>
                  {draft.data ? 'Prüfung fortsetzen' : 'Neue Prüfung starten'}
                  <ArrowRight size={18} />
                </Link>
              )}
              <button className="round" title="QR-Code" aria-label="QR-Code" onClick={() => setCode(true)}>
                <QrCode />
              </button>
              {canEdit && (
                <Link
                  className="round"
                  aria-label="Objekt bearbeiten"
                  title="Objekt bearbeiten"
                  to={'/properties/' + id + '/edit'}
                >
                  <Pencil />
                </Link>
              )}
            </div>
          </div>
          <Findings resource={defects} />
          <section>
            <div className="section-title">
              <h2>Prüfberichte</h2>
            </div>
            <ReportList key={id} propertyId={id} />
          </section>
          {user.role === 'ADMIN' && (
            <button className="danger back" onClick={() => setRemove(true)}>
              <Trash2 size={16} />
              Objekt löschen
            </button>
          )}
          <ConfirmDialog
            open={remove}
            onClose={() => setRemove(false)}
            onConfirm={deleteItem}
            destructive
            title="Objekt löschen?"
            message={
              item.address + ' wird dauerhaft entfernt. Objekte mit Prüfungen können nicht gelöscht werden.'
            }
            confirmLabel="Löschen"
          />
          <Modal open={code} onClose={() => setCode(false)} title="QR-Code zur Begehung">
            <p>{item.address}</p>
            {qr.data ? (
              <>
                <img src={qr.data.qr} alt="QR-Code für den Prüfstart" className="mx-auto my-4 rounded-xl" />
                <a className="action" download={'Objekt-' + id + '.png'} href={qr.data.qr}>
                  QR-Code speichern
                </a>
              </>
            ) : (
              <LoadState {...qr} />
            )}
          </Modal>
        </>
      )}
    </Shell>
  );
}

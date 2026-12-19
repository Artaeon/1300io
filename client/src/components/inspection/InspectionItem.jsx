import { useEffect, useState } from 'react';
import { Camera, Check, CircleAlert, LoaderCircle, Minus, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../hooks/useToast';
import ConfirmDialog from '../ui/ConfirmDialog';
import PhotoLightbox from '../ui/PhotoLightbox';
import { newFinding, remainingDefects, selectStatus } from './answers';

const options = [
    { status: 'OK', title: 'OK', Icon: Check },
    { status: 'DEFECT', title: 'Mangel', Icon: CircleAlert },
    { status: 'NOT_APPLICABLE', title: 'Entfällt', Icon: Minus },
];

// WebKit can reject blob: loads in offline mode. Keep reads local.
function previewSource(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
    });
}

// Re-encode before persisting to strip source file names and EXIF metadata.
async function processPhoto(file) {
    const image = new Image();
    image.src = await previewSource(file);
    await image.decode();
    const scale = Math.min(1, 1920 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    const jpeg = await new Promise((resolve, reject) => {
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Invalid image')), 'image/jpeg', 0.84);
    });
    // IndexedDB in private WebKit sessions cannot reliably persist Blob.
    return jpeg.arrayBuffer();
}

function Photo({ photo, photoUrl }) {
    const { authFetch } = useAuth();
    const [src, setSrc] = useState('');
    const [open, setOpen] = useState(false);

    useEffect(() => {
        const controller = new AbortController();
        async function preview() {
            if (photo) return new Blob([photo], { type: 'image/jpeg' });
            // Do not attach account credentials to an external URL.
            if (!/^\/uploads\/[\w-]+\.(?:jpg|jpeg|webp|png)$/i.test(photoUrl)) throw new Error('Invalid path');
            const result = await authFetch(photoUrl, { signal: controller.signal });
            if (!result.ok) throw new Error('Image unavailable');
            return result.blob();
        }
        preview().then(previewSource).then(url => {
            if (!controller.signal.aborted) setSrc(url);
        }).catch(() => {
            if (!controller.signal.aborted) setSrc(null);
        });
        return () => controller.abort();
    }, [photo, photoUrl, authFetch]);

    if (src === null) return <small>Vorschau nicht verfügbar</small>;
    if (!src) return <LoaderCircle size={18} className="animate-spin" />;
    return (
        <>
            <button type="button" className="iw-photo" onClick={() => setOpen(true)} aria-label="Foto vergrößern">
                <img src={src} alt="Dokumentierter Mangel" />
            </button>
            <PhotoLightbox src={src} alt="Dokumentierter Mangel" open={open} onClose={() => setOpen(false)} />
        </>
    );
}

function Finding({ index, finding, removable, update, remove, setProcessing }) {
    const { toast } = useToast();
    const [processing, setBusy] = useState(false);
    const hasPhoto = !!(finding.photo || finding.photoUrl);
    async function addPhoto(event) {
        const file = event.target.files[0];
        event.target.value = '';
        if (!file) return;
        setBusy(true);
        setProcessing(true);
        try {
            update({ photo: await processPhoto(file), photoUrl: null });
        } catch {
            toast.error('Foto nicht lesbar. Bitte ein anderes Bild auswählen.');
        } finally {
            setBusy(false);
            setProcessing(false);
        }
    }

    return (
        <fieldset className="iw-finding">
            <legend>Mangel {index + 1}</legend>
            {removable && (
                <button type="button" className="iw-icon-action" onClick={remove} aria-label={'Mangel ' + (index + 1) + ' entfernen'}>
                    <Trash2 size={17} />
                </button>
            )}
            <label>
                Ort
                <input value={finding.location ?? ''} maxLength={200} placeholder="z. B. Stiege 2, 1. Stock"
                    onChange={event => update({ location: event.target.value })} />
            </label>
            <label>
                Beschreibung
                <textarea rows={2} maxLength={2000} value={finding.comment ?? ''} placeholder="Was ist aufgefallen?"
                    onChange={event => update({ comment: event.target.value })} />
            </label>
            <div className="iw-fields">
                <label>
                    Zuständig
                    <input value={finding.assignee ?? ''} maxLength={200} placeholder="Firma oder Person"
                        onChange={event => update({ assignee: event.target.value })} />
                </label>
                <label>
                    Frist
                    <input type="date" value={finding.dueDate?.slice(0, 10) ?? ''} min="1000-01-01" max="9999-12-31"
                        onChange={event => update({ dueDate: event.target.value || null })} />
                </label>
            </div>
            <div className="iw-attachments">
                {hasPhoto && <Photo photo={finding.photo} photoUrl={finding.photoUrl} />}
                <label className="iw-action iw-attach">
                    {processing ? <LoaderCircle size={18} className="animate-spin" /> : <Camera size={18} />}
                    {hasPhoto ? 'Foto ändern' : 'Foto hinzufügen'}
                    <input type="file" accept="image/*" onChange={addPhoto} />
                </label>
                {hasPhoto && (
                    <button className="iw-icon-action" type="button" aria-label="Foto entfernen" onClick={() => update({ photo: null, photoUrl: null })}>
                        <Trash2 size={17} />
                    </button>
                )}
            </div>
            {!(finding.location?.trim() || finding.comment?.trim() || hasPhoto) && (
                <small>Bitte Ort, Beschreibung oder Foto ergänzen.</small>
            )}
        </fieldset>
    );
}

export default function InspectionItem({ item, number, answer, previous, edit, setProcessing }) {
    const [confirmation, setConfirmation] = useState(null);
    const findings = answer?.findings ?? [];
    const remaining = remainingDefects(answer, previous);
    const resolved = answer?.resolvedDefectIds ?? [];
    const isDefect = answer?.status === 'DEFECT';

    function choose(status) {
        if (answer?.status === status) return;
        const next = selectStatus(answer, status, previous);
        if (findings.length || (resolved.length && !next.resolvedDefectIds.length)) {
            setConfirmation({ next, message: 'Beim Wechsel gehen die neuen Angaben zu diesem Prüfpunkt verloren.' });
        } else {
            edit(next);
        }
    }
    function checkPrevious(id, checked) {
        edit({ ...answer, resolvedDefectIds: checked ? [...resolved, id] : resolved.filter(value => value !== id) });
    }
    function updateFinding(index, changes) {
        edit({ ...answer, findings: findings.map((f, i) => i === index ? { ...f, ...changes } : f) });
    }
    function removeFinding(index) {
        const next = { ...answer, findings: findings.filter((_, i) => i !== index) };
        setConfirmation({ next, message: 'Die Angaben und das Foto zu Mangel ' + (index + 1) + ' werden aus diesem Entwurf entfernt.' });
    }

    return (
        <article className="iw-item" id={'question-' + item.id} tabIndex={-1}>
            <div className="iw-prompt">
                <span className="iw-number">{String(number).padStart(2, '0')}</span>
                <h2 id={'prompt-' + item.id}>{item.text}</h2>
            </div>
            <div className="iw-options" role="group" aria-labelledby={'prompt-' + item.id}>
                {options.map(option => (
                    <button key={option.status} type="button" className={'iw-option iw-' + option.status}
                        aria-pressed={answer?.status === option.status}
                        onClick={() => choose(option.status)}>
                        <option.Icon size={17} strokeWidth={2.2} />{option.title}
                    </button>
                ))}
            </div>
            {previous.length > 0 && (
                <section className="iw-previous">
                    <h3>Aus früheren Prüfungen</h3>
                    {previous.map(defect => (
                        <div key={defect.id}>
                            <strong>{defect.location || 'Mangel #' + defect.id}</strong>
                            {defect.comment && <p>{defect.comment}</p>}
                            {defect.photoUrl && <Photo photoUrl={defect.photoUrl} />}
                            {defect.assignee && <p>Zuständig · {defect.assignee}</p>}
                            {defect.dueDate && <p>Frist · {new Date(defect.dueDate).toLocaleDateString('de-AT', { timeZone: 'UTC' })}</p>}
                            {answer && answer.status !== 'NOT_APPLICABLE' && (
                                <label>
                                    <input type="checkbox" checked={resolved.includes(defect.id)}
                                        onChange={event => checkPrevious(defect.id, event.target.checked)} />
                                    Behebung bestätigt
                                </label>
                            )}
                        </div>
                    ))}
                    {remaining.length > 0 && <small>Nicht bestätigte Mängel bleiben auch bei „OK“ offen.</small>}
                </section>
            )}
            {isDefect && (
                <div className="iw-findings">
                    {findings.map((finding, i) => (
                        <Finding key={i} index={i} finding={finding} removable={findings.length > 1 || remaining.length > 0}
                            update={changes => updateFinding(i, changes)} remove={() => removeFinding(i)}
                            setProcessing={setProcessing} />
                    ))}
                    {!remaining.length && !findings.length && <small>Alle bisherigen Mängel behoben? „OK“ wählen oder einen neuen Mangel erfassen.</small>}
                    {findings.length < 50 && (
                        <button className="iw-add" type="button" onClick={() => edit({ ...answer, findings: [...findings, newFinding()] })}>
                            <Plus size={18} /> {findings.length ? 'Weiteren Mangel erfassen' : 'Neuen Mangel erfassen'}
                        </button>
                    )}
                </div>
            )}
            <ConfirmDialog open={!!confirmation} onClose={() => setConfirmation(null)}
                title="Angaben verwerfen?" message={confirmation?.message}
                destructive confirmLabel="Verwerfen" onConfirm={() => edit(confirmation.next)} />
        </article>
    );
}

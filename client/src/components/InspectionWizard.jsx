import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, ChevronDown, ChevronRight, CircleCheck, CircleDashed, ClipboardCheck,
    CloudCheck, CloudOff, LoaderCircle, MapPin, Pause, RotateCw, TriangleAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../hooks/useToast';
import { useBeforeUnload } from '../hooks/useBeforeUnload';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import Logo from './Logo';
import ConfirmDialog from './ui/ConfirmDialog';
import InspectionItem from './inspection/InspectionItem';
import { draftScope, outbox } from './inspection/outbox';
import { createDraftSync } from './inspection/draftSync';
import { isAnswered, restoreAnswers } from './inspection/answers';
import './inspection/inspection.css';

async function loadInspection({ userId, name, propertyId, authFetch, signal }) {
    const load = async (path, options) => {
        const response = await authFetch('/api/' + path, { ...options, signal });
        if (!response.ok) throw new Error('Request failed');
        return response.json();
    };
    const base = 'properties/' + propertyId;
    const [property, defects, existing] = await Promise.all([
        load(base), load(base + '/defects'), load(base + '/draft-inspection'),
    ]);
    if (signal.aborted) return;
    const draft = existing || await load('inspections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ propertyId, inspectorName: name }),
    });
    const categories = draft.checklist.filter(category => category.items.length);
    if (!categories.length) throw new Error('No checklist');
    const scope = draftScope(userId, propertyId, draft.id);
    let unavailable = false;
    const [results, restored] = await Promise.all([
        existing ? load('inspections/' + draft.id + '/results') : [],
        outbox.read(scope).catch(() => {
            unavailable = true;
            return [];
        }),
    ]);
    const previous = {};
    for (const defect of defects) {
        if (defect.status === 'OPEN') (previous[defect.checklist_item_id] ??= []).push(defect);
    }
    const sync = createDraftSync({
        scope, inspectionId: draft.id, answers: restoreAnswers(results), restored, authFetch,
    });
    return { property, draft, categories, previous, scope, sync, unavailable, resume: !!existing };
}

function DraftLoader({ propertyId, userId, name, authFetch }) {
    const [session, setSession] = useState(null);
    const [failed, setFailed] = useState(false);
    const [discarding, setDiscarding] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const navigate = useNavigate();
    const { toast } = useToast();
    const back = '/properties/' + propertyId;
    useEffect(() => {
        const controller = new AbortController();
        const signal = controller.signal;
        loadInspection({ userId, name, propertyId, authFetch, signal })
            .then(data => { if (!signal.aborted) setSession(data); })
            .catch(() => { if (!signal.aborted) setFailed(true); });
        return () => controller.abort();
    }, [userId, name, propertyId, authFetch, attempt]);

    async function discard() {
        try {
            const response = await authFetch('/api/inspections/' + session.draft.id, { method: 'DELETE' });
            if (!response.ok) throw new Error('Delete failed');
        } catch (error) {
            toast.error('Entwurf konnte nicht verworfen werden.');
            throw error;
        }
        await outbox.discard(session.scope).catch(() => toast.error('Bitte lokale Website-Daten auf diesem Gerät prüfen.'));
        navigate(back, { replace: true });
    }

    if (session && !session.resume) return <Inspection session={session} />;
    if (!session && !failed) return <div className="iw-loading" role="status"><LoaderCircle className="animate-spin" /> Prüfung wird geladen …</div>;

    return (
        <div className="iw iw-center">
            <section className="iw-sheet">
                <Logo size={32} />
                {failed ? (
                    <>
                        <h1>Prüfung nicht verfügbar</h1>
                        <p role="alert">Zum Starten oder Fortsetzen sind eine Verbindung und eine hinterlegte Prüfliste erforderlich.</p>
                        <button className="iw-action iw-primary" onClick={() => { setFailed(false); setAttempt(attempt + 1); }}>
                            <RotateCw size={17} /> Erneut versuchen
                        </button>
                    </>
                ) : (
                    <>
                        <h1>Prüfung fortsetzen?</h1>
                        <p>{session.property.address}</p>
                        <p>Entwurf vom {new Date(session.draft.date).toLocaleDateString('de-AT')} · {session.draft.inspector_name}</p>
                        {!!session.sync.snapshot().pending && <p>Auf diesem Gerät warten Änderungen auf die Übertragung.</p>}
                        <button type="button" className="iw-action iw-primary" onClick={() => setSession({ ...session, resume: false })}>
                            Entwurf fortsetzen <ArrowRight size={18} />
                        </button>
                        <button className="iw-action iw-danger" type="button" onClick={() => setDiscarding(true)}>Entwurf verwerfen</button>
                        <ConfirmDialog open={discarding} title="Entwurf verwerfen?" destructive confirmLabel="Verwerfen"
                            onClose={() => setDiscarding(false)} onConfirm={discard}
                            message="Alle Antworten und Fotos dieses Entwurfs gehen verloren, einschließlich lokaler Änderungen. Frühere Prüfungen bleiben unverändert." />
                    </>
                )}
                <Link to={back} className="iw-link">Zurück zum Objekt</Link>
            </section>
        </div>
    );
}

export default function InspectionWizard() {
    const { propertyId } = useParams();
    const { user, authFetch } = useAuth();
    if (!user?.id || !user?.name) {
        return <div className="iw-loading" role="status">Prüferdaten werden geladen …</div>;
    }
    return <DraftLoader key={user.id + ':' + propertyId} propertyId={propertyId} userId={user.id} name={user.name} authFetch={authFetch} />;
}

function Review({ items, answers, previous, missing, jump }) {
    const findings = items.flatMap(item => (answers[item.id]?.findings ?? []).map(finding => ({ item, finding })));
    const resolved = items.flatMap(item => answers[item.id]?.resolvedDefectIds ?? []);
    const old = Object.values(previous).flat().filter(d => !resolved.includes(d.id));
    const stats = [
        ['In Ordnung', items.filter(item => answers[item.id]?.status === 'OK').length],
        ['Entfällt', items.filter(item => answers[item.id]?.status === 'NOT_APPLICABLE').length],
        ['Neue Mängel', findings.length],
        ['Bisherige Mängel weiterhin offen', old.length],
        ['Behebung bestätigt', resolved.length],
    ];
    return (
        <div className="iw-review">
            {missing.length > 0 && (
                <section>
                    <h2>Noch zu prüfen · {missing.length}</h2>
                    {missing.map(item => (
                        <button type="button" key={item.id} onClick={() => jump(item.id)}>
                            {item.text} <ChevronRight size={16} />
                        </button>
                    ))}
                </section>
            )}
            <section>
                <h2>Ergebnis</h2>
                <dl>
                    {stats.map(([label, count]) => <div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}
                </dl>
            </section>
            {findings.length > 0 && (
                <section>
                    <h2>Neue Mängel</h2>
                    {findings.map(({ item, finding }, index) => (
                        <button type="button" key={index} onClick={() => jump(item.id)}>
                            <span>
                                {finding.location || 'Mangel ' + (index + 1)}
                                <small>{finding.comment || item.text}</small>
                                {finding.assignee && <small>Zuständig · {finding.assignee}</small>}
                                {finding.dueDate && <small>Frist · {new Date(finding.dueDate).toLocaleDateString('de-AT', { timeZone: 'UTC' })}</small>}
                            </span>
                            <ChevronRight size={16} />
                        </button>
                    ))}
                </section>
            )}
            {old.length > 0 && (
                <section>
                    <h2>Weiterhin offene Mängel</h2>
                    {old.map(defect => {
                        const item = items.find(q => q.id === defect.checklist_item_id);
                        const text = defect.location || defect.comment || item?.text || 'Mangel #' + defect.id;
                        return item ? (
                            <button type="button" key={defect.id} onClick={() => jump(item.id)}>
                                {text} <ChevronRight size={16} />
                            </button>
                        ) : <p key={defect.id}>{text}</p>;
                    })}
                </section>
            )}
            <p>Beim Abschluss wird die Prüfung gespeichert. Danach können Sie die Antworten nicht mehr ändern.</p>
        </div>
    );
}

function Inspection({ session }) {
    const { sync, property, categories, previous, draft, unavailable } = session;
    const { authFetch } = useAuth();
    const navigate = useNavigate();
    const { toast } = useToast();
    const online = useOnlineStatus();
    const { answers, pending, unsafe, localFailure, syncing, error, failedItem } = useSyncExternalStore(sync.subscribe, sync.snapshot);
    const items = categories.flatMap(category => category.items);
    const done = item => isAnswered(answers[item.id], previous[item.id]);
    const missing = items.filter(item => !done(item));
    const [index, setIndex] = useState(() => {
        const incomplete = categories.findIndex(category => !category.items.every(done));
        return incomplete < 0 ? categories.length : incomplete;
    });
    const [processing, setProcessing] = useState(false);
    const [pausing, setPausing] = useState(false);
    const [finishing, setFinishing] = useState(false);
    const heading = useRef(null);
    const category = categories[index];
    const review = index === categories.length;
    const total = items.length;
    const answered = total - missing.length;
    const pauseUrl = '/properties/' + property.id;
    const submitDisabled = !online || !!pending || !!missing.length || processing || finishing;
    const StatusIcon = !online || error ? CloudOff : pending ? LoaderCircle : CloudCheck;
    const status = !online ? pending && !unsafe ? 'Lokal gesichert' : 'Offline'
        : error ? 'Ausstehend' : pending ? 'Speichern …' : 'Gespeichert';
    const sections = categories.map(section => ({
        title: section.name, total: section.items.length, checked: section.items.filter(done).length,
    })).concat({ title: 'Übersicht' });

    useEffect(() => sync.start(), [sync]);
    useBeforeUnload(unsafe || processing || finishing);

    function go(next, itemId) {
        if (processing || finishing) return;
        setIndex(next);
        requestAnimationFrame(() => {
            if (itemId) {
                const node = document.getElementById('question-' + itemId);
                node?.focus({ preventScroll: true });
                node?.scrollIntoView({ block: 'center' });
            } else {
                window.scrollTo(0, 0);
                heading.current?.focus({ preventScroll: true });
            }
        });
    }
    function jump(id) {
        const target = categories.findIndex(c => c.items.some(item => item.id === id));
        if (target >= 0) go(target, id);
    }
    async function complete() {
        if (submitDisabled || sync.snapshot().pending) return;
        setFinishing(true);
        try {
            const response = await authFetch('/api/inspections/' + draft.id + '/complete', {
                method: 'POST', signal: AbortSignal.timeout(30000),
            });
            if (!response.ok) throw new Error('Incomplete');
            navigate('/inspection/finish/' + draft.id, { replace: true });
        } catch {
            // The final POST may have succeeded before the connection dropped.
            const check = await authFetch('/api/inspections/' + draft.id, { signal: AbortSignal.timeout(8000) }).catch(() => null);
            const state = check?.ok && await check.json().catch(() => null);
            if (state?.status === 'COMPLETED') {
                navigate('/inspection/finish/' + draft.id, { replace: true });
                return;
            }
            toast.error('Abschluss nicht bestätigt. Bitte prüfen Sie die Verbindung und öffnen Sie den Entwurf erneut.');
            setFinishing(false);
        }
    }

    return (
        <div className="iw">
            <header className="iw-header">
                <div className="iw-wrap">
                    <Logo size={32} />
                    <div className="iw-address"><MapPin size={16} /><span>{property.address}</span></div>
                    <span className="iw-save" role="status">
                        <StatusIcon size={17} className={syncing ? 'animate-spin' : ''} />{status}
                    </span>
                    <button className="iw-action iw-pause" type="button" disabled={processing || finishing || unsafe}
                        onClick={() => pending ? setPausing(true) : navigate(pauseUrl)}>
                        <Pause size={15} /> Pause
                    </button>
                </div>
            </header>
            <div className="iw-wrap iw-layout">
                <aside>
                    <div className="iw-progress">
                        <div><strong>Fortschritt</strong><span>{answered} von {total}</span></div>
                        <progress value={answered} max={total} aria-label="Bearbeitete Prüfpunkte" />
                    </div>
                    <nav aria-label="Abschnitte">
                        {sections.map(({ title, total, checked }, i) => {
                            const Icon = !total ? ClipboardCheck : checked === total ? CircleCheck : CircleDashed;
                            return (
                                <button type="button" key={i} aria-current={index === i ? 'step' : undefined}
                                    onClick={() => go(i)} disabled={processing || finishing}>
                                    <Icon size={17} className={total && checked === total ? 'iw-done' : ''} />
                                    <span>{title}</span>
                                    {total && <small>{checked}/{total}</small>}
                                </button>
                            );
                        })}
                    </nav>
                    <label className="iw-select">
                        <span>Abschnitt wählen</span>
                        <select aria-label="Abschnitt wählen" value={index} disabled={processing || finishing} onChange={event => go(Number(event.target.value))}>
                            {sections.map(({ title }, i) => <option key={i} value={i}>{title}</option>)}
                        </select>
                        <ChevronDown size={16} />
                    </label>
                </aside>
                <section className="iw-body">
                    <div className="iw-eyebrow">{review ? 'Prüfbericht' : 'Abschnitt ' + (index + 1) + ' von ' + categories.length}</div>
                    <h1 ref={heading} tabIndex={-1}>{review ? 'Übersicht' : category.name}</h1>
                    {(unavailable || localFailure) && (
                        <p role="alert" className="iw-alert">Lokale Sicherung nicht verfügbar. Bis zur Übertragung auf dieser Seite bleiben.</p>
                    )}
                    {error && online && (
                        <div className="iw-alert" role="alert">
                            <TriangleAlert size={18} /> {error}
                            <button onClick={() => jump(failedItem)}>Ansehen</button>
                            <button onClick={sync.sync}>Erneut versuchen</button>
                        </div>
                    )}
                    {review && !online && <p className="iw-alert">Für den Abschluss ist eine Internetverbindung erforderlich.</p>}
                    {review ? (
                        <Review items={items} answers={answers} previous={previous} missing={missing} jump={jump} />
                    ) : (
                        <fieldset disabled={processing || finishing} className="iw-questions">
                            <legend className="sr-only">{category.name}</legend>
                            {category.items.map((item, i) => (
                                <InspectionItem key={item.id} item={item} number={i + 1} answer={answers[item.id]}
                                    previous={previous[item.id] || []} edit={answer => sync.edit(item.id, answer)}
                                    setProcessing={setProcessing} />
                            ))}
                        </fieldset>
                    )}
                </section>
            </div>
            <footer className="iw-footer">
                <div className="iw-wrap">
                    <button type="button" className="iw-action" disabled={index === 0 || processing || finishing} onClick={() => go(index - 1)}>
                        <ArrowLeft size={17} /> Zurück
                    </button>
                    <span>{review ? missing.length ? missing.length + ' ausstehend' : 'Alle Punkte geprüft' :
                        sections[index].checked + ' von ' + sections[index].total + ' geprüft'}</span>
                    {review ? (
                        <button type="button" className="iw-action iw-primary" disabled={submitDisabled} onClick={complete}>
                            {finishing ? <LoaderCircle className="animate-spin" size={18} /> : <Check size={18} />}
                            {finishing ? 'Abschluss …' : 'Prüfung abschließen'}
                        </button>
                    ) : (
                        <button type="button" className="iw-action iw-primary" disabled={processing} onClick={() => go(index + 1)}>
                            {index + 1 === categories.length ? 'Zur Übersicht' : 'Weiter'} <ArrowRight size={17} />
                        </button>
                    )}
                </div>
            </footer>
            <ConfirmDialog open={pausing} onClose={() => setPausing(false)} title="Prüfung pausieren?"
                message="Einige Änderungen sind nur auf diesem Gerät gespeichert. Öffnen Sie den Entwurf später hier mit Internetverbindung, um sie zu übertragen."
                confirmLabel="Pausieren" onConfirm={() => navigate(pauseUrl)} />
        </div>
    );
}
